import { forwardRef, useState, type HTMLAttributes } from 'react';
import { BrandSymbol } from './BrandSymbol';
import { cn } from '@/lib/cn';
import { avatarSrc, useAvatarRef } from '@/lib/avatar';
import { initials, paletteFromString, paletteVar } from '@/lib/palette';

export type AvatarKind = 'user' | 'agent' | 'coordinator';
export type AvatarSize = 20 | 24 | 32 | 40 | 48 | 64;

export interface AvatarProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'color'> {
  name: string;
  /** 色板序号 0–7；不传时按名字稳定取色（首字母头像的底色） */
  color?: number | undefined;
  kind?: AvatarKind;
  size?: AvatarSize;
  /**
   * 头像：User.avatarUrl 的取值（`preset:…` / `upload:…`）或图片地址。
   * 传 null 表示明确没有头像（显示首字母）；不传时按 userId 从成员索引里找。
   */
  src?: string | null | undefined;
  /** 用户 id：没传 src 时从成员 / 当前用户的头像索引里取头像 */
  userId?: string | null | undefined;
  /** 堆叠时的 2px canvas 外圈 */
  ring?: boolean;
}

const SIZE: Record<AvatarSize, { box: string; text: string }> = {
  20: { box: 'size-5', text: 'text-[0.625rem]' },
  24: { box: 'size-6', text: 'text-[0.6875rem]' },
  32: { box: 'size-8', text: 'text-small' },
  40: { box: 'size-10', text: 'text-h3' },
  48: { box: 'size-12', text: 'text-h3' },
  64: { box: 'size-16', text: 'text-h2' },
};

/**
 * 头像：人类优先显示自己选的头像（预置头像库或上传的图片），没有时用首字母 + 色板；
 * 协调者与个人、线程智能体统一使用研协日月圆印。
 */
export const Avatar = forwardRef<HTMLSpanElement, AvatarProps>(function Avatar(
  { name, color, kind = 'user', size = 24, src, userId, ring, className, style, ...props },
  ref,
) {
  const s = SIZE[size];
  const isAgent = kind !== 'user';
  const known = useAvatarRef(!isAgent && src === undefined ? userId : null);
  const url = isAgent ? null : avatarSrc(src === undefined ? known : src);
  const [broken, setBroken] = useState<string | null>(null);
  const showImage = Boolean(url) && broken !== url;
  const background =
    isAgent || showImage ? undefined : paletteVar(color ?? paletteFromString(name));

  return (
    <span
      ref={ref}
      role="img"
      aria-label={name}
      title={name}
      data-kind={kind}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-accent-fg select-none',
        s.box,
        s.text,
        isAgent && 'bg-surface text-accent',
        showImage && 'bg-muted',
        ring && 'ring-2 ring-canvas',
        className,
      )}
      style={{ backgroundColor: background, ...style }}
      {...props}
    >
      {showImage ? (
        <img
          src={url!}
          alt=""
          className="size-full object-cover"
          draggable={false}
          decoding="async"
          onError={() => setBroken(url)}
        />
      ) : isAgent ? (
        <BrandSymbol className="size-full" />
      ) : (
        <span aria-hidden className="leading-none">
          {initials(name)}
        </span>
      )}
    </span>
  );
});
