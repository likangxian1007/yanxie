import { useEffect, useState } from 'react';

import { Reveal, SectionHeading, SpotCard } from '../components/fx';
import { fmt, useLang } from '../i18n';
import { APP_URL } from '../links';

/**
 * 「真实成果」：课题组公开并由平台上了精选的成果卡（GET /api/v1/public/results，免登录）。
 * 没有数据或请求失败时整个板块不渲染——不放示例、不放占位。
 * 卡片版式（任务名 → 引号里的原始指令 → 带文件名的窗口框主图 → 「图 N｜」图注 → 一行等宽运行信息）
 * 参考 tsingyuai/scientify（MIT）；图片与文字全部来自研协用户自己发布的成果。
 */
export interface LandingResult {
  slug: string;
  title: string;
  prompt: string;
  caption: string;
  meta: { software?: string; scale?: string; duration?: string; keyNumbers?: string };
  figure: number | null;
  attachments: { index: number; name: string }[];
  projectName: string;
  checked: boolean;
}

export const RESULTS_ENDPOINT = `${APP_URL}api/v1/public/results`;

function isResult(x: unknown): x is LandingResult {
  if (!x || typeof x !== 'object') return false;
  const r = x as Partial<LandingResult>;
  return (
    typeof r.slug === 'string' &&
    /^[A-Za-z0-9_-]{6,32}$/u.test(r.slug) &&
    typeof r.title === 'string' &&
    Array.isArray(r.attachments)
  );
}

/** 取精选成果；任何异常都当作没有 */
export async function fetchFeatured(signal?: AbortSignal): Promise<LandingResult[]> {
  try {
    const res = await fetch(RESULTS_ENDPOINT, { signal, credentials: 'omit' });
    if (!res.ok) return [];
    const body: unknown = await res.json();
    return Array.isArray(body) ? body.filter(isResult).slice(0, 6) : [];
  } catch {
    return [];
  }
}

function ResultCard({ r, n }: { r: LandingResult; n: number }) {
  const { t } = useLang();
  const s = t.results;
  const fig = r.figure === null ? null : r.attachments.find((a) => a.index === r.figure);
  const meta = [r.meta.software, r.meta.scale, r.meta.duration, r.meta.keyNumbers].filter(
    (x): x is string => Boolean(x && x.trim()),
  );
  return (
    <SpotCard className="flex h-full flex-col p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3 text-xs text-faint">
        <span className="truncate">{fmt(s.from, { name: r.projectName })}</span>
        {r.checked && <span className="shrink-0 text-agent">{s.checked}</span>}
      </div>
      <h3 className="mt-3 text-lg font-semibold tracking-tight text-fg">{r.title}</h3>
      {r.prompt && <p className="mt-2 line-clamp-3 text-sm leading-6 text-muted">“{r.prompt}”</p>}
      <figure className="mt-5 overflow-hidden rounded-2xl border border-line-strong bg-raised shadow-[0_30px_80px_-30px_rgb(var(--c-shadow)/0.85)]">
        <div className="flex h-8 items-center gap-1.5 border-b border-line px-3">
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="size-2 rounded-full bg-line-strong" />
          <span className="ml-2 min-w-0 flex-1 truncate rounded-md bg-surface px-2 py-0.5 text-center font-mono text-[10px] text-faint">
            {fig?.name ?? r.title}
          </span>
        </div>
        {fig && (
          <div className="grid aspect-[4/3] place-items-center bg-white p-2">
            <img
              src={`${APP_URL}api/v1/public/results/${r.slug}/files/${fig.index}`}
              alt={fmt(s.alt, { title: r.title })}
              loading="lazy"
              decoding="async"
              className="size-full object-contain"
            />
          </div>
        )}
      </figure>
      {r.caption && (
        <p className="mt-4 line-clamp-4 text-sm leading-6 text-muted">
          <span className="font-medium text-fg">{fmt(s.figure, { n: String(n) })}</span>
          {r.caption}
        </p>
      )}
      <div className="mt-auto pt-4">
        {meta.length > 0 && (
          <p className="font-mono text-[11px] leading-5 break-words text-faint">
            {meta.join(' · ')}
          </p>
        )}
        <a
          href={`${APP_URL}r/${r.slug}`}
          className="mt-3 inline-flex text-sm font-medium text-fg underline-offset-4 hover:underline"
        >
          {s.open} →
        </a>
      </div>
    </SpotCard>
  );
}

export function Results({ initial }: { initial?: LandingResult[] } = {}) {
  const { t } = useLang();
  const s = t.results;
  const [items, setItems] = useState<LandingResult[]>(initial ?? []);

  useEffect(() => {
    if (initial) return;
    const ctrl = new AbortController();
    void fetchFeatured(ctrl.signal).then((list) => {
      if (!ctrl.signal.aborted) setItems(list);
    });
    return () => ctrl.abort();
  }, [initial]);

  if (items.length === 0) return null;

  return (
    <section id="results" className="relative scroll-mt-20 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <SectionHeading
          eyebrow={s.eyebrow}
          title={[{ text: s.titleA }, { text: s.titleB, gradient: true }]}
          desc={s.desc}
        />
        {/* 手机横向滑动；桌面每行三张，不满三张时居中 */}
        <div className="-mx-5 mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:justify-center lg:overflow-visible lg:px-0 lg:pb-0">
          {items.map((r, i) => (
            <Reveal
              key={r.slug}
              delay={0.08 * i}
              className="w-[85%] shrink-0 snap-center sm:w-[60%] lg:w-[calc((100%-2rem)/3)]"
            >
              <ResultCard r={r} n={i + 1} />
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
