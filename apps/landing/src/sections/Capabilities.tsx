import {
  ArrowUpRight,
  BookMarked,
  BookOpenText,
  Boxes,
  CircleGauge,
  Compass,
  FileCheck2,
  GitFork,
  Gauge,
  ListChecks,
  ListTree,
  MessageSquareQuote,
  Network,
  ScrollText,
  Search,
  ShieldBan,
  Sparkles,
  Target,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { type ReactNode } from 'react';

import { cx, Reveal, SectionHeading, SpotCard } from '../components/fx';
import { useLang, type Lang } from '../i18n';
import { DOCS_URL } from '../links';

/**
 * 「更多能力」：围绕协调者主线的配套能力（协作台细节、研究、执行、上手）。
 * 只是辅助材料，放在功能 Bento 之后，不抢首屏与对比区块。
 * 每张卡链到使用说明站对应页面（英文加 ?lang=en）。只用 opacity / translate 的 Reveal，不用模糊与指针特效。
 */

/** 协作台 8 项的图标，按 t.caps.collab.items 下标对应 */
const COLLAB_ICONS: LucideIcon[] = [
  Target,
  Users,
  ShieldBan,
  MessageSquareQuote,
  ListChecks,
  GitFork,
  CircleGauge,
  Gauge,
];

/** 三组卡片的图标与说明页路径，按 t.caps.groups[g].items 下标对应 */
const GROUPS: { icon: LucideIcon; doc: string }[][] = [
  [
    { icon: Search, doc: 'guide/threads' },
    { icon: BookMarked, doc: 'guide/press' },
    { icon: FileCheck2, doc: 'guide/results' },
  ],
  [
    { icon: Network, doc: 'guide/subagents' },
    { icon: Sparkles, doc: 'guide/skill-library' },
    { icon: Boxes, doc: 'guide/notebooks' },
    { icon: ListTree, doc: 'guide/side-panel' },
  ],
  [
    { icon: Compass, doc: 'guide/press' },
    { icon: BookOpenText, doc: '' },
    { icon: ScrollText, doc: 'compare' },
  ],
];

function docHref(path: string, lang: Lang) {
  return `${DOCS_URL}${path}${lang === 'en' ? '?lang=en' : ''}`;
}

function DocLink({
  href,
  label,
  topic,
  className,
}: {
  href: string;
  label: string;
  topic: string;
  className?: string;
}) {
  return (
    <a
      href={href}
      aria-label={`${label} · ${topic}`}
      className={cx(
        'inline-flex min-h-8 items-center gap-1 text-xs font-medium text-muted transition-colors hover:text-fg',
        className,
      )}
    >
      {label}
      <ArrowUpRight className="size-3.5" />
    </a>
  );
}

/** 条目格子：sm 两列时奇数个的最后一格跨两列，避免发丝网格里露出空格 */
function cellSpan(i: number, n: number) {
  return n % 2 === 1 && i === n - 1 ? 'sm:col-span-2 lg:col-span-1' : '';
}

const LG_COLS: Record<number, string> = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' };

/**
 * 一条「能力带」：左侧是组名，右侧是发丝分隔的条目网格。
 * 用 gap-px + 底色画发丝线（单一材质，不套卡片）。
 */
function Band({ head, n, children }: { head: ReactNode; n: number; children: ReactNode }) {
  return (
    <Reveal>
      <SpotCard className="rounded-2xl">
        <div className="grid gap-px bg-line lg:grid-cols-[13rem_minmax(0,1fr)]">
          <div className="flex flex-col bg-surface p-4 sm:p-5">{head}</div>
          <ul
            className={cx(
              'grid grid-cols-1 gap-px bg-line sm:grid-cols-2',
              LG_COLS[n] ?? 'lg:grid-cols-4',
            )}
          >
            {children}
          </ul>
        </div>
      </SpotCard>
    </Reveal>
  );
}

export function Capabilities() {
  const { t, lang } = useLang();
  const c = t.caps;
  const collab = c.collab.items;
  return (
    <section
      id="capabilities"
      className="relative mx-auto max-w-6xl scroll-mt-20 px-5 pt-2 pb-16 sm:px-8 sm:pt-4 sm:pb-24"
    >
      <SectionHeading
        eyebrow={c.eyebrow}
        title={[{ text: c.titleA }, { text: c.titleB, gradient: true, br: true }]}
        desc={c.desc}
      />

      <div className="mt-10 flex flex-col gap-3">
        <Band
          n={4}
          head={
            <>
              <span className="text-xs font-medium text-agent">{c.collab.tag}</span>
              <h3 className="mt-1.5 text-[17px] leading-snug font-semibold tracking-tight text-balance text-fg">
                {/* 按「、」/「, 」分成不可断的短语，避免窄栏里词中间断行（不用后行断言：旧版 iOS 微信不支持） */}
                {c.collab.title
                  .replace(/(、|, )/gu, '$1\n')
                  .split('\n')
                  .map((part, i) => (
                    <span key={i} className="inline-block">
                      {part}
                    </span>
                  ))}
              </h3>
              <p className="mt-2 text-[13px] leading-6 text-muted">{c.collab.desc}</p>
              <DocLink
                href={docHref('guide/threads', lang)}
                label={c.docs}
                topic={c.collab.tag}
                className="mt-auto pt-2"
              />
            </>
          }
        >
          {collab.map((it, i) => {
            const Icon = COLLAB_ICONS[i] ?? Target;
            return (
              <li key={i} className="bg-surface p-4">
                <div className="flex items-center gap-2 text-[15px] font-medium text-fg">
                  <Icon className="size-4 shrink-0 text-agent" aria-hidden />
                  {it.title}
                </div>
                <p className="mt-1.5 text-[13px] leading-5 text-muted">{it.desc}</p>
              </li>
            );
          })}
        </Band>

        {c.groups.map((g, gi) => (
          <Band
            key={gi}
            n={g.items.length}
            head={
              <>
                <h3 className="text-[17px] font-semibold tracking-tight text-fg">{g.name}</h3>
                <p className="mt-1 text-[13px] text-faint">{g.line}</p>
              </>
            }
          >
            {g.items.map((it, i) => {
              const meta = GROUPS[gi]?.[i];
              const Icon = meta?.icon ?? Sparkles;
              return (
                // 多列时用 subgrid 让同一排的标题 / 标注 / 正文 / 链接各自对齐（标注折行时正文不再错位）
                <li
                  key={i}
                  className={cx(
                    'flex flex-col bg-surface p-4 sm:row-span-4 sm:grid sm:grid-rows-subgrid sm:gap-y-0 sm:p-5',
                    cellSpan(i, g.items.length),
                  )}
                >
                  <div className="flex items-center gap-2 text-[15px] font-medium text-fg">
                    <Icon className="size-4 shrink-0 text-agent" aria-hidden />
                    <h4>{it.title}</h4>
                  </div>
                  <p className="mt-1 font-mono text-[11px] leading-4 break-words text-faint">
                    {it.meta}
                  </p>
                  <p className="mt-2.5 text-[13px] leading-6 text-muted">{it.desc}</p>
                  <DocLink
                    href={docHref(meta?.doc ?? '', lang)}
                    label={c.docs}
                    topic={it.title}
                    className="mt-auto pt-1.5"
                  />
                </li>
              );
            })}
          </Band>
        ))}
      </div>
    </section>
  );
}
