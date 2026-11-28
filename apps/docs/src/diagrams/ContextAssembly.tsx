import type { CSSProperties } from 'react';
import { DiagramFrame } from './frame';
import { stack, useBi } from './hooks';
import type { Bi } from './types';

/**
 * 一条 prompt 的分层与预算（agents/runtime/budget.ts contextBudget、context.ts buildSystemPrompt）。
 * 窗口 128K，预留输出 16K → prompt 112K；system 预期 ≤ 30%（33.6K），<memory> ≤ min(6000, 6%)，
 * 摘要 ≤ 3000，本轮唤醒 ≤ 15%（16.8K），历史用剩下的。
 * 没有固定上限的层（协议 + 角色、session-context、harness）按示意宽度画，只标说明不标数字。
 */
interface Layer {
  id: string;
  /** 宽度（K token） */
  k: number;
  name: Bi;
  note: Bi;
  bg: string;
  code?: boolean;
  /** 第几步出现 */
  at: number;
}

const mix = (c: string, p: number) => `color-mix(in srgb, ${c} ${p}%, transparent)`;
const ACC = 'var(--color-accent)';

const LAYERS: Layer[] = [
  {
    id: 'prefix',
    k: 14,
    name: { zh: '协议 + 角色', en: 'Protocol + role' },
    note: { zh: '字节稳定', en: 'Byte-stable' },
    bg: mix(ACC, 82),
    at: 0,
  },
  {
    id: 'session',
    k: 5,
    name: { zh: 'session-context', en: 'session-context' },
    note: { zh: '成员 · 线程 · 时间 · 工具', en: 'Members · thread · time · tools' },
    bg: mix(ACC, 52),
    code: true,
    at: 1,
  },
  {
    id: 'memory',
    k: 6,
    name: { zh: '<memory>', en: '<memory>' },
    note: { zh: '≤ min(6000, 6%)', en: '≤ min(6000, 6%)' },
    bg: mix(ACC, 36),
    code: true,
    at: 2,
  },
  {
    id: 'summary',
    k: 3,
    name: { zh: '<context-summary>', en: '<context-summary>' },
    note: { zh: '≤ 3000 字', en: '≤ 3000 chars' },
    bg: mix(ACC, 25),
    code: true,
    at: 2,
  },
  {
    id: 'harness',
    k: 5.6,
    name: { zh: 'harness 段', en: 'Harness' },
    note: { zh: 'profile · skills · goal · MCP', en: 'profile · skills · goal · MCP' },
    bg: mix(ACC, 15),
    at: 3,
  },
  {
    id: 'history',
    k: 61.6,
    name: { zh: '历史 turn', en: 'History' },
    note: { zh: '剩下的空间', en: 'Whatever is left' },
    bg: 'rgb(var(--c-ink) / 0.07)',
    at: 4,
  },
  {
    id: 'wake',
    k: 16.8,
    name: { zh: '本轮唤醒', en: 'This wake' },
    note: { zh: '≤ 15% · 16.8K', en: '≤ 15% · 16.8K' },
    bg: 'rgb(var(--c-ink) / 0.17)',
    at: 4,
  },
  {
    id: 'reserve',
    k: 16,
    name: { zh: '预留输出', en: 'Output reserve' },
    note: { zh: '16K（含推理）', en: '16K (incl. reasoning)' },
    bg: 'repeating-linear-gradient(135deg, rgb(var(--c-ink) / 0.10) 0 4px, transparent 4px 8px)',
    at: 5,
  },
];

const WINDOW = 128;
const PROMPT = 112;
const SYSTEM = 33.6;
const PREFIX = 14;

