import { useMemo, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type * as Y from 'yjs';
import { ArrowDown, ArrowUp, Play, Trash2, X } from 'lucide-react';
import {
  ANIM_EFFECTS,
  MAX_ANIMS_PER_SLIDE,
  MOTION_DIRS,
  dirLabel,
  effectLabel,
  kindLabel,
  triggerLabel,
  type AnimEffect,
  type AnimKind,
  type AnimTrigger,
  type MotionDir,
  type SlideAnim,
  slideTopBlocks,
} from '@srh/shared';
import { Button, IconButton, Select, Switch, Tabs, toast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';
import { useIsMobile } from '@/lib/use-media-query';
import { shortId } from '../../shared/dom';
import { readSlide, setSlideAnims, setSlideTransition, type SlideRef } from '../model';
import { pmPlainText } from '../model/richtext';
import type { DeckInfo, SlideElement, SlideModel } from '../model/types';
import {
  animRows,
  canByPara,
  createAnims,
  elementInfo,
  fmtSeconds,
  isDirectional,
  moveAnim,
  paraCounter,
  patchAnim,
  ANIM_LOOKS,
  presetAnims,
  presetTransition,
  removeAnim,
  secondsOptions,
  type AnimLook,
  type AnimPreset,
  type AnimRow,
} from './animations';

const S = 1.75;
const KINDS: AnimKind[] = ['in', 'emph', 'out'];
const TRIGGERS: AnimTrigger[] = ['click', 'with', 'after'];
const DURS = [0.3, 0.5, 0.6, 0.8, 1, 1.5, 2];
const DELAYS = [0, 0.12, 0.25, 0.5, 1, 1.5, 2, 3, 5];

/** 类别小圆点：进入绿、强调黄、退出红（旁边有文字，颜色不是唯一信息） */
const KIND_DOT: Record<AnimKind, string> = {
  in: 'bg-success',
  emph: 'bg-warning',
  out: 'bg-danger',
};

export interface AnimationPanelProps {
  doc: Y.Doc;
  origin: unknown;
  deck: DeckInfo;
  slide: SlideModel;
  /** 全部页（一键动画「全部页面」用） */
  slides: SlideRef[];
  selected: string[];
  onSelect: (ids: string[]) => void;
  onPreview: () => void;
  onUndo: () => void;
  onClose: () => void;
}

/**
 * 动画面板：当前页的动画顺序（编号 = 放映时第几次单击）、给选中元素添加动画、
 * 选中那条动画的触发 / 方向 / 时长 / 延迟 / 按段落，以及一键动画预设。
 * 桌面是舞台右侧 280px 的一栏，手机是舞台下方的面板（不遮挡画布，仍能点选元素）。
 */
export function AnimationPanel({
  doc,
  origin,
  deck,
  slide,
  slides,
  selected,
  onSelect,
  onPreview,
  onUndo,
  onClose,
}: AnimationPanelProps) {
  const mobile = useIsMobile();
  const { variants } = useMotionPreset();
  const [kind, setKind] = useState<AnimKind>('in');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [scope, setScope] = useState<'slide' | 'all'>('slide');

  const anims = slide.anims;
  const byId = useMemo(() => new Map(slide.elements.map((e) => [e.id, e])), [slide.elements]);
  const pc = useMemo(() => paraCounter(slide.elements.map(elementInfo)), [slide.elements]);
  const rows = useMemo(() => animRows(anims, pc), [anims, pc]);
  const targets = selected.filter((id) => byId.has(id));
  // 当前编辑的那条：点过的那条（它的元素仍在选中范围内），否则选中元素的第一条动画
  const active =
    anims.find((a) => a.id === activeId && (targets.length === 0 || targets.includes(a.el))) ??
    anims.find((a) => targets.includes(a.el)) ??
    null;
  const activeEl = active ? byId.get(active.el) : undefined;

  const write = (next: SlideAnim[]) => setSlideAnims(doc, slide.map, next, origin);

  const add = (effect: AnimEffect) => {
    if (!targets.length) return;
    if (anims.length + targets.length > MAX_ANIMS_PER_SLIDE) {
      toast.error(
        tr('动画太多了'),
        tr('一页最多 {max} 个动画，先删掉一些再添加。', { max: MAX_ANIMS_PER_SLIDE }),
      );
      return;
    }
    const created = createAnims(targets, kind, effect, () => shortId('a'));
    write([...anims, ...created]);
    setActiveId(created[0]?.id ?? null);
  };

  const patch = (id: string, p: Partial<Omit<SlideAnim, 'id' | 'el'>>) =>
    write(patchAnim(anims, id, p));

  const applyPreset = (preset: AnimPreset) => {
    const mk = () => shortId('a');
    setActiveId(null);
    const t = presetTransition(preset);
    if (scope === 'slide') {
      doc.transact(() => {
        write(presetAnims(preset, slide.elements.map(elementInfo), mk));
        if (t) setSlideTransition(doc, [slide.map], t, origin);
      }, origin);
      return;
    }
    const all = slides.map((r) => readSlide(r, deck));
    doc.transact(() => {
      for (const s of all)
        setSlideAnims(doc, s.map, presetAnims(preset, s.elements.map(elementInfo), mk), origin);
      if (t)
        setSlideTransition(
          doc,
          all.map((s) => s.map),
          t,
          origin,
        );
    }, origin);
    toast({
      title:
        preset === 'clear'
          ? tr('已清除 {count} 页的动画', { count: all.length })
          : tr('已为 {count} 页设置动画', { count: all.length }),
      tone: 'success',
      action: { label: tr('撤销'), onClick: onUndo },
    });
  };

  const selectRow = (a: SlideAnim) => {
    setActiveId(a.id);
    onSelect([a.el]);
  };

  const effectOptions = KINDS.flatMap((k) =>
    (ANIM_EFFECTS[k] as readonly AnimEffect[]).map((e) => ({
      value: `${k}:${e}`,
      label: tr('{kind}：{effect}', { kind: kindLabel(k), effect: effectLabel(k, e) }),
    })),
  );

  return (
    <motion.aside
      aria-label={tr('动画')}
      variants={mobile ? variants.drawerUp : variants.slideInRight}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="flex max-h-[55vh] min-h-0 shrink-0 flex-col border-t border-line bg-surface md:max-h-none md:w-70 md:border-t-0 md:border-l"
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-3">
        <h2 className="flex-1 truncate text-h3 text-fg">{tr('动画')}</h2>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<Play strokeWidth={S} aria-hidden />}
          onClick={onPreview}
        >
          {tr('预览')}
        </Button>
        <IconButton size="sm" label={tr('关闭动画面板')} onClick={onClose}>
          <X strokeWidth={S} aria-hidden />
        </IconButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* 添加 */}
        <Section title={tr('添加动画')}>
          <Tabs
            variant="segmented"
            size="sm"
            layoutId="sl-anim-kind"
            aria-label={tr('动画类别')}
            value={kind}
            onValueChange={setKind}
            items={KINDS.map((k) => ({ value: k, label: kindLabel(k) }))}
            className="mb-2 w-full [&>button]:flex-1 [&>button]:justify-center"
          />
          <div
            role="group"
            aria-label={tr('效果')}
            className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-3"
          >
            {(ANIM_EFFECTS[kind] as readonly AnimEffect[]).map((e) => (
              <button
                key={e}
                type="button"
                title={effectLabel(kind, e)}
                disabled={!targets.length}
                onClick={() => add(e)}
                className={cn(
                  'press h-8 min-w-0 cursor-pointer truncate rounded-sm px-1.5 text-small text-fg',
                  'bg-subtle transition-colors duration-(--dur-fast) hover:bg-muted',
                  'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-subtle',
                  'pointer-coarse:h-11',
                )}
              >
                {effectLabel(kind, e)}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-caption text-fg-subtle">
            {targets.length === 0
              ? tr('先在画布上选中元素，再点一种效果')
              : targets.length === 1
                ? tr('添加到：{name}', { name: elementName(byId.get(targets[0]!)) })
                : tr('添加到选中的 {count} 个元素（同时播放）', { count: targets.length })}
          </p>
        </Section>

        {/* 顺序 */}
        <Section title={tr('播放顺序')}>
          {rows.length === 0 ? (
            <p className="text-small text-fg-subtle">
              {tr('这一页还没有动画。选中元素后在上方添加，或用下面的一键动画。')}
            </p>
          ) : (
            <ol className="-mx-1 flex flex-col">
              {rows.map((row, i) => (
                <AnimRowView
                  key={row.anim.id}
                  row={row}
                  el={byId.get(row.anim.el)}
                  active={active?.id === row.anim.id}
                  first={i === 0}
                  last={i === rows.length - 1}
                  onSelect={() => selectRow(row.anim)}
                  onMove={(d) => write(moveAnim(anims, i, i + d))}
                  onDelete={() => {
                    write(removeAnim(anims, row.anim.id));
                    if (activeId === row.anim.id) setActiveId(null);
                  }}
                />
              ))}
            </ol>
          )}
        </Section>

        {/* 选中那条的设置 */}
        {active && (
          <Section title={tr('动画设置')}>
            <div className="flex flex-col gap-2">
              <Field label={tr('效果')}>
                <Select
                  size="sm"
                  aria-label={tr('效果')}
                  value={`${active.kind}:${active.effect}`}
                  options={effectOptions}
                  onChange={(e) => {
                    const [k, eff] = e.target.value.split(':') as [AnimKind, AnimEffect];
                    patch(active.id, { kind: k, effect: eff });
                  }}
                />
              </Field>
              <Field label={tr('开始方式')}>
                <Select
                  size="sm"
                  aria-label={tr('开始方式')}
                  value={active.trigger}
                  options={TRIGGERS.map((t) => ({ value: t, label: triggerLabel(t) }))}
                  onChange={(e) => patch(active.id, { trigger: e.target.value as AnimTrigger })}
                />
              </Field>
              {isDirectional(active.effect) && (
                <Field label={tr('移动方向')}>
                  <Select
                    size="sm"
                    aria-label={tr('移动方向')}
                    value={active.dir ?? 'up'}
                    options={MOTION_DIRS.map((d) => ({ value: d, label: dirLabel(d) }))}
                    onChange={(e) => patch(active.id, { dir: e.target.value as MotionDir })}
                  />
                </Field>
              )}
              <Field label={tr('持续时间')}>
                <SecondsSelect
                  label={tr('持续时间')}
                  list={DURS}
                  value={active.dur}
                  onChange={(v) => patch(active.id, { dur: v })}
                />
              </Field>
              <Field label={tr('延迟开始')}>
                <SecondsSelect
                  label={tr('延迟开始')}
                  list={DELAYS}
                  value={active.delay}
                  onChange={(v) => patch(active.id, { delay: v })}
                />
              </Field>
              {activeEl &&
                canByPara(activeEl.type) &&
                (active.by === 'para' ||
                  ((activeEl.type === 'text' || activeEl.type === 'shape') &&
                    slideTopBlocks(activeEl.doc) > 1)) && (
                  <div className="flex min-h-8 items-center justify-between gap-3 text-small text-fg-muted">
                    <span>{tr('按段落播放')}</span>
                    <Switch
                      label={tr('按段落播放')}
                      checked={active.by === 'para'}
                      onCheckedChange={(on) =>
                        patch(active.id, on ? { by: 'para' } : { by: 'all' })
                      }
                    />
                  </div>
                )}
            </div>
          </Section>
        )}

        {/* 一键动画 */}
        <Section title={tr('一键动画')} last>
          <Tabs
            variant="segmented"
            size="sm"
            layoutId="sl-anim-scope"
            aria-label={tr('应用范围')}
            value={scope}
            onValueChange={setScope}
            items={[
              { value: 'slide', label: tr('当前页') },
              { value: 'all', label: tr('全部页面') },
            ]}
            className="mb-1.5 w-full [&>button]:flex-1 [&>button]:justify-center"
          />
          <div className="-mx-1 flex flex-col">
            {ANIM_LOOKS.map((look) => (
              <PresetRow
                key={look}
                title={LOOK_TEXT[look].title()}
                description={LOOK_TEXT[look].description()}
                onClick={() => applyPreset(look)}
              />
            ))}
            <PresetRow
              title={tr('清除动画')}
              description={
                scope === 'slide' ? tr('去掉这一页的全部动画') : tr('去掉所有页面的动画')
              }
              disabled={scope === 'slide' && anims.length === 0}
              danger
              onClick={() => applyPreset('clear')}
            />
          </div>
        </Section>
      </div>
    </motion.aside>
  );
}

/** 动效风格的名字和一句话说明（切换 + 进入方式成套设置） */
const LOOK_TEXT: Record<AnimLook, { title: () => string; description: () => string }> = {
  launch: {
    title: () => tr('发布会'),
    description: () => tr('景深切换，标题模糊聚焦，正文单击逐段上浮'),
  },
  academic: {
    title: () => tr('学术'),
    description: () => tr('同向推入，正文单击逐段淡入，不用模糊'),
  },
  data: {
    title: () => tr('数据揭示'),
    description: () => tr('软边擦除，图表和正文单击从左向右揭示'),
  },
  minimal: {
    title: () => tr('极简'),
    description: () => tr('轻淡入，进入页面后全部元素依次出现'),
  },
};

function Section({
  title,
  last,
  children,
}: {
  title: string;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={cn('px-3 py-3', !last && 'border-b border-line')}>
      <h3 className="mb-2 text-caption text-fg-subtle">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-small text-fg-muted">
      <span className="shrink-0">{label}</span>
      <div className="w-40 min-w-0">{children}</div>
    </div>
  );
}

function SecondsSelect({
  label,
  list,
  value,
  onChange,
}: {
  label: string;
  list: readonly number[];
  value: number;
  onChange: (v: number) => void;
}) {
  const opts = secondsOptions(list, value);
  return (
    <Select
      size="sm"
      aria-label={label}
      value={fmtSeconds(value)}
      options={opts.map((v) => ({
        value: fmtSeconds(v),
        label: tr('{value} 秒', { value: fmtSeconds(v) }),
      }))}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

function PresetRow({
  title,
  description,
  disabled,
  danger,
  onClick,
}: {
  title: string;
  description: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'press flex w-full cursor-pointer flex-col items-start rounded-md px-2 py-1.5 text-left',
        'transition-colors duration-(--dur-fast) hover:bg-subtle',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent',
      )}
    >
      <span className={cn('text-small font-medium', danger ? 'text-danger' : 'text-fg')}>
        {title}
      </span>
      <span className="text-caption text-fg-subtle">{description}</span>
    </button>
  );
}

function AnimRowView({
  row,
  el,
  active,
  first,
  last,
  onSelect,
  onMove,
  onDelete,
}: {
  row: AnimRow;
  el: SlideElement | undefined;
  active: boolean;
  first: boolean;
  last: boolean;
  onSelect: () => void;
  onMove: (delta: number) => void;
  onDelete: () => void;
}) {
  const a = row.anim;
  const num = row.step === row.lastStep ? String(row.step) : `${row.step}–${row.lastStep}`;
  // 一行放得下的简写：效果 · 开始方式 · 延迟 · 按段落（不截断开始方式和延迟）
  const when = a.trigger === 'click' ? tr('单击') : a.trigger === 'with' ? tr('同时') : tr('之后');
  const detail = [
    effectLabel(a.kind, a.effect),
    when,
    a.delay > 0 ? `+${Math.round(a.delay * 100) / 100}s` : null,
    a.by === 'para' ? tr('按段落') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li
      className={cn(
        'flex items-center gap-1.5 rounded-md py-1 pr-0.5 pl-1',
        active ? 'bg-accent-soft' : 'hover:bg-subtle',
      )}
    >
      <span className="flex w-7 shrink-0 justify-center self-stretch">
        {row.lead ? (
          <span
            className="mt-1 h-5 min-w-5 rounded-full bg-accent-solid px-1 text-center text-caption leading-5 text-accent-fg tabular-nums"
            title={
              row.step === 0
                ? tr('进入页面时自动播放')
                : tr('第 {value} 次单击', { value: row.step })
            }
          >
            {num}
          </span>
        ) : (
          // 与上一条同一步：缩进的连接线
          <span
            aria-hidden
            className="ml-3 h-3 w-2.5 rounded-bl-xs border-b border-l border-line-strong"
          />
        )}
      </span>
      <button
        type="button"
        aria-pressed={active}
        onClick={onSelect}
        className="min-w-0 flex-1 cursor-pointer py-0.5 text-left"
      >
        <span className="block truncate text-small text-fg">{elementName(el)}</span>
        <span className="flex items-baseline gap-1 text-caption text-fg-subtle">
          <span
            aria-hidden
            className={cn('size-1.5 shrink-0 self-center rounded-full', KIND_DOT[a.kind])}
          />
          <span className="shrink-0">{kindLabel(a.kind)}</span>
          <span className="min-w-0 break-words" title={triggerLabel(a.trigger)}>
            · {detail}
          </span>
        </span>
      </button>
      <IconButton size="sm" label={tr('上移')} disabled={first} onClick={() => onMove(-1)}>
        <ArrowUp strokeWidth={S} aria-hidden />
      </IconButton>
      <IconButton size="sm" label={tr('下移')} disabled={last} onClick={() => onMove(1)}>
        <ArrowDown strokeWidth={S} aria-hidden />
      </IconButton>
      <IconButton size="sm" label={tr('删除动画')} onClick={onDelete}>
        <Trash2 strokeWidth={S} aria-hidden />
      </IconButton>
    </li>
  );
}

const TYPE_NAME: Record<SlideElement['type'], () => string> = {
  text: () => tr('文本框'),
  shape: () => tr('形状'),
  image: () => tr('图片'),
  line: () => tr('线条'),
  table: () => tr('表格'),
};

/** 列表里的元素名：名字（默认占位名按界面语言）· 文字开头 */
export function elementName(el: SlideElement | undefined): string {
  if (!el) return tr('已删除的元素');
  const raw = el.name.trim();
  const name =
    raw === '标题'
      ? tr('标题')
      : raw === '副标题'
        ? tr('副标题')
        : raw === '正文'
          ? tr('正文')
          : raw;
  const text =
    el.type === 'text' || el.type === 'shape'
      ? pmPlainText(el.doc).replace(/\s+/gu, ' ').trim().slice(0, 40)
      : '';
  const base = name || TYPE_NAME[el.type]();
  return text && text !== base ? `${base} · ${text}` : base;
}
