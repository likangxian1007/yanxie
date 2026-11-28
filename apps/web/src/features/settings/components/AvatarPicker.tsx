import { useId, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ImagePlus, Shuffle } from 'lucide-react';
import {
  AVATAR_PRESET_GROUPS,
  presetAvatarRef,
  presetIdOf,
  type AvatarPresetGroupId,
} from '@srh/shared';
import { Avatar, Button, Spinner, Tabs } from '@/components/ui';
import { avatarSrc } from '@/lib/avatar';
import { cn } from '@/lib/cn';
import { useMotionPreset } from '@/lib/motion';
import { tr } from '@/lib/i18n';

const GROUP_LABEL: Record<AvatarPresetGroupId, string> = {
  people: tr('人物'),
  creatures: tr('萌物'),
  robots: tr('机器人'),
  pixel: tr('像素方块'),
  nature: tr('星球风景'),
  abstract: tr('几何'),
};

export interface AvatarPickerProps {
  /** 当前选中的头像取值（`preset:` / `upload:` / null = 首字母） */
  value: string | null;
  onChange: (value: string | null) => void;
  /** 已上传过的图片（`upload:…`），作为一个可选项保留在最前面 */
  uploaded: string | null;
  name: string;
  color: number;
  uploading: boolean;
  onUpload: (file: File) => void;
  disabled?: boolean;
}

/** 选头像：首字母 / 已上传的图片 / 上传新图片 + 按风格分组的预置头像库 */
export function AvatarPicker({
  value,
  onChange,
  uploaded,
  name,
  color,
  uploading,
  onUpload,
  disabled,
}: AvatarPickerProps) {
  const ids = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const selectedPreset = presetIdOf(value);
  const initialGroup =
    AVATAR_PRESET_GROUPS.find(
      (g) => selectedPreset && (g.items as readonly string[]).includes(selectedPreset),
    )?.id ?? 'people';
  const [group, setGroup] = useState<AvatarPresetGroupId>(initialGroup);
  const items = AVATAR_PRESET_GROUPS.find((g) => g.id === group)?.items ?? [];

  const shuffle = () => {
    const pool = AVATAR_PRESET_GROUPS.flatMap((g) => g.items.map((id) => [g.id, id] as const));
    const options = pool.filter(([, id]) => id !== selectedPreset);
    const [g, id] = options[Math.floor(Math.random() * options.length)]!;
    setGroup(g);
    onChange(presetAvatarRef(id));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${ids}-label`} className="text-small font-medium text-fg">
          {tr('头像')}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<Shuffle strokeWidth={1.75} aria-hidden />}
            disabled={disabled}
            onClick={shuffle}
          >
            {tr('随机一个')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<ImagePlus strokeWidth={1.75} aria-hidden />}
            loading={uploading}
            disabled={disabled}
            onClick={() => fileRef.current?.click()}
          >
            {tr('上传图片')}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onUpload(file);
            }}
          />
        </div>
      </div>

      <div
        role="radiogroup"
        aria-labelledby={`${ids}-label`}
        className="flex flex-col gap-3 rounded-lg bg-subtle/60 p-3 ring-1 ring-line"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Choice
            label={tr('首字母')}
            selected={value === null}
            disabled={disabled}
            onSelect={() => onChange(null)}
            caption={tr('首字母')}
          >
            <Avatar name={name} color={color} src={null} size={48} className="size-full" />
          </Choice>
          {uploaded && (
            <Choice
              label={tr('我上传的图片')}
              selected={value === uploaded}
              disabled={disabled}
              onSelect={() => onChange(uploaded)}
              caption={tr('我的图片')}
            >
              <img src={avatarSrc(uploaded) ?? ''} alt="" className="size-full object-cover" />
            </Choice>
          )}
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => fileRef.current?.click()}
            aria-label={tr('上传图片')}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg p-1 text-caption text-fg-muted outline-offset-2',
              'hover:text-fg disabled:cursor-not-allowed disabled:opacity-60',
            )}
          >
            <span className="grid size-12 place-items-center rounded-full border border-dashed border-line-strong bg-surface transition-colors duration-(--dur-fast) hover:border-accent hover:text-accent">
              {uploading ? (
                <Spinner size={16} />
              ) : (
                <ImagePlus size={18} strokeWidth={1.75} aria-hidden />
              )}
            </span>
            <span>{tr('上传')}</span>
          </button>
        </div>

        <Tabs
          size="sm"
          value={group}
          onValueChange={setGroup}
          aria-label={tr('头像风格')}
          items={AVATAR_PRESET_GROUPS.map((g) => ({
            value: g.id,
            label: GROUP_LABEL[g.id],
            count: g.items.length,
          }))}
        />

        <div className="grid max-h-[22rem] grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-1.5 overflow-y-auto overscroll-contain pr-0.5 max-md:max-h-[19rem]">
          {items.map((id, i) => (
            <Choice
              key={`${group}-${id}`}
              label={tr('{group}头像 {n}', { group: GROUP_LABEL[group], n: i + 1 })}
              selected={selectedPreset === id}
              disabled={disabled}
              onSelect={() => onChange(presetAvatarRef(id))}
            >
              <img
                src={avatarSrc(presetAvatarRef(id)) ?? ''}
                alt=""
                loading="lazy"
                decoding="async"
                draggable={false}
                className="size-full object-cover"
              />
            </Choice>
          ))}
        </div>
      </div>
      <p className="text-caption text-fg-subtle">
        {tr('上传的图片会自动裁成正方形。预置头像来自 DiceBear 的开源素材（CC0 等可商用许可）。')}
      </p>
    </div>
  );
}

function Choice({
  label,
  selected,
  disabled,
  onSelect,
  caption,
  children,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean | undefined;
  onSelect: () => void;
  caption?: string;
  children: React.ReactNode;
}) {
  const { spring } = useMotionPreset();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={caption ? undefined : label}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'group/choice flex flex-col items-center gap-1 rounded-lg p-1 text-caption outline-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-60',
        selected ? 'text-fg' : 'text-fg-muted hover:text-fg',
      )}
    >
      <span className="relative">
        <span
          className={cn(
            'block size-12 overflow-hidden rounded-full bg-muted ring-offset-2 ring-offset-surface',
            'transition-[box-shadow,transform] duration-(--dur-fast) ease-(--ease-standard)',
            'group-hover/choice:scale-[1.06] group-active/choice:scale-95',
            selected
              ? 'ring-2 ring-accent'
              : 'ring-1 ring-line group-hover/choice:ring-line-strong',
          )}
        >
          {children}
        </span>
        {selected && (
          <motion.span
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={spring.bouncy}
            aria-hidden
            className="absolute -right-0.5 -bottom-0.5 grid size-4.5 place-items-center rounded-full bg-accent text-accent-fg ring-2 ring-surface"
          >
            <Check size={11} strokeWidth={3} />
          </motion.span>
        )}
      </span>
      {caption && <span className="leading-none">{caption}</span>}
    </button>
  );
}
