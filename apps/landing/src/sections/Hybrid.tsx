import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Cloud,
  Cpu,
  FlaskConical,
  Mic,
  Network,
  Route,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { cx, Reveal, SectionHeading, SpotCard, useTicker } from '../components/fx';
import { useLang } from '../i18n';

/**
 * 算力分布与本地化调度（服务端见 apps/server/src/modules/compute/ 与 agents/llm/hybrid.ts，
 * 说明见 docs/compute.md；PDF 翻译见 modules/pdf-translate）。
 * 动画只有一个高亮块在机器之间飞（layoutId + 弹簧）和调度器里当前任务的上移入场；
 * 不用模糊与指针特效（微信 X5），减少动态时停在一帧。
 */

/** 弹簧令牌：--spring-flight（250 / 26），元素飞行 */
const FLIGHT = { type: 'spring', stiffness: 250, damping: 26 } as const;

type Unit = { name: string; note: string };
type Side = 'local' | 'cloud';

function Lane({
  side,
  title,
  units,
  hot,
  tag,
}: {
  side: Side;
  title: string;
  units: Unit[];
  hot: number;
  tag: string;
}) {
  const reduce = useReducedMotion();
  const Icon = side === 'local' ? Cpu : Cloud;
  return (
    <div
      className={cx(
        'rounded-2xl border bg-canvas/60 p-3 transition-colors duration-300',
        hot >= 0 ? 'border-accent/70' : 'border-line',
      )}
    >
      <div className="flex items-center justify-between gap-2 px-1 pb-2 text-xs">
        <span className="font-medium text-fg">{title}</span>
        <span
          className={cx(
            'inline-flex items-center gap-1 rounded-full px-2 py-0.5',
            side === 'local' ? 'bg-success/15 text-success' : 'bg-raised text-muted',
          )}
        >
          <Icon className="size-3" />
          {tag}
        </span>
      </div>
      <ul className="grid gap-1">
        {units.map((u, i) => (
          <li key={u.name} className="relative flex min-w-0 items-baseline gap-3 px-2.5 py-2">
            {hot === i ? (
              <motion.span
                aria-hidden
                layoutId={reduce ? undefined : 'dispatch-hot'}
                transition={FLIGHT}
                className="absolute inset-0 rounded-xl border border-accent/40 bg-accent/10"
              />
            ) : null}
            <span className="relative w-24 shrink-0 text-sm font-medium text-fg">{u.name}</span>
            <span className="relative min-w-0 text-xs leading-5 text-muted">{u.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FlowArrow({ side, on }: { side: Side; on: boolean }) {
  // 调度器向两侧派发：桌面横排（← 本机 / 云端 →），手机竖排（↑ 本机 / 云端 ↓）
  const Narrow = side === 'local' ? ArrowUp : ArrowDown;
  const Wide = side === 'local' ? ArrowLeft : ArrowRight;
  return (
    <div
      aria-hidden
      className={cx(
        'flex items-center justify-center transition-colors duration-300',
        on ? 'text-agent' : 'text-faint',
      )}
    >
      <Narrow className="size-4 lg:hidden" />
      <Wide className="hidden size-4 lg:block" />
    </div>
  );
}

function Dispatch() {
  const d = useLang().t.hybrid.dispatch;
  const reduce = useReducedMotion();
  // 减少动态时停在「大网格参数扫描」：一帧里同时看到切片上云
  const active = useTicker(d.cases.length, 2400, 3);
  const cur = d.cases[active] ?? d.cases[0];
  if (!cur) return null;
  const hot = (side: Side) => (cur.to === side ? cur.unit : -1);
  return (
    <SpotCard className="glow-border p-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-medium text-balance text-fg">
          <Network className="size-4 shrink-0 text-agent" />
          {d.title}
        </h3>
        <span className="font-mono text-[11px] text-faint">{d.meta}</span>
      </div>
      <div className="mt-6 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Lane
          side="local"
          title={d.local}
          tag={d.localTag}
          units={d.localUnits}
          hot={hot('local')}
        />
        <FlowArrow side="local" on={cur.to === 'local'} />
        <div className="flex flex-col rounded-2xl border border-line-strong bg-raised/60 p-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-fg">
              <Route className="size-3.5 text-agent" />
              {d.sched}
            </span>
            <span className="font-mono text-faint tabular-nums">
              #{String(active + 1).padStart(2, '0')}
            </span>
          </div>
          <motion.div
            key={active}
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={FLIGHT}
            className="mt-3 flex flex-1 flex-col gap-2"
          >
            <p className="text-[15px] font-medium text-fg">{cur.task}</p>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
              {d.pickLabel}
              <span
                className={cx(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5',
                  cur.to === 'local' ? 'bg-success/15 text-success' : 'bg-accent/15 text-agent',
                )}
              >
                {cur.to === 'local' ? <Cpu className="size-3" /> : <Cloud className="size-3" />}
                {cur.pick}
              </span>
            </p>
            <p className="text-sm leading-6 text-muted">
              <span className="text-faint">{d.reasonLabel} · </span>
              {cur.reason}
            </p>
          </motion.div>
        </div>
        <FlowArrow side="cloud" on={cur.to === 'cloud'} />
        <Lane
          side="cloud"
          title={d.cloud}
          tag={d.cloudTag}
          units={d.cloudUnits}
          hot={hot('cloud')}
        />
      </div>
      <div className="mt-5 rounded-2xl border border-line">
        <div className="border-b border-line px-4 py-2 text-xs text-muted">{d.logTitle}</div>
        <ol className="px-2 py-1.5">
          {d.cases.map((c, i) => (
            <li
              key={c.task}
              className={cx(
                'grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-lg px-2 py-1.5 text-[13px] transition-colors duration-300 sm:grid-cols-[auto_minmax(0,11rem)_minmax(0,12rem)_minmax(0,1fr)]',
                i === active ? 'bg-accent/10' : '',
              )}
            >
              <span className="font-mono text-[11px] leading-5 text-faint tabular-nums">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="font-medium text-fg">{c.task}</span>
              <span
                className={cx(
                  'col-start-2 sm:col-start-auto',
                  c.to === 'local' ? 'text-success' : 'text-agent',
                )}
              >
                → {c.pick}
              </span>
              <span className="col-start-2 text-muted sm:col-start-auto">{c.reason}</span>
            </li>
          ))}
        </ol>
      </div>
    </SpotCard>
  );
}

const ROUTE_ICONS = [Cpu, Cloud, Route];

function Shot({
  src,
  alt,
  caption,
  w,
  hgt,
}: {
  src: string;
  alt: string;
  caption: string;
  w: number;
  hgt: number;
}) {
  return (
    <figure className="flex h-full flex-col">
      <div className="overflow-hidden rounded-2xl border border-line-strong bg-surface">
        <img
          src={src}
          alt={alt}
          width={w}
          height={hgt}
          loading="lazy"
          decoding="async"
          className="block aspect-[7/6] w-full object-cover object-top"
        />
      </div>
      <figcaption className="mt-3 text-sm leading-6 text-muted">{caption}</figcaption>
    </figure>
  );
}

/** 调度看板：数字全部取自实测记录（本机 Qwen3-4B 调用统计、docs/compute.md 的基准测试） */
function Board() {
  const b = useLang().t.hybrid.dash;
  const reduce = useReducedMotion();
  const max = Math.max(...b.bench.flatMap((m) => [m.multi, m.single]));
  return (
    <figure className="flex h-full flex-col">
      <div className="flex flex-col gap-4 rounded-2xl border border-line-strong bg-surface p-3 sm:p-4 lg:aspect-[7/6] lg:justify-between">
        <dl className="grid grid-cols-2 gap-2">
          {b.stats.map((s) => (
            <div key={s.label} className="rounded-xl border border-line bg-canvas/60 p-3">
              <dt className="text-xs text-muted">{s.label}</dt>
              <dd className="mt-1 text-xl font-semibold text-fg tabular-nums">{s.value}</dd>
              <dd className="mt-0.5 text-[11px] text-faint tabular-nums">{s.sub}</dd>
            </div>
          ))}
        </dl>
        <div className="rounded-xl border border-line bg-canvas/60 p-3">
          <p className="text-xs text-muted">{b.benchTitle}</p>
          <ul className="mt-2 grid gap-3">
            {b.bench.map((m) => (
              <li key={m.name}>
                <p className="text-sm font-medium text-fg">{m.name}</p>
                {[m.multi, m.single].map((v, i) => (
                  <div
                    key={i}
                    className="mt-1.5 grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-[11px]"
                  >
                    <span className="text-faint">{b.benchCols[i]}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-raised">
                      <motion.span
                        className={cx(
                          'block h-full origin-left rounded-full',
                          i === 0 ? 'bg-accent' : 'bg-agent/60',
                        )}
                        style={{ width: `${(v / max) * 100}%` }}
                        initial={reduce ? false : { scaleX: 0 }}
                        whileInView={{ scaleX: 1 }}
                        viewport={{ once: true, amount: 0.6 }}
                        transition={{ type: 'spring', stiffness: 260, damping: 30 }}
                      />
                    </span>
                    <span className="text-right font-mono text-fg tabular-nums">
                      {v.toFixed(2)}
                    </span>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <figcaption className="mt-3 text-sm leading-6 text-muted">{b.caption}</figcaption>
    </figure>
  );
}

function SideCard({
  icon: Icon,
  title,
  tag,
  tagTone,
  desc,
  meta,
}: {
  icon: LucideIcon;
  title: string;
  tag: ReactNode;
  tagTone: 'local' | 'neutral';
  desc: string;
  meta: string;
}) {
  return (
    <SpotCard className="flex h-full flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-raised text-agent">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-medium text-fg">{title}</h3>
          <span
            className={cx(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
              tagTone === 'local' ? 'bg-success/15 text-success' : 'bg-accent/15 text-agent',
            )}
          >
            <Cpu className="size-3" />
            {tag}
          </span>
        </div>
        <p className="mt-2 text-sm leading-6 text-muted">{desc}</p>
        <p className="mt-3 font-mono text-[11px] leading-5 break-words text-faint">{meta}</p>
      </div>
    </SpotCard>
  );
}

export function Hybrid() {
  const h = useLang().t.hybrid;
  return (
    <section id="hybrid" className="relative scroll-mt-20 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <SectionHeading
          eyebrow={h.eyebrow}
          title={[{ text: h.titleA }, { text: h.titleB, gradient: true }]}
          desc={h.desc}
        />
        <Reveal className="mt-10 lg:mt-12">
          <Dispatch />
        </Reveal>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {h.routes.map((r, i) => {
            const Icon = ROUTE_ICONS[i] ?? Cpu;
            return (
              <Reveal key={i} delay={0.08 * i} className="h-full">
                <SpotCard className="flex h-full flex-col p-5 sm:p-6">
                  <div className="flex items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-raised text-agent">
                      <Icon className="size-4" />
                    </span>
                    <h3 className="font-medium text-fg">{r.title}</h3>
                  </div>
                  <p className="mt-3 font-mono text-[11px] leading-5 text-faint">{r.meta}</p>
                  <p className="mt-3 text-sm leading-6 text-muted">{r.desc}</p>
                  <ul className="mt-4 flex flex-wrap gap-1.5">
                    {r.items.map((it) => (
                      <li
                        key={it}
                        className="rounded-full border border-line bg-canvas/60 px-2.5 py-1 text-xs text-muted"
                      >
                        {it}
                      </li>
                    ))}
                  </ul>
                </SpotCard>
              </Reveal>
            );
          })}
        </div>
        {/* CPU 科研计算（#132）与组会录音本机 NPU 转写（#133）：转写只在本机、不回退云端 */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Reveal className="h-full">
            <SideCard
              icon={FlaskConical}
              title={h.science.title}
              tag={h.science.tag}
              tagTone="neutral"
              desc={h.science.desc}
              meta={h.science.meta}
            />
          </Reveal>
          <Reveal delay={0.08} className="h-full">
            <SideCard
              icon={Mic}
              title={h.transcribe.title}
              tag={h.transcribe.tag}
              tagTone="local"
              desc={h.transcribe.desc}
              meta={h.transcribe.meta}
            />
          </Reveal>
        </div>
        <div className="mt-10 grid gap-8 lg:grid-cols-2">
          <Reveal className="min-w-0">
            <h3 className="font-medium text-fg">{h.dash.title}</h3>
            <p className="mt-2 mb-4 text-sm leading-6 text-muted">{h.dash.desc}</p>
            <Board />
          </Reveal>
          <Reveal delay={0.08} className="min-w-0">
            <h3 className="font-medium text-fg">{h.pdf.title}</h3>
            <p className="mt-2 mb-4 text-sm leading-6 text-muted">{h.pdf.desc}</p>
            <Shot
              src={`${import.meta.env.BASE_URL}shots/pdf-translate.webp`}
              alt={h.pdf.alt}
              caption={h.pdf.caption}
              w={856}
              hgt={744}
            />
          </Reveal>
        </div>
        <Reveal className="mt-10">
          <p className="mx-auto max-w-3xl rounded-2xl border border-line bg-surface/60 px-5 py-4 text-center text-sm leading-6 text-muted">
            {h.note}
          </p>
        </Reveal>
      </div>
    </section>
  );
}
