import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import ssh2 from 'ssh2';
import type { Connection, SFTPWrapper } from 'ssh2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  ComputeCatalog,
  ComputeCloudInstance,
  ComputeFilesResponse,
  ComputeHost,
  ComputeHostCheck,
  ComputeHostStats,
  ComputeSshKey,
} from '@srh/shared';
import { computeHosts } from '../src/db/schema';
import {
  decryptSecret,
  encryptSecret,
  isPrivateAddress,
  parseInfo,
  parseStats,
} from '../src/modules/compute/hosts';
import type { VultrPlan } from '../src/modules/compute/provisioner';
import { computeFor } from '../src/modules/compute/service';
import { makeApp, signup, type TestApp } from './helpers';

/**
 * 云主机与服务器（docs/compute.md §8）：可租规格、租用 / 销毁、我的服务器（加密存储）、
 * 测试连接、SFTP、浏览器终端。Vultr 与 SSH 服务器都是假的（进程内）。
 */

const { Server, utils } = ssh2;
const { STATUS_CODE } = utils.sftp;

// ---------------------------------------------------------------- 假 Vultr

const PLANS: VultrPlan[] = [
  {
    id: 'vc2-1c-1gb',
    vcpu_count: 1,
    ram: 1024,
    disk: 25,
    bandwidth: 1024,
    monthly_cost: 5,
    hourly_cost: 0.007,
    locations: ['nrt', 'sgp'],
  },
  {
    id: 'vhp-2c-4gb-intel',
    vcpu_count: 2,
    ram: 4096,
    disk: 100,
    bandwidth: 4096,
    monthly_cost: 24,
    hourly_cost: 0.036,
    locations: ['nrt'],
  },
  // AMD 套餐不出现
  {
    id: 'vhp-2c-4gb-amd',
    vcpu_count: 2,
    ram: 4096,
    monthly_cost: 24,
    hourly_cost: 0.036,
    locations: ['nrt'],
  },
];

function fakeVultr() {
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  type Inst = {
    id: string;
    tags: string[];
    label: string;
    main_ip: string;
    status: string;
    power_status: string;
    server_status: string;
  };
  const instances = new Map<string, Inst>();
  // 别人的实例（不带我们的标签）：绝不能动
  instances.set('foreign-1', {
    id: 'foreign-1',
    tags: ['prod'],
    label: 'my-website',
    main_ip: '203.0.113.9',
    status: 'active',
    power_status: 'running',
    server_status: 'ok',
  });
  let seq = 0;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    expect(u.host).toBe('vultr.invalid'); // 绝不打到真实 API
    const method = init?.method ?? 'GET';
    const path = u.pathname.replace(/^\/v2/u, '');
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ method, path, body });
    const json = (x: unknown, status = 200) =>
      new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
    if (method === 'GET' && path === '/plans') return json({ plans: PLANS });
    if (method === 'GET' && path === '/regions')
      return json({
        regions: [
          { id: 'nrt', city: 'Tokyo', country: 'JP', continent: 'Asia' },
          { id: 'sgp', city: 'Singapore', country: 'SG', continent: 'Asia' },
          { id: 'ams', city: 'Amsterdam', country: 'NL', continent: 'Europe' },
        ],
      });
    if (method === 'POST' && path === '/instances') {
      const id = `inst-${++seq}`;
      instances.set(id, {
        id,
        tags: body!.tags as string[],
        label: String(body!.label),
        main_ip: '0.0.0.0',
        status: 'pending',
        power_status: 'running',
        server_status: 'none',
      });
      return json({ instance: { id } }, 202);
    }
    const m = /^\/instances\/([\w-]+)(?:\/(\w+))?$/u.exec(path);
    if (m && method === 'GET' && !m[2]) {
      const inst = instances.get(m[1]!);
      return inst ? json({ instance: inst }) : json({ error: 'not found' }, 404);
    }
    if (m && method === 'POST' && m[2]) {
      const inst = instances.get(m[1]!);
      if (!inst) return json({ error: 'not found' }, 404);
      if (m[2] === 'halt') inst.power_status = 'stopped';
      if (m[2] === 'start') inst.power_status = 'running';
      return new Response(null, { status: 204 });
    }
    if (m && method === 'DELETE' && !m[2]) {
      instances.delete(m[1]!);
      return new Response(null, { status: 204 });
    }
    return json({ error: 'unexpected' }, 400);
  };
  return { calls, instances, fetchImpl };
}

