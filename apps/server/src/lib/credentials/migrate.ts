import { asc, eq, gt } from 'drizzle-orm';
import type { AppConfig } from '../../config';
import type { Db } from '../../db/client';
import { llmProviders, mcpServers, notifySubscriptions } from '../../db/schema';
import { maskUrl } from '../../modules/notify/webhook-url';
import { refreshCredential, type CredentialCounts } from '.';
import { credentialKeyring } from './keyring';

const PAGE_SIZE = 100;

/**
 * 检查时验证密文完整性；迁移时原子转换旧数据和历史密钥密文。
 * 迁移仅改凭据列，不触发业务事件，也不改变更新时间。
 */
export async function synchronizeCredentials(
  config: AppConfig,
  db: Db,
  mode: 'check' | 'migrate',
): Promise<CredentialCounts> {
  credentialKeyring(config, mode === 'migrate');
  const counts: CredentialCounts = { current: 0, legacy: 0, outdated: 0 };
  return db.transaction(async (tx) => {
    let after = '';
    while (true) {
      const query = tx
        .select({ id: llmProviders.id, apiKey: llmProviders.apiKey })
        .from(llmProviders)
        .where(gt(llmProviders.id, after))
        .orderBy(asc(llmProviders.id))
        .limit(PAGE_SIZE);
      const rows = await (mode === 'migrate' ? query.for('update') : query);
      if (!rows.length) break;
      for (const row of rows) {
        if (!row.apiKey) continue; // 空串表示模型未配置凭据
        const { value: apiKey } = refreshCredential(
          config,
          counts,
          mode,
          row.apiKey,
          'llm.apiKey',
          row.id,
        );
        if (apiKey !== row.apiKey)
          await tx.update(llmProviders).set({ apiKey }).where(eq(llmProviders.id, row.id));
      }
      after = rows.at(-1)!.id;
    }

    after = '';
    while (true) {
      const query = tx
        .select({ id: mcpServers.id, env: mcpServers.env, headers: mcpServers.headers })
        .from(mcpServers)
        .where(gt(mcpServers.id, after))
        .orderBy(asc(mcpServers.id))
        .limit(PAGE_SIZE);
      const rows = await (mode === 'migrate' ? query.for('update') : query);
      if (!rows.length) break;
      for (const row of rows) {
        const changes: Partial<Pick<typeof row, 'env' | 'headers'>> = {};
        for (const field of ['env', 'headers'] as const) {
          let changed = false;
          const next = Object.fromEntries(
            Object.entries(row[field]).map(([name, stored]) => {
              const { value: renewed } = refreshCredential(
                config,
                counts,
                mode,
                stored,
                `mcp.${field}`,
                row.id,
                name,
              );
              if (renewed !== stored) changed = true;
              return [name, renewed];
            }),
          );
          if (changed) changes[field] = next;
        }
        if (Object.keys(changes).length)
          await tx.update(mcpServers).set(changes).where(eq(mcpServers.id, row.id));
      }
      after = rows.at(-1)!.id;
    }

    after = '';
    while (true) {
      const query = tx
        .select({
          id: notifySubscriptions.id,
          url: notifySubscriptions.url,
          urlHint: notifySubscriptions.urlHint,
          provider: notifySubscriptions.provider,
        })
        .from(notifySubscriptions)
        .where(gt(notifySubscriptions.id, after))
        .orderBy(asc(notifySubscriptions.id))
        .limit(PAGE_SIZE);
      const rows = await (mode === 'migrate' ? query.for('update') : query);
      if (!rows.length) break;
      for (const row of rows) {
        const { value: url, plaintext } = refreshCredential(
          config,
          counts,
          mode,
          row.url,
          'notify.url',
          row.id,
        );
        if (mode === 'migrate') {
          const urlHint = maskUrl(plaintext, row.provider);
          if (url !== row.url || urlHint !== row.urlHint)
            await tx
              .update(notifySubscriptions)
              .set({ url, urlHint })
              .where(eq(notifySubscriptions.id, row.id));
        }
      }
      after = rows.at(-1)!.id;
    }
    return counts;
  });
}
