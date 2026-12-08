import 'dotenv/config';
import { isAbsolute } from 'node:path';
import { loadConfig } from '../../config';
import { createDb } from '../../db/client';
import { CredentialReadError } from '.';
import { addCredentialKey, createCredentialKeyring } from './keyring';
import { synchronizeCredentials } from './migrate';

async function main() {
  const [command, file, ...rest] = process.argv.slice(2);
  if (
    (command === 'keyring-create' || command === 'keyring-add') &&
    file &&
    isAbsolute(file) &&
    !rest.length
  ) {
    if (command === 'keyring-create') createCredentialKeyring(file);
    else addCredentialKey(file);
    console.log('凭据密钥环已保存');
    return;
  }
  if ((command !== 'check' && command !== 'migrate') || file) {
    console.error(
      '用法：credentials.js check | migrate | keyring-create <绝对路径> | keyring-add <绝对路径>',
    );
    process.exitCode = 2;
    return;
  }

  const config = loadConfig();
  const db = await createDb(config.DATABASE_URL);
  try {
    const counts = await synchronizeCredentials(config, db.db, command);
    console.log(
      `凭据校验：当前 ${counts.current}，旧密钥 ${counts.outdated}，明文 ${counts.legacy}`,
    );
    if (command === 'check' && (counts.outdated || counts.legacy)) process.exitCode = 1;
  } finally {
    await db.close();
  }
}

main().catch((err: unknown) => {
  // Drizzle 和环境校验错误可能携带查询参数或配置输入；此命令只输出固定诊断。
  if (err instanceof CredentialReadError) {
    console.error('凭据解密失败，请确认密钥环仍包含历史密钥');
  } else {
    console.error('凭据操作失败，请检查配置、文件权限和数据库连接');
  }
  process.exitCode = 1;
});
