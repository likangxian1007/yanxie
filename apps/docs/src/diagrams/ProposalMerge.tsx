import { Check, X } from 'lucide-react';
import { DiagramFrame } from './frame';
import { useBi } from './hooks';
import type { Bi } from './types';

/**
 * 改动提案的三方合入（modules/versioning/merge.ts）：base → draft 是一组改动块；
 * 合入时把接受的块按位置搬到 current，对不上的块算冲突、不动。
 */
type Look = 'plain' | 'agent' | 'member' | 'applied' | 'conflict' | 'rejected' | 'ghost';
interface Para {
  key: string;
  label: Bi;
  look: Look;
  tag?: Bi;
  /** 两条示意文字线的长度（%） */
  lines: [number, number];
  hunk?: 'h1' | 'h2' | 'h3';
}

const P = (n: number): Bi => ({ zh: `第 ${n} 段`, en: `¶ ${n}` });

const STEPS: { caption: Bi; ms?: number }[] = [
  {
    caption: {
      zh: 'agent 不直接改正文，而是提一份改动提案：以提出时的正文为 base，写一份 draft，两者的差别切成若干改动块。',
      en: 'The agent does not edit the document directly. It files a proposal: the text at that moment is the base, it writes a draft, and the difference is cut into hunks.',
    },
    ms: 3200,
  },
  {
    caption: {
      zh: '成员逐块审阅：这里接受 h1 和 h3，拒绝 h2。没被接受的块不会进入正文。',
      en: 'A member reviews hunk by hunk: here h1 and h3 are accepted and h2 is rejected. Nothing unaccepted reaches the document.',
    },
  },
  {
    caption: {
      zh: '审阅期间正文还在变：有位成员改了第 4 段。合入以「当前正文」（current）为准，而不是覆盖回 base。',
      en: 'Meanwhile the document kept moving: a member rewrote ¶ 4. Merging works against the current text, never by overwriting it with the base.',
    },
    ms: 3200,
  },
  {
    caption: {
      zh: '合入时把接受的块按位置搬到当前正文：h1 对得上，顺利合入；h3 要改的原文已被人改过，对不上，标为冲突，这一块不动。',
      en: 'Accepted hunks are moved onto the current text by position: h1 still matches and is applied; h3’s original text was changed by someone, so it is marked as a conflict and left alone.',
    },
    ms: 3600,
  },
  {
    caption: {
      zh: '「块」的粒度跟着文档类型走：富文本按顶层块（段落、标题、列表、表格），LaTeX 按行，表格按单元格，Notebook 按单元格。',
      en: 'What counts as a block depends on the document: top-level blocks for rich text (paragraphs, headings, lists, tables), lines for LaTeX, cells for spreadsheets and notebooks.',
    },
    ms: 3400,
  },
];

const BASE: Para[] = [
  { key: '1', label: P(1), look: 'plain', lines: [92, 64] },
  { key: '2', label: P(2), look: 'plain', lines: [86, 48] },
  { key: '3', label: P(3), look: 'plain', lines: [90, 72] },
  { key: '4', label: P(4), look: 'plain', lines: [80, 56] },
];

function draft(step: number): Para[] {
  const rev = step >= 1;
  return [
    { key: '1', label: P(1), look: 'plain', lines: [92, 64] },
    {
      key: '2',
      label: P(2),
      look: 'agent',
      hunk: 'h1',
      lines: [94, 70],
      tag: rev ? { zh: '接受', en: 'accept' } : { zh: '改写', en: 'rewrite' },
    },
    { key: '3', label: P(3), look: 'plain', lines: [90, 72] },
    {
      key: 'n',
      label: { zh: '新段', en: 'new ¶' },
      look: rev ? 'rejected' : 'agent',
      hunk: 'h2',
      lines: [78, 40],
      tag: rev ? { zh: '拒绝', en: 'reject' } : { zh: '插入', en: 'insert' },
    },
    {
      key: '4',
      label: P(4),
      look: 'agent',
      hunk: 'h3',
      lines: [84, 60],
      tag: rev ? { zh: '接受', en: 'accept' } : { zh: '改写', en: 'rewrite' },
    },
  ];
}

function current(step: number): Para[] {
  const merged = step >= 3;
  return [
    { key: '1', label: P(1), look: 'plain', lines: [92, 64] },
    merged
      ? {
          key: '2',
          label: P(2),
          look: 'applied',
          hunk: 'h1',
          lines: [94, 70],
          tag: { zh: '已合入', en: 'applied' },
        }
      : { key: '2', label: P(2), look: 'plain', lines: [86, 48] },
    { key: '3', label: P(3), look: 'plain', lines: [90, 72] },
    merged
      ? {
          key: '4',
          label: P(4),
          look: 'conflict',
          hunk: 'h3',
          lines: [70, 82],
          tag: { zh: '冲突 · 未动', en: 'conflict' },
        }
      : {
          key: '4',
          label: P(4),
          look: step >= 2 ? 'member' : 'plain',
          lines: step >= 2 ? [70, 82] : [80, 56],
          tag: step >= 2 ? { zh: '成员改过', en: 'edited' } : undefined,
        },
  ];
}