// ---------------------------------------------------------------- 假 SSH 服务器

interface FakeFile {
  dir: boolean;
  data: Buffer;
  mtime: number;
}

const INFO_OUT = [
  '__SRH__os',
  'Ubuntu 24.04 LTS',
  '__SRH__kernel',
  'Linux 6.8.0',
  '__SRH__hostname',
  'login01',
  '__SRH__cpus',
  '64',
  '__SRH__cpumodel',
  ' Intel(R) Xeon(R) Platinum 8358',
  '__SRH__mem',
  'MemTotal:       263852412 kB',
  '__SRH__slurm',
  'cpu*|up|120|64|256000',
  'gpu|up|8|32|512000',
  '__SRH__end',
  '',
].join('\n');

const STATS_OUT = [
  '__SRH__uptime',
  '93784.21 1000.00',
  '__SRH__load',
  '0.52 0.40 0.31 1/200 1234',
  '__SRH__mem',
  'MemTotal:        4000000 kB',
  'MemAvailable:    3000000 kB',
  '__SRH__df',
  '/dev/vda1      ext4  25000000  5000000  20000000  20% /',
  '/dev/vdb1      xfs   100000000 0 100000000 0% /data',
  '__SRH__end',
  '',
].join('\n');

async function fakeSsh(opts: { password?: string; publicKey?: () => string | null }) {
  const hostKey = utils.generateKeyPairSync('ed25519');
  const files = new Map<string, FakeFile>([
    ['/home/u', { dir: true, data: Buffer.alloc(0), mtime: 1_700_000_000 }],
    ['/home/u/results', { dir: true, data: Buffer.alloc(0), mtime: 1_700_000_000 }],
    ['/home/u/run.py', { dir: false, data: Buffer.from('print(1)\n'), mtime: 1_700_000_000 }],
  ]);
  const execs: string[] = [];
  const attrsOf = (f: FakeFile) => ({
    mode: f.dir ? 0o040755 : 0o100644,
    uid: 1000,
    gid: 1000,
    size: f.data.length,
    atime: f.mtime,
    mtime: f.mtime,
  });
  const serveSftp = (sftp: SFTPWrapper) => {
    const handles = new Map<number, { path: string; listed?: boolean }>();
    let hseq = 0;
    const handle = (path: string) => {
      const id = ++hseq;
      handles.set(id, { path });
      const b = Buffer.alloc(4);
      b.writeUInt32BE(id);
      return b;
    };
    const of = (b: Buffer) => handles.get(b.readUInt32BE(0));
    sftp.on('REALPATH', (id, p) => {
      const abs = p === '.' ? '/home/u' : p;
      sftp.name(id, [{ filename: abs, longname: abs, attrs: attrsOf(files.get('/home/u')!) }]);
    });
    sftp.on('STAT', (id, p) => {
      const f = files.get(p);
      if (f) sftp.attrs(id, attrsOf(f));
      else sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
    });
    sftp.on('LSTAT', (id, p) => {
      const f = files.get(p);
      if (f) sftp.attrs(id, attrsOf(f));
      else sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
    });
    sftp.on('OPENDIR', (id, p) => {
      if (!files.get(p)?.dir) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      sftp.handle(id, handle(p));
    });
    sftp.on('READDIR', (id, h) => {
      const st = of(h);
      if (!st || st.listed) return sftp.status(id, STATUS_CODE.EOF);
      st.listed = true;
      const prefix = `${st.path}/`;
      const list = [...files.entries()]
        .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map(([k, f]) => ({ filename: k.slice(prefix.length), longname: k, attrs: attrsOf(f) }));
      sftp.name(id, list);
    });
    sftp.on('OPEN', (id, p) => {
      if (!files.has(p)) files.set(p, { dir: false, data: Buffer.alloc(0), mtime: 1_700_000_100 });
      sftp.handle(id, handle(p));
    });
    sftp.on('FSTAT', (id, h) => sftp.attrs(id, attrsOf(files.get(of(h)!.path)!)));
    sftp.on('FSETSTAT', (id) => sftp.status(id, STATUS_CODE.OK));
    sftp.on('SETSTAT', (id) => sftp.status(id, STATUS_CODE.OK));
    sftp.on('WRITE', (id, h, offset, data) => {
      const f = files.get(of(h)!.path)!;
      const buf = Buffer.alloc(Math.max(f.data.length, offset + data.length));
      f.data.copy(buf);
      data.copy(buf, offset);
      f.data = buf;
      sftp.status(id, STATUS_CODE.OK);
    });
    sftp.on('READ', (id, h, offset, len) => {
      const f = files.get(of(h)!.path)!;
      if (offset >= f.data.length) return sftp.status(id, STATUS_CODE.EOF);
      sftp.data(id, f.data.subarray(offset, offset + len));
    });
    sftp.on('CLOSE', (id, h) => {
      handles.delete(h.readUInt32BE(0));
      sftp.status(id, STATUS_CODE.OK);
    });
    sftp.on('MKDIR', (id, p) => {
      files.set(p, { dir: true, data: Buffer.alloc(0), mtime: 1_700_000_200 });
      sftp.status(id, STATUS_CODE.OK);
    });
    sftp.on('REMOVE', (id, p) => {
      sftp.status(id, files.delete(p) ? STATUS_CODE.OK : STATUS_CODE.NO_SUCH_FILE);
    });
    sftp.on('RMDIR', (id, p) => {
      const busy = [...files.keys()].some((k) => k.startsWith(`${p}/`));
      if (busy) return sftp.status(id, STATUS_CODE.FAILURE);
      sftp.status(id, files.delete(p) ? STATUS_CODE.OK : STATUS_CODE.NO_SUCH_FILE);
    });
  };
  const server = new Server({ hostKeys: [hostKey.private] }, (client: Connection) => {
    client.on('authentication', (ctx) => {
      if (ctx.username !== 'u') return ctx.reject();
      if (ctx.method === 'password' && opts.password && ctx.password === opts.password)
        return ctx.accept();
      if (ctx.method === 'publickey') {
        const want = opts.publicKey?.();
        const parsed = want ? utils.parseKey(want) : null;
        if (
          parsed &&
          !(parsed instanceof Error) &&
          ctx.key.algo === parsed.type &&
          ctx.key.data.equals(parsed.getPublicSSH())
        ) {
          if (!ctx.signature) return ctx.accept();
          if (parsed.verify(ctx.blob!, ctx.signature, ctx.hashAlgo)) return ctx.accept();
        }
      }
      ctx.reject(['password', 'publickey']);
    });
    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        session.on('exec', (acc, _rej, info) => {
          execs.push(info.command);
          const ch = acc();
          ch.write(info.command.includes('/proc/uptime') ? STATS_OUT : INFO_OUT);
          ch.exit(0);
          ch.end();
        });
        session.on('pty', (acc) => acc());
        session.on('window-change', (acc) => acc?.());
        session.on('shell', (acc) => {
          const ch = acc();
          ch.write('fake$ ');
          ch.on('data', (d: Buffer) => {
            const s = d.toString('utf8');
            if (s.includes('exit')) {
              ch.exit(0);
              ch.end();
              return;
            }
            ch.write(`echo:${s}`);
          });
        });
        session.on('sftp', (acc) => serveSftp(acc()));
      });
    });
    client.on('error', () => undefined);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as AddressInfo).port;
  const pub = utils.parseKey(hostKey.public);
  const fingerprint = `SHA256:${createHash('sha256')
    .update((pub as { getPublicSSH(): Buffer }).getPublicSSH())
    .digest('base64')
    .replace(/=+$/u, '')}`;
  return { server, port, files, execs, fingerprint, close: () => server.close() };
}

