import { Bot, Database, Radio, User } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { DiagramFrame } from './frame';
import { useBi } from './hooks';
import type { Bi } from './types';

/**
 * 多人协同编辑（realtime/collab.ts：Hocuspocus + Yjs，debounce 2000、maxDebounce 10_000，
 * 落库时更新 content_text 并发 document.updated）。
 */
type Who = 'a' | 'b' | 'g';
interface Seg {
  t: Bi;
  by?: Who;
}

const PEOPLE: Record<Who, { name: Bi; color: string; icon: typeof User }> = {
  a: { name: { zh: '林', en: 'Lin' }, color: 'var(--color-accent)', icon: User },
  b: { name: { zh: '周', en: 'Zhou' }, color: 'var(--color-success)', icon: User },
  g: { name: { zh: '研协', en: 'Agent' }, color: 'var(--color-warning)', icon: Bot },
};
const ORDER: Who[] = ['a', 'b', 'g'];

const TEXT: Seg[] = [
  { t: { zh: '我们提出一种', en: 'We propose a ' } },
  { t: { zh: '轻量的', en: 'lightweight ' }, by: 'a' },
  { t: { zh: '方法，在小样本条件下', en: 'method that ' } },
  { t: { zh: '显著', en: 'significantly ' }, by: 'g' },
  { t: { zh: '提升识别准确率。', en: 'improves accuracy with few samples.' } },
  { t: { zh: '在三个公开数据集上验证。', en: ' Validated on three public datasets.' }, by: 'b' },
];

const STEPS: { caption: Bi; ms?: number }[] = [
  {
    caption: {
      zh: '两位成员和一个 agent 打开同一段落。每个人本地都有一份完整的 Yjs 副本，彼此的光标用不同颜色显示。',
      en: 'Two members and an agent open the same paragraph. Each holds a full local Yjs replica, and everyone’s cursor shows in its own colour.',
    },
  },
  {
    caption: {
      zh: '三方同时输入：每个人先改自己的本地副本，立刻看到效果，不用等服务器，也不用加锁。',
      en: 'All three type at once. Each edit lands in the local replica first and shows instantly: no waiting for the server, no locks.',
    },
  },
  {
    caption: {
      zh: '每次输入变成一个很小的 Yjs 增量，经 /collab 发给服务器，再由服务器转发给其他人。',
      en: 'Every keystroke becomes a tiny Yjs update, sent over /collab to the server and relayed to everyone else.',
    },
    ms: 3200,
  },
  {
    caption: {
      zh: 'Yjs 按每个字符的唯一编号合并，不管增量到达的先后，三份副本都收敛成同一段文字，谁的改动都没丢。',
      en: 'Yjs merges by each character’s unique ID, so whatever order updates arrive in, all three replicas converge on the same text and nobody’s edit is lost.',
    },
    ms: 3400,
  },
  {
    caption: {
      zh: '服务端防抖 2 秒（一直有人在改时最长 10 秒）把文档写进 PostgreSQL，同时更新纯文本 content_text，并发出 document.updated。',
      en: 'The server debounces 2 s (10 s at most while edits keep coming), writes the document to PostgreSQL, refreshes the plain-text content_text and emits document.updated.',
    },
    ms: 3400,
  },
];

export function Crdt() {
  return (
    <DiagramFrame
      title={{ zh: '多人同时编辑同一段', en: 'Editing one paragraph together' }}
      steps={STEPS}
    >
      {(s) => <Body step={s.step} narrow={s.narrow} reduced={s.reduced} />}
    </DiagramFrame>
  );
}

/** 某位参与者在某一步本地能看到哪些插入 */
function visible(viewer: Who, step: number): Set<Who> {
  if (step >= 3) return new Set(ORDER);
  if (step >= 1) return new Set([viewer]);
  return new Set();
}

function Caret({ who, mine }: { who: Who; mine: boolean }) {
  const tr = useBi();
  const p = PEOPLE[who];
  return (
    <span className="relative inline-block h-[1.15em] w-0 align-[-0.2em]" aria-hidden>
      <span
        className="absolute -left-px top-0 h-full w-[2px] rounded-full"
        style={{ background: p.color }}
      />
      <span
        className="absolute -top-[15px] -left-px whitespace-nowrap rounded-[4px] rounded-bl-none px-1 text-[11px] font-medium leading-[14px] text-canvas"
        style={{ background: p.color, opacity: mine ? 1 : 0.85 }}
      >
        {tr(p.name)}
      </span>
    </span>
  );
}