const STEPS: { caption: Bi; ms?: number }[] = [
  {
    caption: {
      zh: '最前面是共享协议和角色提示词：每一轮都字节不变，模型服务能命中前缀缓存，更快也更省钱。',
      en: 'First come the shared protocol and the role prompt. They are byte-identical every turn, so the provider can hit its prefix cache: faster and cheaper.',
    },
  },
  {
    caption: {
      zh: '接着是 session-context：项目成员、当前线程、现在的时间、本轮能用的工具。它每轮会变，所以放在稳定前缀之后。',
      en: 'Next is session-context: project members, the current thread, the time and this turn’s tools. It changes every turn, so it sits after the stable prefix.',
    },
  },
  {
    caption: {
      zh: '<memory> 注入项目记忆，上限 min(6000, 6%)；<context-summary> 是之前对话的压缩摘要，最多 3000 字。',
      en: '<memory> injects project memory, capped at min(6000, 6%); <context-summary> is the compacted summary of earlier conversation, at most 3000 characters.',
    },
    ms: 3200,
  },
  {
    caption: {
      zh: 'harness 段放 profile、skills 目录、持续目标和 MCP 说明，同样排在稳定前缀之后，不破坏缓存。',
      en: 'The harness block carries the profile, the skills list, the standing goal and MCP notes, again after the stable prefix so the cache survives.',
    },
  },
  {
    caption: {
      zh: '历史 turn 用剩下的空间；本轮唤醒（新消息）最多占 15%，超出就截断，并提示用 read_thread 读原文。',
      en: 'History gets whatever room is left; this turn’s wake (new messages) may take up to 15%, beyond which it is truncated with a hint to use read_thread.',
    },
    ms: 3200,
  },
  {
    caption: {
      zh: '窗口 128K 里先给输出（含推理）留出 16K，剩下的 112K 才是整条 prompt 的预算。',
      en: 'Out of the 128K window, 16K is reserved for output (including reasoning); the remaining 112K is the budget for the whole prompt.',
    },
  },
  {
    caption: {
      zh: 'system 部分预期不超过 30%（约 33.6K）；最左边字节稳定的那一段，就是每轮都能命中的前缀缓存。',
      en: 'The system part is expected to stay under 30% (about 33.6K); the byte-stable stretch on the far left is the prefix cache hit on every turn.',
    },
    ms: 3600,
  },
];

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

export function ContextAssembly() {
  return (
    <DiagramFrame title={{ zh: '一条 prompt 的组成', en: 'Anatomy of a prompt' }} steps={STEPS}>
      {(s) => <Body step={s.step} narrow={s.narrow} reduced={s.reduced} />}
    </DiagramFrame>
  );
}