// ---------------------------------------------------------------- 纯函数

describe('云主机与服务器：工具函数', () => {
  it('AES-256-GCM 加解密往返；换密钥或篡改都解不开', () => {
    const blob = encryptSecret('secret-a', 'hunter2');
    expect(blob.startsWith('v1.')).toBe(true);
    expect(blob).not.toContain('hunter2');
    expect(decryptSecret('secret-a', blob)).toBe('hunter2');
    expect(() => decryptSecret('secret-b', blob)).toThrow();
    const parts = blob.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptSecret('secret-a', parts.join('.'))).toThrow();
  });

  it('识别内网、本机与链路本地地址', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
      '::ffff:10.0.0.1',
      '100.64.0.1',
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '203.0.113.9', '172.32.0.1', '2001:db8::1'])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it('解析主机信息（含 Slurm 分区）和运行状态', () => {
    const info = parseInfo(INFO_OUT);
    expect(info).toMatchObject({
      os: 'Ubuntu 24.04 LTS',
      hostname: 'login01',
      cpus: 64,
      cpuModel: 'Intel(R) Xeon(R) Platinum 8358',
      memMb: 257668,
    });
    expect(info.slurm).toEqual([
      { partition: 'cpu*', avail: 'up', nodes: 120, cpus: '64', memMb: '256000' },
      { partition: 'gpu', avail: 'up', nodes: 8, cpus: '32', memMb: '512000' },
    ]);
    const st = parseStats(STATS_OUT);
    expect(st.uptimeSec).toBe(93784);
    expect(st.load).toEqual([0.52, 0.4, 0.31]);
    expect(st.memTotalMb).toBe(3906);
    expect(st.memUsedMb).toBe(977);
    expect(st.disks.map((d) => d.mount)).toEqual(['/', '/data']);
  });
});

