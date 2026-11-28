import { useId } from 'react';
import { motion } from 'motion/react';
import type { MessageDelivery } from '@srh/shared';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';

const MODES: { value: MessageDelivery; label: string; hint: string }[] = [
  {
    value: 'steer',
    label: tr('插话'),
    hint: tr('插话：agent 下一步就会看到这条消息，并进它正在做的这一轮'),
  },
  {
    value: 'queue',
    label: tr('排队'),
    hint: tr('排队：等这一轮做完再处理；排队期间可以改成插话或撤回'),
  },
];

/**
 * agent 正在工作时的送达方式（对标 DSH 的 steer / queue）：
 * 默认插话；选排队后，发出的消息等这一轮结束再处理。/btw 不受影响，随时可问。
 *
 * 放在输入框卡片里、文字上方的一行（Composer 的 cardHeader）：和输入框是同一张卡片，
 * 不再在卡片外单独浮一条。按卡片宽度（容器查询 composer）排版：默认一行，
 * 先收起右侧说明、再截断左侧文字；只有极窄（< 256px）时才换行。
 * 分段控件是小号的（24px 高），手机上用透明的 ::before 把点按区域撑到 44px，不撑高卡片。
 */
export function BusyModeBar({
  value,
  onChange,
  name,
}: {
  value: MessageDelivery;
  onChange: (value: MessageDelivery) => void;
  name: string;
}) {
  const { variants, spring } = useMotionPreset();
  const indicatorId = useId();
  const current = MODES.find((m) => m.value === value) ?? MODES[0]!;
  const lead = tr('{name}正在工作，新消息：', { name });
  const hint = current.value === 'steer' ? tr('下一步就会看到') : tr('等这一轮做完再处理');
  return (
    <motion.div
      variants={variants.fadeUp}
      initial="hidden"
      animate="visible"
      exit="exit"
      data-slot="busy-mode"
      className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2 text-caption font-normal text-fg-muted @3xs/composer:flex-nowrap"
    >
      {/* kk-allow: 次要的状态说明，窄卡片里才截断，title 能看全；控件本身从不截断 */}
      <span className="min-w-0 truncate" title={lead}>
        {lead}
      </span>
      <div
        role="radiogroup"
        aria-label={tr('agent 工作时新消息的送达方式')}
        className="inline-flex shrink-0 rounded-sm bg-subtle p-0.5"
      >
        {MODES.map((m) => {
          const selected = value === m.value;
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={selected}
              title={m.hint}
              onClick={() => onChange(m.value)}
              className={cn(
                'press relative min-h-6 cursor-pointer rounded-xs px-2.5 text-caption',
                // 手机：视觉仍是 24px，点按区域上下各撑 10px（≥ 44px），不把卡片撑高
                "max-md:before:absolute max-md:before:inset-x-0 max-md:before:-inset-y-2.5 max-md:before:content-['']",
                'transition-colors duration-(--dur-fast) ease-(--ease-standard)',
                selected ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {/* 选中块滑到新位置（STYLE §7.4 分段切换），不是原地换底色 */}
              {selected && (
                <motion.span
                  layoutId={indicatorId}
                  transition={spring.snappy}
                  aria-hidden
                  className="absolute inset-0 rounded-xs bg-surface shadow-xs"
                />
              )}
              <span className="relative">{m.label}</span>
            </button>
          );
        })}
      </div>
      {/* kk-allow: 选项说明的重复（选项 title 里有全文），只在宽卡片里出现 */}
      <span className="ml-auto hidden min-w-0 shrink-[3] truncate text-fg-subtle @min-[23rem]/composer:inline">
        {hint}
      </span>
    </motion.div>
  );
}