function Replica({ viewer, step, reduced }: { viewer: Who; step: number; reduced: boolean }) {
  const tr = useBi();
  const shown = visible(viewer, step);
  const p = PEOPLE[viewer];
  const Icon = p.icon;
  const out: ReactNode[] = [];
  TEXT.forEach((seg, i) => {
    const ins = seg.by;
    if (ins && !shown.has(ins)) {
      // 未看到的插入：在原位置放那个人的光标
      out.push(<Caret key={`c${i}`} who={ins} mine={ins === viewer} />);
      return;
    }
    out.push(
      <Fragment key={i}>
        <span
          className={ins ? 'rounded-[3px]' : undefined}
          style={
            ins
              ? {
                  background: `color-mix(in srgb, ${PEOPLE[ins].color} 18%, transparent)`,
                  boxShadow: `inset 0 -1.5px 0 ${PEOPLE[ins].color}`,
                  animation: reduced ? undefined : 'none',
                }
              : undefined
          }
        >
          {tr(seg.t)}
        </span>
        {ins && <Caret who={ins} mine={ins === viewer} />}
      </Fragment>,
    );
  });
  const synced = step >= 3;
  const status =
    step === 0
      ? { zh: '已同步', en: 'In sync' }
      : step === 1
        ? { zh: '本地已改 · 待发送', en: 'Edited locally' }
        : step === 2
          ? { zh: '↑ 发出 1 个 · ↓ 收到 2 个', en: '↑ 1 sent · ↓ 2 received' }
          : { zh: '已收敛', en: 'Converged' };
  return (
    <div
      className="rounded-xl border bg-canvas p-3 transition-colors duration-500"
      style={{ borderColor: step >= 1 && step <= 2 ? p.color : 'var(--color-line)' }}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
        <span className="flex items-center gap-1.5 font-medium">
          <span
            className="grid size-5 place-items-center rounded-full"
            style={{
              background: `color-mix(in srgb, ${p.color} 16%, transparent)`,
              color: p.color,
            }}
          >
            <Icon className="size-3" strokeWidth={2.2} />
          </span>
          {tr(p.name)}
          <span className="font-normal text-faint">{tr({ zh: '的副本', en: '’s replica' })}</span>
        </span>
        <span className={`text-[11px] ${synced ? 'text-success' : 'text-muted'}`}>
          {tr(status)}
        </span>
      </div>
      <div className="pt-2 text-[13.5px] leading-[2.05] text-fg">{out}</div>
    </div>
  );
}

function Body({ step, narrow, reduced }: { step: number; narrow: boolean; reduced: boolean }) {
  const tr = useBi();
  const sending = step === 2;
  return (
    <div className={narrow ? 'px-3 pb-4 pt-3' : 'px-5 pb-5 pt-4'}>
      <div className={`grid gap-3 ${narrow ? 'grid-cols-1' : 'grid-cols-3'}`}>
        {ORDER.map((w) => (
          <Replica key={w} viewer={w} step={step} reduced={reduced} />
        ))}
      </div>

      {/* 同步通道 */}
      <div
        className={`relative my-2 grid h-9 ${narrow ? 'grid-cols-1' : 'grid-cols-3'}`}
        aria-hidden
      >
        {(narrow ? ['a'] : ORDER).map((w) => (
          <div key={w} className="relative mx-auto h-full w-px bg-line-strong">
            {sending && !reduced && (
              <>
                <span
                  className="diagram-dot-up absolute -left-[3px] size-[7px] rounded-full"
                  style={{ background: PEOPLE[w as Who].color }}
                />
                <span className="diagram-dot-down absolute -left-[3px] size-[7px] rounded-full bg-accent" />
              </>
            )}
          </div>
        ))}
        <style>{`
          @keyframes diagram-up { from { transform: translateY(28px); opacity: 0 } 20% { opacity: 1 } to { transform: translateY(0); opacity: 0 } }
          @keyframes diagram-down { from { transform: translateY(0); opacity: 0 } 20% { opacity: 1 } to { transform: translateY(28px); opacity: 0 } }
          .diagram-dot-up { top: 0; animation: diagram-up 1.1s cubic-bezier(.45,0,.25,1) infinite }
          .diagram-dot-down { top: 0; animation: diagram-down 1.1s cubic-bezier(.45,0,.25,1) .55s infinite }
        `}</style>
      </div>

      <div
        className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 transition-colors duration-500 ${
          sending || step === 3 ? 'border-accent' : 'border-line'
        } bg-canvas`}
      >
        <span className="flex items-center gap-2 text-[12.5px] font-medium">
          <Radio className="size-3.5 text-agent" />
          <span className="font-mono">/collab</span>
          <span className="font-normal text-muted">
            {tr({ zh: 'Yjs 同步（Hocuspocus）', en: 'Yjs sync (Hocuspocus)' })}
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5">
          {ORDER.map((w, i) => (
            <span
              key={w}
              className="rounded-full border px-2 py-px font-mono text-[11px] transition-[opacity,transform] duration-500"
              style={{
                borderColor: PEOPLE[w].color,
                color: PEOPLE[w].color,
                opacity: sending ? 1 : 0,
                transform: sending ? 'none' : 'translateY(4px)',
                transitionDelay: sending ? `${i * 0.15}s` : '0s',
              }}
            >
              Δ {tr(PEOPLE[w].name)} +{tr(TEXT.find((s) => s.by === w)!.t).trim().length}
            </span>
          ))}
        </span>
      </div>

      <div className="my-2 flex justify-center" aria-hidden>
        <div className="relative h-6 w-px bg-line-strong">
          <span className="absolute left-2 top-1/2 -translate-y-1/2 whitespace-nowrap font-mono text-[11px] text-faint">
            {tr({ zh: '防抖 2s · 最长 10s', en: 'debounce 2s · max 10s' })}
          </span>
        </div>
      </div>

      <div
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2.5 transition-colors duration-500 ${
          step === 4 ? 'border-accent' : 'border-line'
        } bg-canvas`}
        style={{
          opacity: step === 4 ? 1 : 0.55,
          transition: 'opacity .5s ease, border-color .5s ease',
        }}
      >
        <span className="flex items-center gap-2 text-[12.5px] font-medium">
          <Database className="size-3.5 text-muted" />
          PostgreSQL
        </span>
        <span className="text-[12px] text-muted">
          {tr({ zh: 'Yjs 文档状态 + 纯文本 ', en: 'Yjs state + plain-text ' })}
          <span className="font-mono">content_text</span>
          {tr({ zh: ' → document.updated', en: ' → document.updated' })}
        </span>
      </div>
    </div>
  );
}
