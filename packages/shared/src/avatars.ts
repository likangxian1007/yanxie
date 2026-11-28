import { AVATAR_PRESET_GROUPS } from './avatars-presets';

/**
 * 用户头像（users.avatar_url / User.avatarUrl）的取值：
 *   null                → 首字母 + 头像色（老用户默认）
 *   `preset:<id>`       → 预置头像，图片在 Web 的 `avatars/<id>.svg`
 *   `upload:<文件名>`    → 自己上传的图片，GET /api/v1/avatars/<文件名>
 *   http(s)://…         → 外部图片（历史数据兼容，接口不接受写入）
 * 各端统一用 avatarImageUrl() 换成能放进 <img src> 的地址。
 */
export { AVATAR_PRESET_GROUPS };

export type AvatarPresetGroupId = (typeof AVATAR_PRESET_GROUPS)[number]['id'];

export const AVATAR_PRESET_IDS: readonly string[] = AVATAR_PRESET_GROUPS.flatMap((g) => [
  ...g.items,
]);
const PRESET_SET = new Set(AVATAR_PRESET_IDS);

export const AVATAR_PRESET_PREFIX = 'preset:';
export const AVATAR_UPLOAD_PREFIX = 'upload:';
/** 上传头像的文件名：<随机 24 位十六进制>.<扩展名> */
export const AVATAR_UPLOAD_FILE_RE = /^[a-f0-9]{24}\.(png|jpg|webp|gif)$/u;
/** 上传头像大小上限（前端会先裁成 256×256，正常只有几十 KB） */
export const AVATAR_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;

export function isAvatarPresetId(id: string): boolean {
  return PRESET_SET.has(id);
}

export function presetAvatarRef(id: string): string {
  return `${AVATAR_PRESET_PREFIX}${id}`;
}

/** 是不是自己上传的图片（`upload:…`） */
export function isUploadedAvatarRef(ref: string | null | undefined): ref is string {
  return Boolean(ref?.startsWith(AVATAR_UPLOAD_PREFIX));
}

/** `preset:<id>` → id；不是有效预置头像返回 null */
export function presetIdOf(ref: string | null | undefined): string | null {
  if (!ref?.startsWith(AVATAR_PRESET_PREFIX)) return null;
  const id = ref.slice(AVATAR_PRESET_PREFIX.length);
  return PRESET_SET.has(id) ? id : null;
}

/** 按种子（邮箱、用户 id）稳定地挑一个人物或萌物头像，给新注册用户做默认头像 */
export function defaultAvatarRefFor(seed: string): string {
  const pool = AVATAR_PRESET_GROUPS.filter(
    (g) => g.id === 'people' || g.id === 'creatures',
  ).flatMap((g) => [...g.items]);
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return presetAvatarRef(pool[h % pool.length]!);
}

/**
 * 头像取值 → 图片地址。
 * @param webBase Web 静态资源根（以 / 结尾，如 `/app/`），预置头像在其下的 avatars/
 * @param apiBase 接口根（不以 / 结尾，如 `/app/api/v1`），上传头像在其下的 /avatars/
 */
export function avatarImageUrl(
  ref: string | null | undefined,
  webBase: string,
  apiBase: string,
): string | null {
  if (!ref) return null;
  const preset = presetIdOf(ref);
  if (preset) return `${webBase}avatars/${preset}.svg`;
  if (ref.startsWith(AVATAR_UPLOAD_PREFIX)) {
    const file = ref.slice(AVATAR_UPLOAD_PREFIX.length);
    return AVATAR_UPLOAD_FILE_RE.test(file) ? `${apiBase}/avatars/${file}` : null;
  }
  if (/^https?:\/\//u.test(ref) || ref.startsWith('/') || ref.startsWith('data:image/')) return ref;
  return null;
}