const LOOK: Record<Look, { box: string; line: string; tag: string }> = {
  plain: { box: 'border-line bg-canvas', line: 'rgb(var(--c-ink) / 0.13)', tag: 'text-muted' },
  agent: {
    box: 'border-accent bg-canvas',
    line: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
    tag: 'text-agent',
  },
  member: {
    box: 'border-line-strong bg-canvas',
    line: 'rgb(var(--c-ink) / 0.3)',
    tag: 'text-fg',
  },
  applied: {
    box: 'border-success bg-canvas',
    line: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
    tag: 'text-success',
  },
  conflict: {
    box: 'border-danger border-dashed bg-canvas',
    line: 'rgb(var(--c-ink) / 0.3)',
    tag: 'text-danger',
  },
  rejected: {
    box: 'border-line border-dashed bg-canvas opacity-50',
    line: 'rgb(var(--c-ink) / 0.1)',
    tag: 'text-faint',
  },
  ghost: { box: 'border-line bg-canvas', line: 'rgb(var(--c-ink) / 0.1)', tag: 'text-faint' },
};

export function ProposalMerge() {
  return (
    <DiagramFrame
      title={{ zh: '改动提案逐块合入', en: 'Merging a proposal hunk by hunk' }}
      steps={STEPS}
    >
      {(s) => <Body step={s.step} narrow={s.narrow} />}
    </DiagramFrame>
  );
}

function Card({ p, narrow, focus }: { p: Para; narrow: boolean; focus: boolean }) {
  const tr = useBi();
  const look = LOOK[p.look];
  const icon =
    p.tag && (p.look === 'applied' || (p.look === 'agent' && p.tag.en === 'accept')) ? (
      <Check className="size-3" strokeWidth={2.5} />
    ) : p.look === 'rejected' ? (
      <X className="size-3" strokeWidth={2.5} />
    ) : null;
  return (
    <div
      className={`rounded-lg border px-2 py-1.5 transition-[border-color,opacity,transform] duration-500 ${look.box}`}
      style={{ transform: focus ? 'translateX(0) scale(1.02)' : 'none' }}
    >
      <div className="flex items-center justify-between gap-1 text-[11px] leading-4">
        <span className="flex min-w-0 items-center gap-1 text-muted">
          {p.hunk && <span className="font-mono text-agent">{p.hunk}</span>}
          {(!narrow || !p.hunk) && <span className="truncate">{tr(p.label)}</span>}
        </span>
        {p.tag && (
          <span className={`flex shrink-0 items-center gap-0.5 font-medium ${look.tag}`}>
            {icon}
            {tr(p.tag)}
          </span>
        )}
      </div>
      <div className="mt-1.5 space-y-1" aria-hidden>
        {p.lines.map((w, i) => (
          <div
            key={i}
            className="h-[5px] rounded-full transition-[background-color] duration-500"
            style={{ width: `${w}%`, background: look.line }}
          />
        ))}
      </div>
    </div>
  );
}

function Column({
  title,
  sub,
  paras,
  narrow,
  dim,
  active,
}: {
  title: string;
  sub: string;
  paras: Para[];
  narrow: boolean;
  dim?: boolean;
  active?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-xl border p-2 transition-[opacity,border-color] duration-500 ${
        active ? 'border-accent' : 'border-line'
      }`}
      style={{ opacity: dim ? 0.35 : 1 }}
    >
      <div className="mb-2 px-0.5">
        <div className="truncate text-[12px] font-medium">{title}</div>
        <div className="truncate font-mono text-[11px] text-faint">{sub}</div>
      </div>
      <div className="space-y-1.5">
        {paras.map((p) => (
          <Card key={p.key} p={p} narrow={narrow} focus={false} />
        ))}
      </div>
    </div>
  );
}

const GRAIN: { kind: Bi; unit: Bi }[] = [
  { kind: { zh: '富文本', en: 'Rich text' }, unit: { zh: '顶层块', en: 'top-level block' } },
  { kind: { zh: 'LaTeX', en: 'LaTeX' }, unit: { zh: '行', en: 'line' } },
  { kind: { zh: '表格', en: 'Sheet' }, unit: { zh: '单元格', en: 'cell' } },
  { kind: { zh: 'Notebook', en: 'Notebook' }, unit: { zh: '单元格', en: 'cell' } },
];

function Body({ step, narrow }: { step: number; narrow: boolean }) {
  const tr = useBi();
  const merged = step >= 3;
  return (
    <div className={narrow ? 'px-3 pb-4 pt-3' : 'px-5 pb-5 pt-4'}>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Column
          title={tr({ zh: '提出时的正文', en: 'Base' })}
          sub="base"
          paras={BASE}
          narrow={narrow}
          dim={step >= 3}
        />
        <Column
          title={tr({ zh: 'agent 草稿', en: 'Agent draft' })}
          sub="draft"
          paras={draft(step)}
          narrow={narrow}
          active={step <= 1}
          dim={step === 2}
        />
        <Column
          title={
            merged ? tr({ zh: '合入后', en: 'After merge' }) : tr({ zh: '当前正文', en: 'Current' })
          }
          sub={merged ? 'current + h1' : 'current'}
          paras={current(step)}
          narrow={narrow}
          dim={step < 2}
          active={step === 2 || step === 3}
        />
      </div>

      <div
        className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border px-3 py-2 transition-[opacity,border-color] duration-500"
        style={{
          opacity: step === 4 ? 1 : 0.5,
          borderColor: step === 4 ? 'var(--color-accent)' : 'var(--color-line)',
        }}
      >
        <span className="mr-1 text-[12px] font-medium">
          {tr({ zh: '块的粒度', en: 'Block size' })}
        </span>
        {GRAIN.map((g) => (
          <span
            key={g.kind.en}
            className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[11.5px]"
          >
            {tr(g.kind)}
            <span className="text-faint"> → </span>
            <span className="text-agent">{tr(g.unit)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
