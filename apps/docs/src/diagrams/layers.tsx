import { Check, ShieldX, type LucideIcon } from 'lucide-react';
import { DiagramFrame } from './frame';
import { useBi } from './hooks';
import type { Bi } from './types';

/**
 * 分层图（技术栈、安全防线）：一层一行，左边是层名，右边是这一层的组件小标签。
 * stack：每步高亮一层；defense：一个请求从上往下逐层通过，已通过的层打勾，当前层显示它拦下什么。
 */
export interface LayerChip {
  /** 名字（字符串不翻译） */
  t: string | Bi;
  /** 版本或补充，等宽小字 */
  v?: string;
}

export interface Layer {
  id: string;
  name: Bi;
  sub?: Bi;
  icon: LucideIcon;
  chips: LayerChip[];
  /** defense：这一层拦下什么 */
  stop?: Bi;
}

export interface LayerStep {
  caption: Bi;
  /** 高亮的层 */
  active: string[];
  ms?: number;
}

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

export function LayerDiagram({
  title,
  layers,
  steps,
  mode,
}: {
  title: Bi;
  layers: Layer[];
  steps: LayerStep[];
  mode: 'stack' | 'defense';
}) {
  return (
    <DiagramFrame title={title} steps={steps}>
      {(s) => <Body layers={layers} step={steps[s.step]!} narrow={s.narrow} mode={mode} />}
    </DiagramFrame>
  );
}

