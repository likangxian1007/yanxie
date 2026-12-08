import { chmodSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LlmProvider, McpServer, NotifySubscription } from '@srh/shared';
import { projectProviders } from '../src/agents/llm/registry';
import { loadConfig } from '../src/config';
import { llmProviders, mcpServers, notifySubscriptions } from '../src/db/schema';
import { CredentialReadError, openCredential, sealCredential } from '../src/lib/credentials';
import {
  addCredentialKey,
  createCredentialKeyring,
  credentialKeyring,
} from '../src/lib/credentials/keyring';
import { synchronizeCredentials } from '../src/lib/credentials/migrate';
import { setNotifySenderForTest } from '../src/modules/notify/deliver';
import { makeApp, setupProject, type TestApp } from './helpers';

describe('凭据密钥与密文', () => {
  it('采用随机 nonce，拒绝跨行、字段、键名复制和篡改', () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    const value = '仅供测试的虚构数据';
    const sealed = sealCredential(config, value, 'mcp.headers', 'row-1', 'X-Auth');
    expect(sealed).toMatch(/^srh-credential:v1:/u);
    expect(sealed).not.toContain(value);
    expect(sealed).not.toBe(sealCredential(config, value, 'mcp.headers', 'row-1', 'X-Auth'));
    expect(openCredential(config, sealed, 'mcp.headers', 'row-1', 'X-Auth')).toBe(value);
    expect(() => openCredential(config, sealed, 'mcp.headers', 'row-2', 'X-Auth')).toThrow(
      CredentialReadError,
    );
    expect(() => openCredential(config, sealed, 'mcp.env', 'row-1', 'X-Auth')).toThrow(
      CredentialReadError,
    );
    expect(() => openCredential(config, sealed, 'mcp.headers', 'row-1', 'X-Other')).toThrow(
      CredentialReadError,
    );
    const tampered = sealed.replace(
      /:([A-Za-z0-9_-]+)$/u,
      (_, tag: string) => `:${tag[0] === 'a' ? 'b' : 'a'}${tag.slice(1)}`,
    );
    expect(() => openCredential(config, tampered, 'mcp.headers', 'row-1', 'X-Auth')).toThrow(
      CredentialReadError,
    );
    expect(() =>
      openCredential(config, sealed.replace(':v1:', ':v2:'), 'mcp.headers', 'row-1', 'X-Auth'),
    ).toThrow(CredentialReadError);
    expect(() =>
      openCredential(loadConfig({ NODE_ENV: 'test' }), sealed, 'mcp.headers', 'row-1', 'X-Auth'),
    ).toThrow(CredentialReadError);
  });

  it('在标准档持久化随机密钥，保护档需要独立的私有文件', () => {
    const directory = mkdtempSync(join(tmpdir(), 'srh-keyring-'));
    try {
      const standard = { NODE_ENV: 'test', CREDENTIAL_KEYRING_DIR: directory };
      const first = loadConfig(standard);
      const value = sealCredential(first, '虚构凭据', 'llm.apiKey', 'model-1');
      const file = join(directory, 'keyring.json');
      expect(openCredential(loadConfig(standard), value, 'llm.apiKey', 'model-1')).toBe('虚构凭据');
      const protectedEnv = { NODE_ENV: 'test', YANXIE_SECURITY: 'protected' };
      expect(() => credentialKeyring(loadConfig(protectedEnv))).toThrow('CREDENTIAL_KEYRING_FILE');
      const config = loadConfig({ ...protectedEnv, CREDENTIAL_KEYRING_FILE: file });
      expect(openCredential(config, value, 'llm.apiKey', 'model-1')).toBe('虚构凭据');
      expect(openCredential(config, '', 'llm.apiKey', 'model-1')).toBe('');
      expect(() => openCredential(config, '明文', 'llm.apiKey', 'model-1')).toThrow(
        CredentialReadError,
      );
      expect(() => createCredentialKeyring(file)).toThrow();
      if (process.platform !== 'win32') {
        expect(statSync(file).mode & 0o777).toBe(0o600);
        chmodSync(file, 0o644);
        expect(() =>
          credentialKeyring(loadConfig({ ...protectedEnv, CREDENTIAL_KEYRING_FILE: file })),
        ).toThrow('私有常规文件');
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('项目凭据管理', () => {
  let directory: string;
  let file: string;
  let t: TestApp;

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'srh-keyring-'));
    file = join(directory, 'keys.json');
    createCredentialKeyring(file);
    t = await makeApp({ CREDENTIAL_KEYRING_FILE: file, NOTIFY_ENABLED: 'true' });
  });

  afterAll(async () => {
    try {
      await t?.close();
    } finally {
      if (directory) rmSync(directory, { recursive: true, force: true });
    }
  });

  it('经 API 加密写入，旧明文能原子迁移，轮换后仍能调用原凭据', async () => {
    const modelValue = '虚构模型凭据';
    const mcpEnv = '虚构 MCP 环境凭据';
    const mcpHeader = 'fictional-mcp-header';
    const hookToken = 'fake-webhook-value-for-tests';
    const hook = `https://open.feishu.cn/open-apis/bot/v2/hook/${hookToken}`;
    const sender = vi.fn(async () => ({ ok: true, status: 200, snippet: '' }));
    setNotifySenderForTest(sender);

    try {
      const { owner, project } = await setupProject(t.app, []);
      const base = `/projects/${project.id}`;
      const providerRes = await owner.req('POST', `${base}/providers`, {
        name: '演示模型',
        baseUrl: 'https://example.com',
        models: [{ model: 'demo' }],
        apiKey: modelValue,
      });
      expect(providerRes.statusCode).toBe(201);
      const provider = providerRes.json<LlmProvider>();
      expect(provider.hasApiKey).toBe(true);

      const mcpRes = await owner.req('POST', `${base}/mcp-servers`, {
        name: 'demo-mcp',
        transport: 'http',
        url: 'https://1.1.1.1/mcp',
        env: { DEMO_VAR: mcpEnv },
        headers: { 'X-Demo': mcpHeader },
        enabled: false,
      });
      expect(mcpRes.statusCode).toBe(201);
      const mcp = mcpRes.json<McpServer>();
      expect(mcp.envKeys).toEqual(['DEMO_VAR']);
      expect(mcp.headerKeys).toEqual(['X-Demo']);

      const hookRes = await owner.req('POST', '/auth/me/notify', {
        name: '测试群',
        provider: 'feishu',
        url: hook,
      });
      expect(hookRes.statusCode).toBe(201);
      const subscription = hookRes.json<NotifySubscription>();
      for (const response of [providerRes, mcpRes, hookRes]) {
        for (const secret of [modelValue, mcpEnv, mcpHeader, hookToken])
          expect(response.body).not.toContain(secret);
      }

      const db = t.db.db;
      const read = async () => {
        const [[p], [m], [n]] = await Promise.all([
          db.select().from(llmProviders).where(eq(llmProviders.id, provider.id)),
          db.select().from(mcpServers).where(eq(mcpServers.id, mcp.id)),
          db.select().from(notifySubscriptions).where(eq(notifySubscriptions.id, subscription.id)),
        ]);
        return { p: p!, m: m!, n: n! };
      };
      const original = await read();
      for (const value of [
        original.p.apiKey,
        original.m.env.DEMO_VAR,
        original.m.headers['X-Demo'],
        original.n.url,
      ])
        expect(value).toMatch(/^srh-credential:v1:/u);
      expect(
        (await projectProviders(t.app.ctx, project.id)).find((p) => p.id === provider.id)?.apiKey,
      ).toBe(modelValue);

      const patched = await owner.req('PATCH', `${base}/mcp-servers/${mcp.id}`, {
        env: { DEMO_VAR: '' },
      });
      expect(patched.statusCode).toBe(200);
      const afterPatch = await read();
      expect(afterPatch.m.headers).toEqual(original.m.headers);
      expect(
        openCredential(t.config, afterPatch.m.env.DEMO_VAR!, 'mcp.env', mcp.id, 'DEMO_VAR'),
      ).toBe(mcpEnv);
      expect(
        (await owner.req('POST', `/auth/me/notify/${subscription.id}/test`)).json(),
      ).toMatchObject({ ok: true });
      expect(sender).toHaveBeenCalledWith(hook, expect.anything());

      await db
        .update(llmProviders)
        .set({ apiKey: modelValue })
        .where(eq(llmProviders.id, provider.id));
      await db
        .update(mcpServers)
        .set({ env: { DEMO_VAR: mcpEnv }, headers: { 'X-Demo': mcpHeader } })
        .where(eq(mcpServers.id, mcp.id));
      await db
        .update(notifySubscriptions)
        .set({ url: 'srh-credential:v1:malformed' })
        .where(eq(notifySubscriptions.id, subscription.id));
      await expect(synchronizeCredentials(t.config, db, 'migrate')).rejects.toBeInstanceOf(
        CredentialReadError,
      );
      expect((await read()).p.apiKey).toBe(modelValue); // 后面的坏密文不会留下半次迁移

      await db
        .update(notifySubscriptions)
        .set({ url: hook })
        .where(eq(notifySubscriptions.id, subscription.id));
      const oldCounts = { current: 0, outdated: 0, legacy: 4 };
      expect(await synchronizeCredentials(t.config, db, 'check')).toEqual(oldCounts);
      expect((await read()).p.apiKey).toBe(modelValue);
      expect(await synchronizeCredentials(t.config, db, 'migrate')).toEqual(oldCounts);
      expect(await synchronizeCredentials(t.config, db, 'check')).toEqual({
        current: 4,
        outdated: 0,
        legacy: 0,
      });
      const migrated = await read();
      expect(await synchronizeCredentials(t.config, db, 'migrate')).toEqual({
        current: 4,
        outdated: 0,
        legacy: 0,
      });
      expect(await read()).toEqual(migrated);

      addCredentialKey(file);
      const rotated = loadConfig({
        NODE_ENV: 'test',
        YANXIE_SECURITY: 'protected',
        CREDENTIAL_KEYRING_FILE: file,
      });
      expect(await synchronizeCredentials(rotated, db, 'check')).toEqual({
        current: 0,
        outdated: 4,
        legacy: 0,
      });
      expect(await synchronizeCredentials(rotated, db, 'migrate')).toEqual({
        current: 0,
        outdated: 4,
        legacy: 0,
      });
      expect(await synchronizeCredentials(rotated, db, 'check')).toEqual({
        current: 4,
        outdated: 0,
        legacy: 0,
      });
      const fresh = await read();
      expect(fresh.p.apiKey).not.toBe(migrated.p.apiKey);
      expect(fresh.p.updatedAt).toEqual(migrated.p.updatedAt);
      expect(openCredential(rotated, fresh.p.apiKey, 'llm.apiKey', provider.id)).toBe(modelValue);
      expect(openCredential(rotated, fresh.m.env.DEMO_VAR!, 'mcp.env', mcp.id, 'DEMO_VAR')).toBe(
        mcpEnv,
      );
      expect(
        openCredential(rotated, fresh.m.headers['X-Demo']!, 'mcp.headers', mcp.id, 'X-Demo'),
      ).toBe(mcpHeader);
      expect(openCredential(rotated, fresh.n.url, 'notify.url', subscription.id)).toBe(hook);
      expect(openCredential(rotated, migrated.n.url, 'notify.url', subscription.id)).toBe(hook);
    } finally {
      setNotifySenderForTest(null);
    }
  });
});
