import { readFileSync } from 'node:fs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  NOTEBOOK_ENV_IDS,
  type Notebook,
  type NotebookEnvDetail,
  type NotebookEnvList,
} from '@srh/shared';
import { notebookTools } from '../../src/agents/tools/notebooks';
import type { ToolContext } from '../../src/agents/tools/types';
import { setKernelManager } from '../../src/modules/notebooks';
import { ENV_DEFS } from '../../src/modules/notebooks/envs/catalog';
import {
  debUpstream,
  decodeReportLabel,
  envsWithPackage,
  resetEnvStateCache,
} from '../../src/modules/notebooks/envs/service';
import { KernelGatewayClient } from '../../src/modules/notebooks/kernel/gateway';
import type { KernelHost } from '../../src/modules/notebooks/kernel/host';
import { KernelManager } from '../../src/modules/notebooks/kernel/manager';
import { liveDocument } from '../../src/realtime/collab';
import { makeApp, setupProject, type Session, type TestApp } from '../helpers';

const REPO = resolve(__dirname, '../../../..');

function report(env: string, passed = true) {
  return {
    schema: 1,
    env,
    at: '2026-11-25T13:00:00+00:00',
    passed,
    durationMs: 4210,
    python: '3.12.12',
    local: 'Windows 本机虚拟环境',
    checks: [
      { name: 'import pingouin', ok: true, ms: 310, detail: '0.7.0' },
      { name: "问卷信度 Cronbach's α（pingouin）", ok: passed, ms: 12, detail: 'α = 0.812' },
    ],
    figure: { title: '社科环境自检：问卷各题均值', png: 'iVBORw0KGgo=', bytes: 8, font: 'Noto' },
    packages: [
      ['pingouin', '0.7.0'],
      ['numpy', '2.5.5'],
    ],
  };
}

describe('notebook envs: catalog and lock files', () => {
  it('every env id has a definition, a lock file and a manifest entry', () => {
    expect(ENV_DEFS.map((d) => d.id).sort()).toEqual([...NOTEBOOK_ENV_IDS].sort());
    for (const id of NOTEBOOK_ENV_IDS) {
      const lock = readFileSync(join(REPO, 'deploy/kernel/envs', id, 'requirements.lock'), 'utf8');
      // 完整依赖锁：每个包都是精确版本
      const pins = lock.split('\n').filter((l) => /^[a-z0-9]/i.test(l));
      expect(pins.length).toBeGreaterThan(50);
      for (const p of pins) expect(p).toMatch(/^[A-Za-z0-9_.-]+(\[[^\]]+\])?==\S+/);
    }
  });

  it('manifest.generated.json matches the lock files (run gen-manifest.mjs after editing locks)', async () => {
    const gen = (await import(
      join(REPO, 'deploy/kernel/envs/gen-manifest.mjs').replace(/\\/g, '/')
    )) as { buildManifest: () => unknown };
    const committed = JSON.parse(
      readFileSync(
        join(REPO, 'apps/server/src/modules/notebooks/envs/manifest.generated.json'),
        'utf8',
      ),
    ) as unknown;
    expect(gen.buildManifest()).toEqual(committed);
  });

  it('highlights are real packages in each env', () => {
    resetEnvStateCache();
    for (const def of ENV_DEFS) {
      for (const h of def.highlights) {
        expect(envsWithPackage(h), `${def.id}: ${h}`).toContain(def.id);
      }
    }
  });

  it('decodes the image label written by build-env.sh', () => {
    const r = report('social');
    const label = gzipSync(Buffer.from(JSON.stringify(r))).toString('base64');
    expect(decodeReportLabel(label)?.checks).toHaveLength(2);
    expect(decodeReportLabel('not-base64-gzip')).toBeNull();
    expect(decodeReportLabel(undefined)).toBeNull();
  });

  it('strips Debian epochs and revisions from R package versions', () => {
    expect(debUpstream('1.1-37-1')).toBe('1.1-37');
    expect(debUpstream('1.10.7+dfsg-1')).toBe('1.10.7');
    expect(debUpstream('1:20240730+repack1-1')).toBe('20240730+repack1');
    expect(debUpstream('4.5.0-3')).toBe('4.5.0');
  });
});