function Body({
  layers,
  step,
  narrow,
  mode,
}: {
  layers: Layer[];
  step: LayerStep;
  narrow: boolean;
  mode: 'stack' | 'defense';
}) {
  const tr = useBi();
  const active = new Set(step.active);
  const focus = active.size > 0 && active.size < layers.length;
  const lastActive = Math.max(-1, ...layers.map((l, i) => (active.has(l.id) ? i : -1)));
  const defense = mode === 'defense';

  if (narrow) {
    return (
      <div className="px-3 py-4">
        <ol className="grid grid-cols-1 gap-1.5">
          {layers.map((l, i) => {
            const on = active.has(l.id);
            const passed = defense && i < lastActive;
            const Icon = l.icon;
            return (
              <li
                key={l.id}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-[opacity,border-color,background-color] duration-500 ${
                  on ? 'border-accent' : 'border-line'
                }`}
                style={{
                  opacity: focus && !on && !passed ? 0.5 : 1,
                  background: on
                    ? 'color-mix(in srgb, var(--color-accent) 7%, var(--color-canvas))'
                    : 'var(--color-canvas)',
                }}
              >
                {defense ? (
                  <span
                    className={`grid size-5 shrink-0 place-items-center rounded-full border ${
                      on
                        ? 'border-accent text-agent'
                        : passed
                          ? 'border-success text-success'
                          : 'border-line-strong text-faint'
                    }`}
                  >
                    {passed ? (
                      <Check className="size-3" strokeWidth={2.5} />
                    ) : (
                      <span className="font-mono text-[10.5px]">{i + 1}</span>
                    )}
                  </span>
                ) : (
                  <Icon
                    className={`size-3.5 shrink-0 ${on ? 'text-agent' : 'text-muted'}`}
                    strokeWidth={1.9}
                  />
                )}
                <span className="truncate text-[12.5px] font-medium">{tr(l.name)}</span>
                {l.sub && (
                  <span className="ml-auto truncate pl-2 text-[11px] text-faint">{tr(l.sub)}</span>
                )}
              </li>
            );
          })}
        </ol>
        {/* 当前层的细节：所有层叠在同一格里，高度固定为最高的那一层 */}
        <div className="mt-2.5 grid">
          {layers.map((l) => {
            const on = active.has(l.id) && focus;
            return (
              <div
                key={l.id}
                aria-hidden={!on}
                className="rounded-xl border border-accent px-3 py-2.5 [grid-area:1/1]"
                style={{
                  opacity: on ? 1 : 0,
                  transition: 'opacity .35s ease',
                  background: 'color-mix(in srgb, var(--color-accent) 5%, var(--color-canvas))',
                }}
              >
                <div className="mb-1.5 text-[11.5px] text-agent">{tr(l.name)}</div>
                <div className="flex flex-wrap gap-1.5">
                  {l.chips.map((c, j) => (
                    <span
                      key={j}
                      className="inline-flex items-baseline gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] leading-4"
                      style={{ background: 'var(--color-surface)' }}
                    >
                      {typeof c.t === 'string' ? c.t : tr(c.t)}
                      {c.v && <span className="font-mono text-[10.5px] text-faint">{c.v}</span>}
                    </span>
                  ))}
                </div>
                {defense && l.stop && (
                  <div className="mt-2 flex items-center gap-1 text-[11.5px] leading-4 text-danger">
                    <ShieldX className="size-3.5 shrink-0" strokeWidth={1.9} />
                    <span>{tr(l.stop)}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className={narrow ? 'px-3 py-4' : 'px-5 py-5'}>
      <ol className="relative space-y-2">
        {defense && (
          <span
            aria-hidden
            className="absolute bottom-5 top-5 w-px bg-line-strong"
            style={{ left: narrow ? 11 : 13 }}
          />
        )}
        {layers.map((l, i) => {
          const on = active.has(l.id);
          const passed = defense && i < lastActive;
          const Icon = l.icon;
          const dim = focus && !on && !passed;
          return (
            <li
              key={l.id}
              className={`relative flex gap-3 ${defense ? (narrow ? 'pl-7' : 'pl-9') : ''}`}
            >
              {defense && (
                <span
                  aria-hidden
                  className={`absolute top-1/2 grid -translate-y-1/2 place-items-center rounded-full border bg-surface transition-[border-color,background-color] duration-500 ${
                    narrow ? 'left-0 size-[23px]' : 'left-0 size-[27px]'
                  } ${
                    on
                      ? 'border-accent text-agent'
                      : passed
                        ? 'border-success text-success'
                        : 'border-line-strong text-faint'
                  }`}
                >
                  {passed ? (
                    <Check className="size-3.5" strokeWidth={2.5} />
                  ) : (
                    <span className="font-mono text-[11px]">{i + 1}</span>
                  )}
                </span>
              )}
              <div
                className={`min-w-0 flex-1 rounded-xl border px-3 py-2.5 transition-[opacity,border-color,background-color,transform] duration-500 ${
                  on ? 'border-accent' : 'border-line'
                } ${narrow ? '' : 'flex items-center gap-4'}`}
                style={{
                  opacity: dim ? 0.42 : 1,
                  background: on
                    ? 'color-mix(in srgb, var(--color-accent) 6%, var(--color-canvas))'
                    : 'var(--color-canvas)',
                  transform: on ? 'translateX(2px)' : 'none',
                  transitionTimingFunction: EASE,
                }}
              >
                <div
                  className={`flex shrink-0 items-center gap-2 ${narrow ? 'mb-2' : 'w-[168px]'}`}
                >
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-lg border transition-colors duration-500 ${
                      on ? 'border-accent text-agent' : 'border-line text-muted'
                    }`}
                  >
                    <Icon className="size-3.5" strokeWidth={1.9} />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium leading-5">{tr(l.name)}</div>
                    {l.sub && (
                      <div className="truncate text-[11px] leading-4 text-muted">{tr(l.sub)}</div>
                    )}
                  </div>
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                  {l.chips.map((c, j) => (
                    <span
                      key={j}
                      className={`inline-flex items-baseline gap-1 rounded-md border px-1.5 py-0.5 text-[11.5px] leading-4 transition-colors duration-500 ${
                        on ? 'border-accent/40 text-fg' : 'border-line text-muted'
                      }`}
                      style={{ background: 'var(--color-surface)' }}
                    >
                      {typeof c.t === 'string' ? c.t : tr(c.t)}
                      {c.v && <span className="font-mono text-[10.5px] text-faint">{c.v}</span>}
                    </span>
                  ))}
                </div>
                {defense && l.stop && (
                  <div
                    className={`flex shrink-0 items-center gap-1 text-[11.5px] leading-4 text-danger transition-opacity duration-500 ${
                      narrow ? 'mt-2' : 'max-w-[190px]'
                    }`}
                    style={{ opacity: on ? 1 : 0 }}
                    aria-hidden={!on}
                  >
                    <ShieldX className="size-3.5 shrink-0" strokeWidth={1.9} />
                    <span>{tr(l.stop)}</span>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
