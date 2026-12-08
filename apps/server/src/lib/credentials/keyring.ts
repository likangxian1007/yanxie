import { randomBytes, randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  fchmodSync,
  fchownSync,
  fstatSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { AppConfig } from '../../config';

export interface CredentialKeyring {
  active: string;
  keys: ReadonlyMap<string, Buffer>;
}

type CredentialConfig = Pick<
  AppConfig,
  | 'NODE_ENV'
  | 'STORAGE_DIR'
  | 'CREDENTIAL_KEYRING_FILE'
  | 'CREDENTIAL_KEYRING_DIR'
  | 'YANXIE_SECURITY'
>;

export const KEY_ID = /^[A-Za-z0-9_-]{1,48}$/u;
const KEY_HEX = /^[0-9a-f]{64}$/iu;
const MAX_KEYRING_BYTES = 64 * 1024;
const cache = new WeakMap<CredentialConfig, CredentialKeyring>();

function newKeyring(previous?: CredentialKeyring): CredentialKeyring {
  const active = randomUUID();
  return { active, keys: new Map([...(previous?.keys ?? []), [active, randomBytes(32)]]) };
}

function isMissing(err: unknown): boolean {
  return err instanceof Error && 'code' in err && err.code === 'ENOENT';
}

function readKeyring(file: string) {
  const descriptor = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(descriptor);
    if (
      !stat.isFile() ||
      stat.size > MAX_KEYRING_BYTES ||
      (process.platform !== 'win32' && (stat.mode & 0o037) !== 0)
    )
      throw new Error('凭据密钥环必须是私有常规文件（可用 0600、0640 或 0440）');
    let input: unknown;
    try {
      input = JSON.parse(readFileSync(descriptor, 'utf8'));
    } catch {
      throw new Error('凭据密钥环必须是有效的 JSON');
    }
    if (
      !input ||
      typeof input !== 'object' ||
      !('active' in input) ||
      typeof input.active !== 'string' ||
      !('keys' in input) ||
      !input.keys ||
      typeof input.keys !== 'object' ||
      Array.isArray(input.keys)
    ) {
      throw new Error('凭据密钥环缺少 active 或 keys');
    }
    const keys = new Map<string, Buffer>();
    for (const [id, key] of Object.entries(input.keys)) {
      if (!KEY_ID.test(id) || typeof key !== 'string' || !KEY_HEX.test(key))
        throw new Error('凭据密钥环包含无效的编号或密钥');
      keys.set(id, Buffer.from(key, 'hex'));
    }
    if (!keys.has(input.active)) throw new Error('凭据密钥环缺少当前密钥');
    return { ring: { active: input.active, keys }, stat };
  } finally {
    closeSync(descriptor);
  }
}

function writeKeyring(file: string, ring: CredentialKeyring, previous?: Stats) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, `.${basename(file)}.${randomUUID()}.tmp`);
  const body = JSON.stringify({
    active: ring.active,
    keys: Object.fromEntries([...ring.keys].map(([id, key]) => [id, key.toString('hex')])),
  });
  if (Buffer.byteLength(body) > MAX_KEYRING_BYTES) throw new Error('凭据密钥环超过大小上限');
  const fd = openSync(temp, 'wx', 0o600);
  try {
    writeFileSync(fd, body, 'utf8');
    if (previous && process.platform !== 'win32') {
      const own = fstatSync(fd);
      if (own.uid !== previous.uid || own.gid !== previous.gid)
        fchownSync(fd, previous.uid, previous.gid);
      fchmodSync(fd, previous.mode & 0o777);
    }
    fsyncSync(fd);
    if (previous) renameSync(temp, file);
    else linkSync(temp, file); // 并发首次启动只会有一个密钥环，已有文件绝不覆盖
    if (process.platform !== 'win32') {
      const dirFd = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY);
      try {
        fsyncSync(dirFd);
      } finally {
        closeSync(dirFd);
      }
    }
  } finally {
    closeSync(fd);
    rmSync(temp, { force: true });
  }
}

export function createCredentialKeyring(file: string): void {
  writeKeyring(file, newKeyring());
}

/** 激活新密钥，保留历史密钥供旧密文和历史备份解密。 */
export function addCredentialKey(file: string): void {
  const lockFile = `${file}.lock`;
  const lock = openSync(lockFile, 'wx', 0o600);
  try {
    const old = readKeyring(file);
    writeKeyring(file, newKeyring(old.ring), old.stat);
  } finally {
    closeSync(lock);
    unlinkSync(lockFile);
  }
}

function loadKeyring(config: CredentialConfig, createIfMissing: boolean): CredentialKeyring {
  if (config.CREDENTIAL_KEYRING_FILE) return readKeyring(config.CREDENTIAL_KEYRING_FILE).ring;
  if (config.YANXIE_SECURITY === 'protected')
    throw new Error('protected 档需要显式配置 CREDENTIAL_KEYRING_FILE');
  if (config.NODE_ENV === 'test' && !config.CREDENTIAL_KEYRING_DIR) return newKeyring();

  const dir = config.CREDENTIAL_KEYRING_DIR || resolve(config.STORAGE_DIR, '../credentials');
  const file = join(dir, 'keyring.json');
  try {
    return readKeyring(file).ring;
  } catch (err) {
    if (!createIfMissing || !isMissing(err)) throw err;
  }
  try {
    createCredentialKeyring(file);
  } catch (err) {
    if (!(err instanceof Error && 'code' in err && err.code === 'EEXIST')) throw err;
  }
  return readKeyring(file).ring;
}

export function credentialKeyring(
  config: CredentialConfig,
  createIfMissing = true,
): CredentialKeyring {
  const cached = cache.get(config);
  if (cached) return cached;
  const ring = loadKeyring(config, createIfMissing);
  cache.set(config, ring);
  return ring;
}
