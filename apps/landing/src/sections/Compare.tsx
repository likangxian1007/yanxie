import { ArrowRight, Check, X } from 'lucide-react';
import { useInView } from 'motion/react';
import { useRef, type CSSProperties, type ReactNode } from 'react';

import { cx, Reveal, SectionHeading, useTicker } from '../components/fx';
import { fmt, useLang } from '../i18n';

/**
 * 传统科研 vs 研协：两张同步播放的示意图。
 * 共用一个 8 拍的节拍器（每拍 1 秒）：传统那边一拍只走一步，研协那边同一时间里
 * 协调者已经派发、4 个线程并行做完、汇总并拿到 LGTM。
 * 只动 transform / opacity；离开视口、滚动中、后台时不推进；减少动态时停在最后一帧。
 */
const STEPS = 8;
const LAST = STEPS - 1;

const VB_W = 340;
const VB_H = 236;

/** SVG 内元素位移：CSS translate 的 px 即 viewBox 用户单位 */
function moveTo(dx: number, dy: number, opacity: number): CSSProperties {
  return { transform: `translate(${dx}px, ${dy}px)`, opacity };
}

function Panel({
  tone,
  tag,
  title,
  status,
  children,
  caption,
  footer,
}: {
  tone: 'muted' | 'accent';
  tag: string;
  title: string;
  status: string;
  children: ReactNode;
  caption: string;
  footer?: ReactNode;
}) {
  const accent = tone === 'accent';
  return (
    <div
      className={cx(
        'flex h-full flex-col rounded-3xl border bg-surface p-4 sm:p-6',
        accent ? 'border-accent/50' : 'border-line',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={cx(
              'shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium',
              accent ? 'border-accent/40 bg-accent/10 text-agent' : 'border-line-strong text-muted',
            )}
          >
            {tag}
          </span>
          <h3
            className={cx(
              'min-w-0 text-[15px] font-semibold tracking-tight sm:text-base',
              accent ? 'text-fg' : 'text-muted',
            )}
          >
            {title}
          </h3>
        </div>
        <span
          aria-hidden
          className={cx(
            'font-mono text-[11px] whitespace-nowrap',
            accent ? 'text-agent' : 'text-faint',
          )}
        >
          {status}
        </span>
      </div>
      <div className="mx-auto mt-4 w-full max-w-[460px]">{children}</div>
      <p className="mt-4 text-[13.5px] leading-6 text-muted">{caption}</p>
      {footer}
    </div>
  );
}

/* ---------------- 传统科研：一个人串行切换工具 ---------------- */

const CHIP_W = 64;
const CHIP_H = 26;
const TOOL_POS: Array<[number, number]> = [
  [112, 46],
  [196, 46],
  [280, 46],
  [280, 122],
  [196, 122],
  [112, 122],
];
const YOU: [number, number] = [32, 46];
const ADVISOR: [number, number] = [112, 200];

function BeforeDiagram({ tick, aria }: { tick: number; aria: string }) {
  const { t } = useLang();
  const b = t.compare.before;
  // tick 0：人；1..6：第 n 个工具；7：导师（反馈迟到）
  const focus: [number, number] =
    tick === 0 ? YOU : tick === LAST ? ADVISOR : (TOOL_POS[tick - 1] ?? YOU);
  const edge = 'stroke-line-strong';
  return (
    <svg
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      role="img"
      aria-label={aria}
      className="block h-auto w-full overflow-visible"
    >
      {/* 串行链路 */}
      <g className={edge} strokeWidth={1.2} fill="none">
        <line x1={49} y1={46} x2={80} y2={46} />
        <line x1={144} y1={46} x2={164} y2={46} />
        <line x1={228} y1={46} x2={248} y2={46} />
        <line x1={280} y1={59} x2={280} y2={109} />
        <line x1={248} y1={122} x2={228} y2={122} />
        <line x1={164} y1={122} x2={144} y2={122} />
        <line x1={112} y1={135} x2={112} y2={187} strokeDasharray="3 4" />
      </g>

      {/* 你 */}
      <circle cx={YOU[0]} cy={YOU[1]} r={17} className="fill-raised stroke-line-strong" />
      <text
        x={YOU[0]}
        y={YOU[1] + 4}
        textAnchor="middle"
        fontSize={11.5}
        fontWeight={600}
        className="fill-fg"
      >
        {b.you}
      </text>

      {/* 工具 */}
      {b.tools.map((name, i) => {
        const [cx0, cy0] = TOOL_POS[i] ?? [0, 0];
        const step = i + 1;
        const state = tick === step ? 'active' : tick > step ? 'done' : 'todo';
        return (
          <g
            key={name}
            className="cmp-fade"
            style={{ opacity: state === 'active' ? 1 : state === 'done' ? 0.7 : 0.42 }}
          >
            <rect
              x={cx0 - CHIP_W / 2}
              y={cy0 - CHIP_H / 2}
              width={CHIP_W}
              height={CHIP_H}
              rx={8}
              className={cx(
                'fill-canvas',
                state === 'active' ? 'stroke-muted' : 'stroke-line-strong',
              )}
              strokeWidth={state === 'active' ? 1.4 : 1}
            />
            <text
              x={cx0}
              y={cy0 + 4}
              textAnchor="middle"
              fontSize={11}
              className={state === 'todo' ? 'fill-faint' : 'fill-fg'}
            >
              {name}
            </text>
          </g>
        );
      })}

      {/* 导师：组会才看到 */}
      <g className="cmp-fade" style={{ opacity: tick === LAST ? 1 : 0.42 }}>
        <rect
          x={ADVISOR[0] - CHIP_W / 2}
          y={ADVISOR[1] - CHIP_H / 2}
          width={CHIP_W}
          height={CHIP_H}
          rx={13}
          className="fill-raised stroke-line-strong"
        />
        <text
          x={ADVISOR[0]}
          y={ADVISOR[1] + 4}
          textAnchor="middle"
          fontSize={11}
          className="fill-fg"
        >
          {b.advisor}
        </text>
      </g>
      <text
        x={152}
        y={204}
        fontSize={10.5}
        className="cmp-fade fill-muted"
        style={{ opacity: tick === LAST ? 1 : 0 }}
      >
        {b.late}
      </text>

      {/* 摩擦点 */}
      <Friction x={238} y={20} label={b.copy} show={tick >= 3} />
      <Friction x={196} y={86} label={b.version} show={tick >= 2} mono />
      <Friction x={122} y={165} label={b.wait} show={tick >= 6} anchor="start" />

      {/* 注意力只有一份：一个点逐个跳过去 */}
      <circle
        cx={0}
        cy={0}
        r={3.5}
        className="cmp-move fill-muted"
        style={moveTo(focus[0] + (tick === 0 ? 14 : 26), focus[1] - (tick === 0 ? 14 : 10), 1)}
      />
    </svg>
  );
}

function Friction({
  x,
  y,
  label,
  show,
  mono,
  anchor = 'middle',
}: {
  x: number;
  y: number;
  label: string;
  show: boolean;
  mono?: boolean;
  anchor?: 'middle' | 'start';
}) {
  return (
    <g className="cmp-fade" style={{ opacity: show ? 1 : 0 }}>
      <text
        x={x}
        y={y}
        textAnchor={anchor}
        fontSize={mono ? 9.5 : 10}
        fontFamily={mono ? 'var(--font-mono)' : undefined}
        className="fill-warning"
      >
        {anchor === 'start' ? `! ${label}` : label}
      </text>
    </g>
  );
}

/* ---------------- 研协：协调者 → 多线程并行 → 汇总；多人连同一个协调者 ---------------- */

const PEOPLE_Y = [48, 118, 188];
const PERSON_X = 36;
const PERSON_W = 60;
const COORD = { x: 100, y: 95, w: 92, h: 46 };
const THREAD_X = 236;
const THREAD_W = 98;
const THREAD_H = 30;
const THREAD_Y = [34, 90, 146, 202];
const OUT_Y = [103, 113, 123, 133];
// 每个线程在 2/3/4 拍的进度（各自速度不同，但同时在跑）
const PROGRESS = [
  [0.45, 0.8, 1],
  [0.3, 0.65, 1],
  [0.55, 0.9, 1],
  [0.25, 0.6, 1],
];

function progressAt(i: number, tick: number) {
  if (tick <= 0) return 0;
  if (tick === 1) return 0.08;
  if (tick >= 5) return 1;
  return PROGRESS[i]?.[tick - 2] ?? 1;
}

function AfterDiagram({ tick, aria }: { tick: number; aria: string }) {
  const { t } = useLang();
  const a = t.compare.after;
  const coordCx = COORD.x + COORD.w / 2;
  const coordRight = COORD.x + COORD.w;
  const reviewing = tick >= 6;
  return (
    <svg
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      role="img"
      aria-label={aria}
      className="block h-auto w-full overflow-visible"
    >
      {/* 多人 → 同一个协调者 */}
      {PEOPLE_Y.map((py, i) => (
        <line
          key={`pl${i}`}
          x1={PERSON_X + PERSON_W / 2}
          y1={py}
          x2={COORD.x}
          y2={108 + i * 10}
          strokeWidth={1.2}
          className="stroke-accent"
          strokeOpacity={i === 0 && reviewing ? 0.9 : 0.4}
        />
      ))}
      {/* 协调者 → 线程 */}
      {THREAD_Y.map((ty, i) => (
        <line
          key={`tl${i}`}
          x1={coordRight}
          y1={OUT_Y[i]}
          x2={THREAD_X}
          y2={ty}
          strokeWidth={1.2}
          className="stroke-accent"
          strokeOpacity={tick >= 1 ? 0.55 : 0.2}
        />
      ))}

      {/* 人 */}
      {a.people.map((name, i) => {
        const py = PEOPLE_Y[i] ?? 0;
        return (
          <g key={name}>
            <rect
              x={PERSON_X - PERSON_W / 2}
              y={py - 13}
              width={PERSON_W}
              height={26}
              rx={13}
              className={cx('fill-canvas', i === 0 ? 'stroke-accent' : 'stroke-line-strong')}
            />
            <text
              x={PERSON_X}
              y={py + 4}
              textAnchor="middle"
              fontSize={10.5}
              fontWeight={i === 0 ? 600 : 400}
              className="fill-fg"
            >
              {name}
            </text>
          </g>
        );
      })}

      {/* LGTM 徽标 */}
      <g className="cmp-fade" style={{ opacity: reviewing ? 1 : 0 }}>
        <rect x={10} y={10} width={52} height={17} rx={8.5} className="fill-accent" />
        <text
          x={36}
          y={22}
          textAnchor="middle"
          fontSize={9.5}
          fontWeight={600}
          fill="#fff"
          fontFamily="var(--font-mono)"
        >
          LGTM ✓
        </text>
      </g>

      {/* 协调者 */}
      <rect
        x={COORD.x - 5}
        y={COORD.y - 5}
        width={COORD.w + 10}
        height={COORD.h + 10}
        rx={15}
        fill="none"
        strokeWidth={1.2}
        className="cmp-fade stroke-accent"
        style={{ opacity: tick === 1 || tick === 5 || tick === 6 ? 0.7 : 0 }}
      />
      <rect
        x={COORD.x}
        y={COORD.y}
        width={COORD.w}
        height={COORD.h}
        rx={12}
        className="fill-accent"
      />
      <text
        x={coordCx}
        y={COORD.y + COORD.h / 2 + 4.5}
        textAnchor="middle"
        fontSize={12.5}
        fontWeight={600}
        fill="#fff"
      >
        {a.coordinator}
      </text>
      <text
        x={coordCx}
        y={COORD.y + COORD.h + 20}
        textAnchor="middle"
        fontSize={9.5}
        className="fill-muted"
      >
        {a.shared}
      </text>

      {/* 线程：同时推进 */}
      {a.threads.map((name, i) => {
        const ty = THREAD_Y[i] ?? 0;
        const p = progressAt(i, tick);
        const done = tick >= 5;
        return (
          <g key={name}>
            <g className="cmp-fade" style={{ opacity: tick >= 1 ? 1 : 0.5 }}>
              <rect
                x={THREAD_X}
                y={ty - THREAD_H / 2}
                width={THREAD_W}
                height={THREAD_H}
                rx={8}
                className={cx('fill-canvas', tick >= 1 ? 'stroke-accent' : 'stroke-line-strong')}
                strokeOpacity={tick >= 1 ? 0.6 : 1}
              />
              <text x={THREAD_X + 8} y={ty - 1} fontSize={10.5} className="fill-fg">
                {name}
              </text>
              <rect
                x={THREAD_X + 8}
                y={ty + 6}
                width={THREAD_W - 16}
                height={3}
                rx={1.5}
                className="fill-raised"
              />
            </g>
            <g transform={`translate(${THREAD_X + 8} ${ty + 6})`}>
              <rect
                x={0}
                y={0}
                width={THREAD_W - 16}
                height={3}
                rx={1.5}
                className="cmp-move fill-accent"
                style={{
                  transform: `scaleX(${p})`,
                  transformBox: 'fill-box',
                  transformOrigin: '0 0',
                }}
              />
            </g>
            <text
              x={THREAD_X + THREAD_W - 8}
              y={ty - 1}
              textAnchor="end"
              fontSize={10}
              fontWeight={600}
              className="cmp-fade fill-agent"
              style={{ opacity: done ? 1 : 0 }}
            >
              ✓
            </text>
          </g>
        );
      })}

      {/* 派发（拍 1：出去）与汇总（拍 5：回来）的数据包，4 个同时走 */}
      {THREAD_Y.map((ty, i) => {
        const oy = OUT_Y[i] ?? 0;
        const out = tick >= 1 && tick <= 4;
        const visible = tick === 1 || tick === 5;
        return (
          <g key={`pk${i}`} transform={`translate(${coordRight} ${oy})`}>
            <circle
              cx={0}
              cy={0}
              r={3.2}
              className="cmp-move fill-agent"
              style={moveTo(out ? THREAD_X - coordRight : 0, out ? ty - oy : 0, visible ? 1 : 0)}
            />
          </g>
        );
      })}

      {/* 审阅：协调者 → 导师，LGTM 回来 */}
      <g transform={`translate(${COORD.x} 108)`}>
        <circle
          cx={0}
          cy={0}
          r={3.2}
          className="cmp-move fill-agent"
          style={moveTo(
            tick >= 6 ? PERSON_X + PERSON_W / 2 - COORD.x : 0,
            tick >= 6 ? (PEOPLE_Y[0] ?? 0) - 108 : 0,
            tick === 6 ? 1 : 0,
          )}
        />
      </g>
    </svg>
  );
}

/* ---------------- 区块 ---------------- */

/** 节拍只在这里：每拍只重渲染两张示意图，不碰标题（逐字 motion）与下方对照表 */
function CompareStage() {
  const { t } = useLang();
  const c = t.compare;
  const stageRef = useRef<HTMLDivElement>(null);
  const inView = useInView(stageRef, { amount: 0.2 });
  const tick = useTicker(STEPS, 1000, LAST, inView);

  const beforeStatus =
    tick === 0
      ? c.before.statusIdle
      : tick === LAST
        ? c.before.statusLate
        : fmt(c.before.status, { n: String(tick) });

  return (
    <div ref={stageRef} data-compare-tick={tick} className="mt-10 grid gap-4 lg:grid-cols-2">
      <Reveal className="h-full">
        <Panel
          tone="muted"
          tag={c.before.tag}
          title={c.before.title}
          status={beforeStatus}
          caption={c.before.caption}
        >
          <BeforeDiagram tick={tick} aria={c.before.aria} />
        </Panel>
      </Reveal>
      <Reveal delay={0.08} className="h-full">
        <Panel
          tone="accent"
          tag={c.after.tag}
          title={c.after.title}
          status={c.after.phases[tick] ?? ''}
          caption={c.after.caption}
          footer={
            <ul className="mt-4 flex flex-wrap gap-1.5">
              {c.after.chips.map((chip) => (
                <li
                  key={chip}
                  className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-xs text-agent"
                >
                  {chip}
                </li>
              ))}
            </ul>
          }
        >
          <AfterDiagram tick={tick} aria={c.after.aria} />
        </Panel>
      </Reveal>
    </div>
  );
}

export function Compare() {
  const { t } = useLang();
  const c = t.compare;
  return (
    <section id="compare" className="relative scroll-mt-20 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <SectionHeading
          eyebrow={c.eyebrow}
          title={[{ text: c.titleA }, { text: c.titleB, gradient: true, br: true }]}
          desc={c.desc}
        />

        <CompareStage />

        {/* 前后对照 */}
        <Reveal className="mt-4">
          <div className="overflow-hidden rounded-3xl border border-line bg-surface">
            <div
              aria-hidden
              className="hidden grid-cols-[120px_minmax(0,1fr)_minmax(0,1fr)] gap-6 border-b border-line px-6 py-3 text-xs font-medium text-faint md:grid"
            >
              {c.head.map((h, i) => (
                <span key={i} className={i === 2 ? 'text-agent' : undefined}>
                  {h}
                </span>
              ))}
            </div>
            <ul className="divide-y divide-line">
              {c.rows.map((r) => (
                <li
                  key={r.k}
                  className="grid gap-2 px-5 py-4 md:grid-cols-[120px_minmax(0,1fr)_minmax(0,1fr)] md:gap-6 md:px-6"
                >
                  <span className="text-sm font-semibold text-fg">{r.k}</span>
                  <span className="flex gap-2 text-sm leading-6 text-muted">
                    <X aria-hidden className="mt-1 size-3.5 shrink-0 text-faint" />
                    <span>
                      <span className="sr-only">{c.head[1]}: </span>
                      {r.before}
                    </span>
                  </span>
                  <span className="flex gap-2 text-sm leading-6 text-fg">
                    <ArrowRight
                      aria-hidden
                      className="mt-1 size-3.5 shrink-0 text-agent md:hidden"
                    />
                    <Check
                      aria-hidden
                      className="mt-1 hidden size-3.5 shrink-0 text-agent md:block"
                    />
                    <span>
                      <span className="sr-only">{c.head[2]}: </span>
                      {r.after}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
