import { RefreshCw, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { cx, EASE } from '../components/ui';
import { useLang, type Lang } from '../i18n';
import { useChangelog, type ChangelogEntry, type ChangelogStatus } from '../lib/changelog';
import { renderMarkdown, sanitizeHtml } from '../lib/markdown';
import { formatDate } from './Article';

const TAG_STYLE: Record<string, string> = {
  feature: 'border-accent/35 bg-accent/10 text-agent',
  improve: 'border-success/35 bg-success/10 text-success',
  fix: 'border-warning/40 bg-warning/10 text-warning',
};

export function relativeDay(iso: string, lang: Lang, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (lang === 'zh') return diff <= 0 ? '今天' : diff === 1 ? '昨天' : `${diff} 天前`;
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : `${diff} days ago`;
}

export function StatusPill({ status }: { status: ChangelogStatus }) {
  const { t } = useLang();
  const label = status === 'live' ? t.live : status === 'polling' ? t.polling : t.connecting;
  return (
    <span
      className={cx(
        'inline-flex h-7 items-center gap-2 rounded-full border px-2.5 text-[12px] font-medium',
        status === 'live' ? 'border-success/40 text-success' : 'border-line-strong text-muted',
      )}
    >
      <span className="relative flex size-2">
        {status === 'live' && (
          <span className="absolute inset-0 animate-pulse-ring rounded-full bg-success" />
        )}
        <span
          className={cx(
            'relative size-2 rounded-full',
            status === 'live' ? 'bg-success' : status === 'polling' ? 'bg-warning' : 'bg-faint',
          )}
        />
      </span>
      {label}
    </span>
  );
}

function EntryBody({ body }: { body: string }) {
  const { t } = useLang();
  const html = useMemo(
    () => sanitizeHtml(renderMarkdown(body, { untrusted: true, copyLabel: t.copy })),
    [body, t.copy],
  );
  if (!body.trim()) return null;
  return <div className="prose prose-sm mt-3" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function EntryCard({
  e,
  fresh,
  compact,
}: {
  e: ChangelogEntry;
  fresh: boolean;
  compact?: boolean;
}) {
  const { lang, t } = useLang();
  return (
    <motion.li
      layout
      initial={fresh ? { opacity: 0, y: -12, scale: 0.98 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.45, ease: EASE }}
      className="relative grid gap-x-8 gap-y-2 sm:grid-cols-[148px_1fr]"
    >
      <div className="flex items-center gap-2 sm:block">
        <time dateTime={e.publishedAt} className="block text-[13px] font-medium text-fg">
          {formatDate(e.publishedAt, lang)}
        </time>
        <span className="text-[12px] text-faint sm:mt-0.5 sm:block">
          {relativeDay(e.publishedAt, lang)}
        </span>
        <span className="ml-auto inline-flex rounded-md border border-line-strong bg-surface px-1.5 py-px font-mono text-[11.5px] text-muted sm:ml-0 sm:mt-2">
          {e.version}
        </span>
      </div>
      <div
        className={cx(
          'relative rounded-2xl border bg-surface p-4 transition-colors sm:p-5',
          fresh ? 'border-accent/60' : 'border-line',
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          {fresh && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-medium text-white">
              <Sparkles className="size-3" />
              {t.justNow}
            </span>
          )}
          {e.tags.map((tag) => (
            <span
              key={tag}
              className={cx(
                'rounded-full border px-2 py-0.5 text-[11.5px] font-medium',
                TAG_STYLE[tag] ?? 'border-line text-muted',
              )}
            >
              {t.tags[tag] ?? tag}
            </span>
          ))}
        </div>
        <h3 className="mt-2 text-[16.5px] font-semibold leading-snug text-fg">{e.title}</h3>
        {!compact && <EntryBody body={e.body} />}
      </div>
    </motion.li>
  );
}

export function Changelog() {
  const { t } = useLang();
  const { entries, status, error, fresh, refresh } = useChangelog();
  const [tag, setTag] = useState<string>('all');
  useEffect(() => {
    document.title = `${t.changelogTitle} · ${t.brand}${t.docs}`;
  }, [t]);
  const shown = (entries ?? []).filter((e) => tag === 'all' || e.tags.includes(tag as 'fix'));

  return (
    <div className="mx-auto w-full max-w-[920px] px-5 pb-24 pt-10 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[30px] font-semibold tracking-tight sm:text-[36px]">
            {t.changelogTitle}
          </h1>
          <p className="mt-3 max-w-[640px] text-[15.5px] leading-relaxed text-muted">
            {t.changelogLead}
          </p>
        </div>
        <StatusPill status={status} />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {['all', 'feature', 'improve', 'fix'].map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTag(k)}
            aria-pressed={tag === k}
            className={cx(
              'min-h-9 rounded-full border px-3.5 text-[13px] transition-colors',
              tag === k ? 'border-fg bg-fg text-canvas' : 'border-line text-muted hover:text-fg',
            )}
          >
            {k === 'all' ? t.tagAll : t.tags[k]}
          </button>
        ))}
        <span className="ml-auto text-[12.5px] text-faint">
          {status === 'live' ? t.liveHint : status === 'polling' ? t.pollHint : ''}
        </span>
      </div>
      <p className="mt-3 text-[12.5px] text-faint">{t.subscribeHint}</p>

      <div className="mt-10">
        {entries === null && !error ? (
          <ul className="space-y-6" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <li key={i} className="grid gap-4 sm:grid-cols-[148px_1fr]">
                <div className="h-4 w-24 animate-pulse rounded bg-raised" />
                <div className="h-28 animate-pulse rounded-2xl bg-raised" />
              </li>
            ))}
          </ul>
        ) : entries === null && error ? (
          <div className="rounded-2xl border border-line bg-surface p-8 text-center">
            <p className="text-[14px] text-muted">{t.changelogError}</p>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-line-strong px-4 text-[13.5px] hover:bg-raised"
            >
              <RefreshCw className="size-4" />
              {t.retry}
            </button>
          </div>
        ) : shown.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong p-10 text-center text-[14px] text-muted">
            {t.changelogEmpty}
          </p>
        ) : (
          <ul className="relative space-y-8 sm:before:absolute sm:before:bottom-2 sm:before:left-[164px] sm:before:top-2 sm:before:w-px sm:before:bg-line">
            <AnimatePresence initial={false}>
              {shown.map((e) => (
                <EntryCard key={e.id} e={e} fresh={fresh.has(e.id)} />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </div>
  );
}
