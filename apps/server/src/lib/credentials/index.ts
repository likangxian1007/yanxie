import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { AppConfig } from '../../config';
import { credentialKeyring, KEY_ID } from './keyring';

const PREFIX = 'srh-credential:';
const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

type CredentialField = 'llm.apiKey' | 'notify.url' | 'mcp.env' | 'mcp.headers';
type CredentialScope = [field: CredentialField, id: string, name?: string];

function aad(keyId: string, scope: CredentialScope): Buffer {
  return Buffer.from(JSON.stringify([PREFIX, VERSION, keyId, ...scope]));
}

export class CredentialReadError extends Error {
  constructor() {
    super('无法解密凭据，请检查服务端凭据密钥环');
    this.name = 'CredentialReadError';
  }
}

export function sealCredential(
  config: AppConfig,
  plaintext: string,
  ...scope: CredentialScope
): string {
  const ring = credentialKeyring(config);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, ring.keys.get(ring.active)!, nonce, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(aad(ring.active, scope));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const data = [nonce, ciphertext, cipher.getAuthTag()].map((part) => part.toString('base64url'));
  return `${PREFIX}${[VERSION, ring.active, ...data].join(':')}`;
}

function decode(segment: string | undefined, bytes?: number): Buffer {
  if (!segment || !/^[A-Za-z0-9_-]+$/u.test(segment)) throw new CredentialReadError();
  const data = Buffer.from(segment, 'base64url');
  if ((bytes !== undefined && data.length !== bytes) || data.toString('base64url') !== segment)
    throw new CredentialReadError();
  return data;
}

function inspectCredential(config: AppConfig, stored: string, scope: CredentialScope) {
  if (!stored.startsWith(PREFIX)) return { plaintext: stored, state: 'legacy' } as const;
  const [version, keyId, iv, data, tag, ...rest] = stored.slice(PREFIX.length).split(':');
  if (version !== VERSION || !keyId || !KEY_ID.test(keyId) || rest.length)
    throw new CredentialReadError();
  const ring = credentialKeyring(config);
  const key = ring.keys.get(keyId);
  if (!key) throw new CredentialReadError();
  try {
    const decipher = createDecipheriv(ALGORITHM, key, decode(iv, NONCE_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(aad(keyId, scope));
    decipher.setAuthTag(decode(tag, TAG_BYTES));
    const plaintext: unknown = JSON.parse(
      Buffer.concat([decipher.update(decode(data)), decipher.final()]).toString('utf8'),
    );
    if (typeof plaintext !== 'string') throw new CredentialReadError();
    return { plaintext, state: keyId === ring.active ? 'current' : 'outdated' } as const;
  } catch {
    throw new CredentialReadError();
  }
}

export function openCredential(
  config: AppConfig,
  stored: string,
  ...scope: CredentialScope
): string {
  if (
    config.YANXIE_SECURITY === 'protected' &&
    !stored.startsWith(PREFIX) &&
    !(stored === '' && scope[0] === 'llm.apiKey')
  ) {
    throw new CredentialReadError();
  }
  return inspectCredential(config, stored, scope).plaintext;
}

/** 外部回包可能原样带回凭据，先遮盖再把诊断暴露给用户。 */
export function redactCredentialValues(text: string, values: Iterable<string>): string {
  for (const value of [...new Set(values)].sort((a, b) => b.length - a.length)) {
    if (value) text = text.replaceAll(value, '[已隐藏]');
  }
  return text;
}

export interface CredentialCounts {
  current: number;
  legacy: number;
  outdated: number;
}

export function refreshCredential(
  config: AppConfig,
  counts: CredentialCounts,
  mode: 'check' | 'migrate',
  stored: string,
  ...scope: CredentialScope
): { value: string; plaintext: string } {
  const { plaintext, state } = inspectCredential(config, stored, scope);
  counts[state]++;
  const value =
    mode === 'migrate' && state !== 'current'
      ? sealCredential(config, plaintext, ...scope)
      : stored;
  return { value, plaintext };
}
