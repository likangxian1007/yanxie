import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AVATAR_UPLOAD_FILE_RE, AVATAR_UPLOAD_PREFIX } from '@srh/shared';
import type { AppContext } from '../../context';

/** 上传头像的存储与校验；auth 模块换头像时也用这里删旧文件 */
export const AVATAR_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
} as const;
export type AvatarExt = keyof typeof AVATAR_MIME;

export function avatarDir(ctx: AppContext): string {
  return resolve(ctx.config.STORAGE_DIR, '_avatars');
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 按文件头判断图片格式，不信任文件名和 Content-Type */
export function sniffImage(buf: Buffer): AvatarExt | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 6 && /^GIF8[79]a$/u.test(buf.subarray(0, 6).toString('latin1'))) return 'gif';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/** 删除某个 `upload:` 头像对应的文件（不是上传头像就什么都不做） */
export async function removeUploadedAvatar(
  ctx: AppContext,
  ref: string | null | undefined,
): Promise<void> {
  if (!ref?.startsWith(AVATAR_UPLOAD_PREFIX)) return;
  const file = ref.slice(AVATAR_UPLOAD_PREFIX.length);
  if (!AVATAR_UPLOAD_FILE_RE.test(file)) return;
  await rm(join(avatarDir(ctx), file), { force: true }).catch(() => undefined);
}