// ---------------------------------------------------------------- 路由

describe('云主机与服务器：接口', () => {
  let t: TestApp;
  const vultr = fakeVultr();
  let ssh: Awaited<ReturnType<typeof fakeSsh>>;
  let userPub: string | null = null;

  beforeAll(async () => {
    t = await makeApp({
      COMPUTE_NODES_ENABLED: 'true',
      COMPUTE_SERVER_URL: 'http://srh.test',
      VULTR_API_KEY: 'test-key-not-real',
      VULTR_API_URL: 'http://vultr.invalid/v2',
      COMPUTE_CLOUD_BUDGET_USD_PER_DAY: '1',
      COMPUTE_CLOUD_REGION: 'nrt',
      COMPUTE_CLOUD_MAX_INSTANCES: '2',
      // 假 SSH 服务器在 127.0.0.1
      COMPUTE_SSH_ALLOW_PRIVATE: 'true',
    });
    computeFor(t.config)!.provisioner!.fetchImpl = vultr.fetchImpl;
    ssh = await fakeSsh({ password: 'pw-123456', publicKey: () => userPub });
  }, 60_000);
  afterAll(async () => {
    ssh?.close();
    await t.close();
  });

  it('功能关闭时没有这些接口', async () => {
    const off = await makeApp({});
    const s = await signup(off.app);
    expect((await s.req('GET', '/compute/catalog')).statusCode).toBe(404);
    expect((await s.req('GET', '/compute/hosts')).statusCode).toBe(404);
    await off.close();
  }, 60_000);

  it('未登录 401', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/compute/catalog' });
    expect(res.statusCode).toBe(401);
  });

  it('可租规格：只列 Intel 套餐，小时价 = max(小时价, 月价 / 672)，附地区、预算和并行科技待接入', async () => {
    const s = await signup(t.app);
    const c = (await s.req('GET', '/compute/catalog')).json<ComputeCatalog>();
    expect(c.plans.map((p) => p.id)).toEqual(['vc2-1c-1gb', 'vhp-2c-4gb-intel']);
    expect(c.plans[0]).toMatchObject({ family: 'vc2', vcpus: 1, ramMb: 1024, diskGb: 25 });
    expect(c.plans[0]!.hourlyUsd).toBeCloseTo(5 / 672, 3);
    expect(c.plans[1]!.family).toBe('vhp');
    // 没有任何套餐的机房不列出
    expect(c.regions.map((r) => r.id).sort()).toEqual(['nrt', 'sgp']);
    expect(c.providers.find((p) => p.id === 'vultr')?.status).toBe('available');
    expect(c.providers.find((p) => p.id === 'paratera')?.status).toBe('pending');
    expect(c).toMatchObject({ budgetPerDayUsd: 1, canRent: true, maxInstances: 2 });
  });

  it('租用：带 srh-compute 标签与 srh- 前缀，cloud-init 只写成员公钥；就绪后补 IP；关机；销毁只动自己的', async () => {
    const s = await signup(t.app);
    const key = (await s.req('GET', '/compute/ssh-key')).json<ComputeSshKey>();
    expect(key.publicKey).toMatch(/^ssh-ed25519 /u);
    expect(key.fingerprint).toMatch(/^SHA256:/u);
    // 第二次读是同一把
    expect((await s.req('GET', '/compute/ssh-key')).json<ComputeSshKey>().publicKey).toBe(
      key.publicKey,
    );

    // 规格不对 / 机房不对 → 409，不调 Vultr
    const before = vultr.calls.filter((c) => c.method === 'POST').length;
    expect(
      (
        await s.req('POST', '/compute/cloud/rent', {
          plan: 'vhp-2c-4gb-amd',
          region: 'nrt',
          label: 'x',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await s.req('POST', '/compute/cloud/rent', {
          plan: 'vhp-2c-4gb-intel',
          region: 'sgp',
          label: 'x',
        })
      ).statusCode,
    ).toBe(409);
    expect(vultr.calls.filter((c) => c.method === 'POST').length).toBe(before);

    const res = await s.req('POST', '/compute/cloud/rent', {
      plan: 'vc2-1c-1gb',
      region: 'sgp',
      label: '我的计算机',
      autoDestroyHours: 2,
    });
    expect(res.statusCode).toBe(201);
    const { instance, hostId } = res.json<{ instance: ComputeCloudInstance; hostId: string }>();
    expect(instance).toMatchObject({
      manual: true,
      label: '我的计算机',
      status: 'booting',
      vcpus: 1,
    });
    expect(instance.autoDestroyAt).not.toBeNull();
    const post = vultr.calls.filter((c) => c.method === 'POST' && c.path === '/instances').at(-1)!;
    expect(post.body!.tags).toEqual(['srh-compute']);
    expect(String(post.body!.label)).toMatch(/^srh-cci/u);
    expect(post.body!.region).toBe('sgp');
    const userData = Buffer.from(String(post.body!.user_data), 'base64').toString('utf8');
    expect(userData).toContain(key.publicKey);
    expect(userData).not.toMatch(/PRIVATE KEY/u);
    // 不在 Vultr 账号里建 SSH 密钥对象
    expect(vultr.calls.some((c) => c.path.startsWith('/ssh-keys'))).toBe(false);

    // 开机中：主机列表里有，但还没 IP
    let hosts = (await s.req('GET', '/compute/hosts')).json<{ hosts: ComputeHost[] }>().hosts;
    expect(hosts).toHaveLength(1);
    expect(hosts[0]).toMatchObject({ id: hostId, kind: 'vultr', category: 'cloud', host: null });

    // Vultr 报就绪
    const inst = vultr.instances.get(instance.instanceId!)!;
    Object.assign(inst, { main_ip: '198.51.100.7', status: 'active', server_status: 'ok' });
    await computeFor(t.config)!.provisioner!.refreshManual(true);
    hosts = (await s.req('GET', '/compute/hosts')).json<{ hosts: ComputeHost[] }>().hosts;
    expect(hosts[0]).toMatchObject({ host: '198.51.100.7' });
    expect(hosts[0]!.cloud).toMatchObject({ status: 'ready', mainIp: '198.51.100.7', hostId });

    // 租用中列表能找到主机
    const cloud = (await s.req('GET', '/compute/cloud')).json<{
      instances: ComputeCloudInstance[];
    }>();
    expect(cloud.instances.find((i) => i.id === instance.id)?.hostId).toBe(hostId);

    // 改名 + 自动销毁
    const patched = await s.req('PATCH', `/compute/hosts/${hostId}`, {
      name: '新名字',
      autoDestroyHours: 0,
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json<{ host: ComputeHost }>().host.cloud).toMatchObject({
      label: '新名字',
      autoDestroyAt: null,
    });

    // 关机
    expect(
      (await s.req('POST', `/compute/cloud/instances/${instance.id}/action`, { action: 'halt' }))
        .statusCode,
    ).toBe(200);
    expect(inst.power_status).toBe('stopped');

    // 不能当普通服务器删
    expect((await s.req('DELETE', `/compute/hosts/${hostId}`)).statusCode).toBe(409);

    // 别人看不到、动不了
    const other = await signup(t.app);
    expect((await other.req('GET', `/compute/hosts/${hostId}/stats`)).statusCode).toBe(404);
    expect(
      (await other.req('POST', `/compute/cloud/instances/${instance.id}/destroy`)).statusCode,
    ).toBe(404);

    // 销毁
    expect(
      (await s.req('POST', `/compute/cloud/instances/${instance.id}/destroy`)).statusCode,
    ).toBe(200);
    expect(vultr.instances.has(instance.instanceId!)).toBe(false);
    expect(vultr.instances.has('foreign-1')).toBe(true);
    expect(vultr.calls.some((c) => c.path.includes('foreign-1'))).toBe(false);
    hosts = (await s.req('GET', '/compute/hosts')).json<{ hosts: ComputeHost[] }>().hosts;
    expect(hosts).toHaveLength(0);
    const hist = (await s.req('GET', '/compute/cloud/history')).json<{
      instances: ComputeCloudInstance[];
    }>().instances;
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ status: 'destroyed', manual: true });
    expect(hist[0]!.costUsd).toBeGreaterThan(0);
  });

  it('到了自动销毁时间就销毁', async () => {
    const s = await signup(t.app);
    const res = await s.req('POST', '/compute/cloud/rent', {
      plan: 'vc2-1c-1gb',
      region: 'nrt',
      label: 'auto',
      autoDestroyHours: 1,
    });
    const { instance } = res.json<{ instance: ComputeCloudInstance }>();
    const prov = computeFor(t.config)!.provisioner!;
    await prov.sweep(Date.now() + 2 * 3600_000);
    const row = await prov.row(instance.id);
    expect(row?.status).toBe('destroyed');
    expect(vultr.instances.has(instance.instanceId!)).toBe(false);
  });

  it('我的服务器：密码加密存储、接口不返回；拒绝内网地址；测试连接记指纹并识别 Slurm', async () => {
    const s = await signup(t.app);
    const bad = await s.req('POST', '/compute/hosts', {
      name: 'x',
      host: '127.0.0.1',
      username: 'u',
      authType: 'password',
    });
    expect(bad.statusCode).toBe(422); // 缺密码

    const created = await s.req('POST', '/compute/hosts', {
      name: '学校超算',
      category: 'school',
      host: '127.0.0.1',
      port: ssh.port,
      username: 'u',
      authType: 'password',
      secret: 'pw-123456',
    });
    expect(created.statusCode).toBe(201);
    const host = created.json<{ host: ComputeHost }>().host;
    expect(host).toMatchObject({ hasSecret: true, category: 'school', authType: 'password' });
    expect(JSON.stringify(created.json())).not.toContain('pw-123456');
    const [row] = await t.app.ctx.db.db
      .select()
      .from(computeHosts)
      .where(eq(computeHosts.id, host.id));
    expect(row!.secretEnc).toMatch(/^v1\./u);
    expect(row!.secretEnc).not.toContain('pw-123456');

    const check = (await s.req('POST', `/compute/hosts/${host.id}/check`)).json<ComputeHostCheck>();
    expect(check.ok).toBe(true);
    expect(check.message).toContain('Slurm');
    expect(check.host.hostKeySha256).toBe(ssh.fingerprint);
    expect(check.host.info).toMatchObject({ cpus: 64, os: 'Ubuntu 24.04 LTS' });
    expect(check.host.info?.slurm).toHaveLength(2);

    const stats = (await s.req('GET', `/compute/hosts/${host.id}/stats`)).json<ComputeHostStats>();
    expect(stats.disks).toHaveLength(2);

    // 指纹不一致 → 拒绝
    await t.app.ctx.db.db
      .update(computeHosts)
      .set({ hostKeySha256: 'SHA256:somethingelse' })
      .where(eq(computeHosts.id, host.id));
    const mitm = (await s.req('POST', `/compute/hosts/${host.id}/check`)).json<ComputeHostCheck>();
    expect(mitm.ok).toBe(false);
    expect(mitm.message).toContain('指纹');
    await s.req('PATCH', `/compute/hosts/${host.id}`, { resetHostKey: true });
    expect(
      (await s.req('POST', `/compute/hosts/${host.id}/check`)).json<ComputeHostCheck>().ok,
    ).toBe(true);

    // 密码错
    await s.req('PATCH', `/compute/hosts/${host.id}`, { secret: 'wrong' });
    const wrong = (await s.req('POST', `/compute/hosts/${host.id}/check`)).json<ComputeHostCheck>();
    expect(wrong.ok).toBe(false);
    expect(wrong.message).toContain('认证失败');

    expect((await s.req('DELETE', `/compute/hosts/${host.id}`)).statusCode).toBe(200);
    expect((await s.req('GET', '/compute/hosts')).json<{ hosts: ComputeHost[] }>().hosts).toEqual(
      [],
    );
  });

  it('研协密钥登录 + SFTP：列目录、上传、下载、新建、删除', async () => {
    const s = await signup(t.app);
    userPub = (await s.req('GET', '/compute/ssh-key')).json<ComputeSshKey>().publicKey;
    const host = (
      await s.req('POST', '/compute/hosts', {
        name: '实验室',
        host: '127.0.0.1',
        port: ssh.port,
        username: 'u',
      })
    ).json<{ host: ComputeHost }>().host;
    expect(host.authType).toBe('srh-key');
    expect(
      (await s.req('POST', `/compute/hosts/${host.id}/check`)).json<ComputeHostCheck>().ok,
    ).toBe(true);

    const ls = (await s.req('GET', `/compute/hosts/${host.id}/files`)).json<ComputeFilesResponse>();
    expect(ls.path).toBe('/home/u');
    expect(ls.entries.map((e) => [e.name, e.type])).toEqual([
      ['results', 'dir'],
      ['run.py', 'file'],
    ]);

    // 上传
    const boundary = '----srhtest';
    const payload = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="data.csv"\r\nContent-Type: text/csv\r\n\r\na,b\n1,2\n\r\n--${boundary}--\r\n`,
    );
    const up = await t.app.inject({
      method: 'POST',
      url: `/api/v1/compute/hosts/${host.id}/files/upload?path=${encodeURIComponent('/home/u/results')}`,
      headers: { cookie: s.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(up.statusCode).toBe(201);
    expect(up.json<{ path: string }>().path).toBe('/home/u/results/data.csv');
    expect(ssh.files.get('/home/u/results/data.csv')?.data.toString()).toBe('a,b\n1,2\n');

    // 下载
    const dl = await t.app.inject({
      method: 'GET',
      url: `/api/v1/compute/hosts/${host.id}/files/download?path=${encodeURIComponent('run.py')}`,
      headers: { cookie: s.cookie },
    });
    expect(dl.statusCode).toBe(200);
    expect(dl.body).toBe('print(1)\n');
    expect(dl.headers['content-disposition']).toContain('run.py');

    // 新建、删除；非空目录删不掉；家目录删不掉
    expect(
      (await s.req('POST', `/compute/hosts/${host.id}/files/mkdir`, { path: 'out' })).statusCode,
    ).toBe(200);
    expect(ssh.files.get('/home/u/out')?.dir).toBe(true);
    expect(
      (await s.req('POST', `/compute/hosts/${host.id}/files/delete`, { path: '/home/u/results' }))
        .statusCode,
    ).toBe(409);
    expect(
      (await s.req('POST', `/compute/hosts/${host.id}/files/delete`, { path: '~' })).statusCode,
    ).toBe(422);
    expect(
      (await s.req('POST', `/compute/hosts/${host.id}/files/delete`, { path: 'run.py' }))
        .statusCode,
    ).toBe(200);
    expect(ssh.files.has('/home/u/run.py')).toBe(false);
  }, 30_000);

  it('浏览器终端：登录会话才能连，跨站来源拒绝；输入输出经 SSH 往返', async () => {
    const s = await signup(t.app);
    userPub = (await s.req('GET', '/compute/ssh-key')).json<ComputeSshKey>().publicKey;
    const host = (
      await s.req('POST', '/compute/hosts', {
        name: '终端',
        host: '127.0.0.1',
        port: ssh.port,
        username: 'u',
      })
    ).json<{ host: ComputeHost }>().host;
    const url = `/api/v1/compute/hosts/${host.id}/terminal?cols=80&rows=24`;

    // 没登录 / 跨站来源都连不上
    await expect(t.app.injectWS(url, {})).rejects.toThrow();
    await expect(
      t.app.injectWS(url, { headers: { cookie: s.cookie, origin: 'https://evil.example' } }),
    ).rejects.toThrow();

    const text: string[] = [];
    const frames: Record<string, unknown>[] = [];
    const ws = await t.app.injectWS(
      url,
      { headers: { cookie: s.cookie } },
      {
        onInit: (socket) =>
          socket.on('message', (raw: Buffer, isBinary: boolean) => {
            if (isBinary) text.push(raw.toString('utf8'));
            else frames.push(JSON.parse(raw.toString('utf8')) as Record<string, unknown>);
          }),
      },
    );
    const waitFor = async (pred: () => boolean) => {
      for (let i = 0; i < 300 && !pred(); i++) await new Promise((r) => setTimeout(r, 10));
      expect(pred()).toBe(true);
    };
    await waitFor(() => frames.some((f) => f.state === 'ready'));
    expect(frames.find((f) => f.state === 'ready')?.fingerprint).toBe(ssh.fingerprint);
    await waitFor(() => text.join('').includes('fake$'));
    ws.send(JSON.stringify({ type: 'input', data: 'ls\r' }));
    await waitFor(() => text.join('').includes('echo:ls'));
    ws.send(JSON.stringify({ type: 'resize', cols: 120, rows: 40 }));
    ws.send(JSON.stringify({ type: 'input', data: 'exit\r' }));
    await waitFor(() => frames.some((f) => f.type === 'closed'));
    ws.terminate();
  });

  it('默认拒绝内网地址（防止借 SSH 探测服务器所在内网）', async () => {
    const strict = await makeApp({ COMPUTE_NODES_ENABLED: 'true' });
    const s = await signup(strict.app);
    const host = (
      await s.req('POST', '/compute/hosts', {
        name: 'meta',
        host: '169.254.169.254',
        username: 'root',
      })
    ).json<{ host: ComputeHost }>().host;
    const check = (await s.req('POST', `/compute/hosts/${host.id}/check`)).json<ComputeHostCheck>();
    expect(check.ok).toBe(false);
    expect(check.message).toContain('内网');
    await strict.close();
  }, 60_000);
});