class FakeGateway extends KernelGatewayClient {
  readonly kernelNames: string[] = [];
  constructor() {
    super({ baseUrl: 'http://fake', token: '' });
  }
  override async startKernel(name = 'python3'): Promise<string> {
    this.kernelNames.push(name);
    return `k${this.kernelNames.length}`;
  }
  override async kernelState(): Promise<string | null> {
    return 'idle';
  }
  override async shutdown() {
    return undefined;
  }
}

describe('notebook envs: REST', () => {
  let t: TestApp;
  let owner: Session;
  let member: Session;
  let guest: Session;
  let pid: string;
  const reportDir = mkdtempSync(join(tmpdir(), 'srh-env-report-'));

  beforeAll(async () => {
    writeFileSync(join(reportDir, 'social.json'), JSON.stringify(report('social')));
    t = await makeApp({ KERNEL_MODE: 'gateway', KERNEL_ENV_REPORT_DIR: reportDir });
    const s = await setupProject(t.app, ['member', 'guest']);
    owner = s.owner;
    [member, guest] = s.others as [Session, Session];
    pid = s.project.id;
  }, 60_000);
  afterEach(() => resetEnvStateCache());
  afterAll(() => t.close(), 60_000);

  it('401 without a session, 404 for strangers', async () => {
    const anon = await t.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${pid}/notebook-envs`,
    });
    expect(anon.statusCode).toBe(401);
    const stranger = (await setupProject(t.app, [])).owner;
    expect((await stranger.req('GET', `/projects/${pid}/notebook-envs`)).statusCode).toBe(404);
  });

  it('lists all envs with the project default and the self-test status', async () => {
    const res = await guest.req('GET', `/projects/${pid}/notebook-envs`);
    expect(res.statusCode).toBe(200);
    const list = res.json<NotebookEnvList>();
    expect(list.defaultEnv).toBe('general');
    expect(list.envs.map((e) => e.id)).toEqual([...NOTEBOOK_ENV_IDS]);
    const social = list.envs.find((e) => e.id === 'social')!;
    expect(social.selfTest).toMatchObject({ status: 'passed', total: 2, passed: 2 });
    expect(social.selfTest.at).toBe('2026-11-25T13:00:00+00:00');
    expect(social.highlights.find((h) => h.name === 'pingouin')?.version).toBe('0.7.0');
    // 没有报告的环境：本地网关模式下可用但没自检过
    expect(list.envs.find((e) => e.id === 'bio')!.selfTest.status).toBe('unknown');
    const r = list.envs.find((e) => e.id === 'r')!;
    expect(r.language).toBe('r');
    expect(r.highlights.map((h) => h.name)).toContain('lavaan');
  });

  it('returns the full package list, checks and figure of one env', async () => {
    const res = await member.req('GET', `/projects/${pid}/notebook-envs/social`);
    expect(res.statusCode).toBe(200);
    const d = res.json<NotebookEnvDetail>();
    expect(d.packages.length).toBeGreaterThan(100);
    expect(d.packages.filter((p) => p.key).map((p) => p.name)).toEqual(
      expect.arrayContaining(['pingouin', 'semopy', 'linearmodels', 'pyreadstat']),
    );
    expect(d.checks[1]?.detail).toBe('α = 0.812');
    expect(d.figure?.src.startsWith('data:image/png;base64,')).toBe(true);

    const r = (
      await member.req('GET', `/projects/${pid}/notebook-envs/r`)
    ).json<NotebookEnvDetail>();
    const lme4 = r.packages.find((p) => p.name === 'lme4');
    expect(lme4).toMatchObject({ kind: 'r', key: true, version: '1.1-37' });
    expect(r.packages.find((p) => p.name === 'R')?.version).toBe('4.5.0');

    expect((await member.req('GET', `/projects/${pid}/notebook-envs/matlab`)).statusCode).toBe(404);
  });

  it('only owner / advisor can change the project default; bad env is 422', async () => {
    expect(
      (await member.req('PUT', `/projects/${pid}/notebook-envs/default`, { env: 'social' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await owner.req('PUT', `/projects/${pid}/notebook-envs/default`, { env: 'nope' }))
        .statusCode,
    ).toBe(422);
    const ok = await owner.req('PUT', `/projects/${pid}/notebook-envs/default`, { env: 'social' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<NotebookEnvList>().defaultEnv).toBe('social');

    // 新建 Notebook 不指定环境时用课题默认；也可以指定
    const a = (await member.req('POST', `/projects/${pid}/notebooks`, {})).json<Notebook>();
    expect(a.env).toBe('social');
    const b = (
      await member.req('POST', `/projects/${pid}/notebooks`, { title: 'R', env: 'r' })
    ).json<Notebook>();
    expect(b.env).toBe('r');
    expect(b.language).toBe('r');
    expect(
      (await member.req('POST', `/projects/${pid}/notebooks`, { env: 'matlab' })).statusCode,
    ).toBe(422);
    await owner.req('PUT', `/projects/${pid}/notebook-envs/default`, { env: 'general' });
  });

  it('starts the env kernel, and switching env shuts the old kernel and updates kernelspec', async () => {
    const gw = new FakeGateway();
    const endpoints: string[] = [];
    const host: KernelHost = {
      mode: 'gateway',
      endpoint: async (_p, env) => {
        endpoints.push(env ?? 'general');
        return { baseUrl: 'http://fake', token: '' };
      },
      release: async () => undefined,
    };
    const mgr = new KernelManager(t.app.ctx, host, { clientFactory: () => gw });
    setKernelManager(t.app.ctx, mgr);
    try {
      const nb = (
        await member.req('POST', `/projects/${pid}/notebooks`, { title: '面板', env: 'r' })
      ).json<Notebook>();
      // 只验证启动路径（假网关不回 kernel_info，ensureSession 会超时失败，这里不等它）
      void mgr.ensureSession(nb.id, pid).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 50));
      expect(endpoints).toEqual(['r']);
      expect(gw.kernelNames).toEqual(['ir']);

      expect(
        (await guest.req('PATCH', `/projects/${pid}/notebooks/${nb.id}`, { env: 'social' }))
          .statusCode,
      ).toBe(403);
      const res = await member.req('PATCH', `/projects/${pid}/notebooks/${nb.id}`, {
        env: 'social',
      });
      expect(res.statusCode).toBe(200);
      expect(res.json<Notebook>()).toMatchObject({ env: 'social', language: 'python' });
      expect(mgr.runningEnv(nb.id)).toBeNull();
      const doc = liveDocument(t.app.ctx, nb.id) ?? new Y.Doc();
      const meta = doc.getMap('meta').get('metadata') as
        { kernelspec?: { name: string } } | undefined;
      if (liveDocument(t.app.ctx, nb.id)) expect(meta?.kernelspec?.name).toBe('python3');
    } finally {
      await mgr.close();
    }
  });

  it('agent tools see the env and its key packages', async () => {
    const nb = (
      await member.req('POST', `/projects/${pid}/notebooks`, { title: '问卷', env: 'social' })
    ).json<Notebook>();
    const read = notebookTools.find((x) => x.name === 'read_notebook')!;
    const tc = {
      ctx: t.app.ctx,
      project: { id: pid },
      actor: { kind: 'agent', id: 'agt', name: '研协' },
      setActivity: async () => undefined,
    } as unknown as ToolContext;
    const out = (await read.run(tc, { notebook_id: nb.id, include_outputs: false })) as {
      env: { id: string; key_packages: string[]; hint: string };
    };
    expect(out.env.id).toBe('social');
    expect(out.env.key_packages.some((p) => p.startsWith('semopy '))).toBe(true);
    expect(out.env.hint).toContain('cronbach_alpha');
  });
});