function Body({ step, narrow, reduced }: { step: number; narrow: boolean; reduced: boolean }) {
  const tr = useBi();
  const final = step >= STEPS.length - 1;
  const segs = stack(LAYERS).map(({ item, start }) => ({ ...item, start }));
  const pct = (k: number) => `${(k / WINDOW) * 100}%`;
  const dur = reduced ? '0s' : '.75s';

  const bar = (
    <div
      className={`relative overflow-hidden rounded-lg border border-line-strong bg-canvas ${
        narrow ? 'h-full w-12' : 'h-12 w-full'
      }`}
    >
      {segs.map((l, i) => {
        const shown = step >= l.at;
        const active = step === l.at || (final && l.id === 'prefix');
        const pos: CSSProperties = narrow
          ? { top: pct(l.start), height: pct(l.k), left: 0, right: 0 }
          : { left: pct(l.start), width: pct(l.k), top: 0, bottom: 0 };
        return (
          <div
            key={l.id}
            className="absolute"
            style={{
              ...pos,
              background: l.bg,
              boxShadow: 'inset -1px 0 0 var(--color-canvas), inset 0 -1px 0 var(--color-canvas)',
              transformOrigin: narrow ? 'top' : 'left',
              transform: shown ? 'none' : narrow ? 'scaleY(0)' : 'scaleX(0)',
              opacity: shown ? 1 : 0,
              transition: `transform ${dur} ${EASE} ${(i - firstAt(l.at)) * 0.12}s, opacity .4s ease`,
            }}
          >
            {active && !final && (
              <span className="absolute inset-0 rounded-[3px] ring-2 ring-accent ring-inset" />
            )}
          </div>
        );
      })}
      {/* prompt 预算红线 */}
      <div
        className="absolute border-danger"
        style={
          narrow
            ? { left: 0, right: 0, top: pct(PROMPT), borderTopWidth: 2, borderStyle: 'dashed' }
            : { top: 0, bottom: 0, left: pct(PROMPT), borderLeftWidth: 2, borderStyle: 'dashed' }
        }
        hidden={step < 5}
      />
      {/* 前缀缓存命中区 */}
      <div
        className="absolute ring-2 ring-inset ring-accent"
        style={{
          ...(narrow
            ? { top: 0, height: pct(PREFIX), left: 0, right: 0 }
            : { left: 0, width: pct(PREFIX), top: 0, bottom: 0 }),
          borderRadius: 6,
          opacity: final ? 1 : 0,
          transition: 'opacity .5s ease',
        }}
      />
    </div>
  );

  const legend = (
    <div className={narrow ? 'flex min-w-0 flex-1 flex-col gap-1.5' : 'grid grid-cols-4 gap-2'}>
      {segs.map((l) => {
        const shown = step >= l.at;
        const active = step === l.at || (final && l.id === 'prefix');
        return (
          <div
            key={l.id}
            className={`rounded-lg border px-2.5 py-1.5 transition-[opacity,border-color,background-color] duration-500 ${
              active ? 'border-accent bg-canvas' : 'border-line bg-canvas'
            }`}
            style={{ opacity: shown ? 1 : 0.35 }}
          >
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-[3px] border border-line-strong"
                style={{ background: l.bg }}
              />
              <span
                className={`truncate text-[12px] font-medium ${l.code ? 'font-mono text-[11.5px]' : ''}`}
              >
                {tr(l.name)}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[11px] text-muted">{tr(l.note)}</div>
          </div>
        );
      })}
    </div>
  );

  const callouts = (
    <div
      className="flex flex-wrap gap-2 text-[12px] transition-opacity duration-500"
      style={{ opacity: final ? 1 : 0 }}
      aria-hidden={!final}
    >
      <span className="rounded-full border border-accent px-2.5 py-0.5 text-agent">
        {tr({ zh: 'system 预期 ≤ 30%（33.6K）', en: 'system expected ≤ 30% (33.6K)' })}
      </span>
      <span className="rounded-full border border-line-strong px-2.5 py-0.5 text-muted">
        {tr({ zh: '前缀缓存命中区', en: 'Prefix-cache hit' })}
      </span>
    </div>
  );

  if (narrow) {
    return (
      <div className="px-4 py-4">
        <div className="mb-2 flex justify-between font-mono text-[11px] text-faint">
          <span>0</span>
          <span>{tr({ zh: '窗口 128K', en: 'window 128K' })}</span>
        </div>
        <div className="flex gap-3" style={{ height: 8 * 52 }}>
          <div className="relative flex shrink-0">
            {bar}
            <SystemBracket narrow show={final} />
          </div>
          {legend}
        </div>
        <div
          className="mt-3 flex items-center gap-2 text-[11.5px] text-danger transition-opacity"
          style={{ opacity: step >= 5 ? 1 : 0 }}
        >
          <span className="inline-block w-5 border-t-2 border-dashed border-danger" />
          {tr({
            zh: 'prompt 预算 112K（窗口 − 预留输出）',
            en: 'Prompt budget 112K (window − reserve)',
          })}
        </div>
        <div className="mt-2">{callouts}</div>
      </div>
    );
  }

  return (
    <div className="px-5 pb-5 pt-4">
      <div className="relative mb-1.5 h-9 font-mono text-[11px] text-faint">
        <SystemBracket show={final} />
        <span className="absolute bottom-0 left-0">0</span>
        <span
          className="absolute bottom-0 -translate-x-1/2 text-danger transition-opacity"
          style={{ left: pct(PROMPT), opacity: step >= 5 ? 1 : 0 }}
        >
          112K
        </span>
        <span className="absolute bottom-0 right-0">128K</span>
      </div>
      {bar}
      <div className="mt-2 flex items-center justify-between gap-3">
        {callouts}
        <span
          className="shrink-0 text-[11.5px] text-danger transition-opacity"
          style={{ opacity: step >= 5 ? 1 : 0 }}
        >
          {tr({ zh: '┆ prompt 预算 = 窗口 − 预留输出', en: '┆ prompt budget = window − reserve' })}
        </span>
      </div>
      <div className="mt-4">{legend}</div>
    </div>
  );
}

function firstAt(at: number): number {
  return LAYERS.findIndex((l) => l.at === at);
}

/** system ≤ 30% 的括号 */
function SystemBracket({ show, narrow }: { show: boolean; narrow?: boolean }) {
  const span = `${(SYSTEM / WINDOW) * 100}%`;
  if (narrow)
    return (
      <div
        aria-hidden
        className="absolute -right-1.5 top-0 w-1.5 rounded-r border-y-2 border-r-2 border-accent transition-opacity duration-500"
        style={{ height: span, opacity: show ? 1 : 0 }}
      />
    );
  return (
    <div
      aria-hidden
      className="absolute top-0 h-3 rounded-t border-x-2 border-t-2 border-accent transition-opacity duration-500"
      style={{ left: 0, width: span, opacity: show ? 1 : 0 }}
    >
      <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-surface px-1 font-sans text-[11px] text-agent">
        ≤ 30%
      </span>
    </div>
  );
}
