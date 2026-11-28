import {
  ArrowRight,
  CornerDownLeft,
  FileText,
  Hash,
  Loader2,
  Search as SearchIcon,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../i18n';
import { navigate, href } from '../lib/router';
import { search, type SearchEntry, type SearchHit } from '../lib/search';
import { cx, EASE } from './ui';

let indexPromise: Promise<SearchEntry[]> | null = null;
export function loadIndex(): Promise<SearchEntry[]> {
  indexPromise ??= import('virtual:docs-search').then((m) => m.default);
  return indexPromise;
}

/** ⌘K / Ctrl K / `/` 打开搜索 */
export function useSearchHotkey(open: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName));
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        open();
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        open();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { lang, t } = useLang();
  const [q, setQ] = useState('');
  const [index, setIndex] = useState<SearchEntry[] | null>(null);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    void loadIndex().then(setIndex);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setTimeout(() => input.current?.focus(), 10);
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // 当前语言；英文缺页时把中文页也算进来
  const pool = useMemo(() => {
    if (!index) return [];
    if (lang === 'zh') return index.filter((e) => e.lang === 'zh');
    const en = new Set(index.filter((e) => e.lang === 'en').map((e) => `${e.section}/${e.slug}`));
    return index.filter((e) => e.lang === 'en' || !en.has(`${e.section}/${e.slug}`));
  }, [index, lang]);
  const hits: SearchHit[] = useMemo(() => search(pool, q), [pool, q]);

  const go = (h: SearchHit) => {
    onClose();
    setQ('');
    navigate(
      href(
        `/${h.entry.section}/${h.entry.slug}${h.entry.headingId ? `#${h.entry.headingId}` : ''}`,
      ),
    );
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel((s) => Math.min(hits.length - 1, s + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === 'Enter' && hits[sel]) {
      e.preventDefault();
      go(hits[sel]!);
    } else if (e.key === 'Tab') {
      // 焦点留在对话框里
      e.preventDefault();
      input.current?.focus();
    }
  };

  useEffect(() => {
    list.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60]" onKeyDown={onKey}>
          <motion.div
            className="absolute inset-0 bg-black/55"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t.search}
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.22, ease: EASE }}
            className="absolute inset-0 flex flex-col overflow-hidden bg-canvas sm:inset-x-4 sm:bottom-auto sm:top-[10vh] sm:mx-auto sm:max-h-[72vh] sm:max-w-[680px] sm:rounded-2xl sm:border sm:border-line-strong sm:shadow-2xl"
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <SearchIcon className="size-[18px] shrink-0 text-faint" />
              <input
                ref={input}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setSel(0);
                }}
                placeholder={t.searchHint}
                aria-label={t.search}
                className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint"
                autoFocus
              />
              {!index && <Loader2 className="size-4 animate-spin text-faint" />}
              <button
                type="button"
                onClick={onClose}
                aria-label={t.close}
                className="inline-flex size-9 items-center justify-center rounded-lg text-faint hover:bg-raised hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-2">
              {!q.trim() ? (
                <div className="p-2">
                  <p className="mb-2 px-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-faint">
                    {t.popular}
                  </p>
                  <ul>
                    {t.popularLinks.map(([label, to]) => (
                      <li key={to}>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            navigate(href(to));
                          }}
                          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] text-muted hover:bg-raised hover:text-fg"
                        >
                          <ArrowRight className="size-4 text-faint" />
                          {label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : hits.length === 0 && index ? (
                <p className="px-4 py-10 text-center text-[14px] text-muted">{t.searchEmpty}</p>
              ) : (
                <>
                  <p className="px-3 pb-1 pt-1 text-[12px] text-faint" aria-live="polite">
                    {t.searchResults(hits.length)}
                  </p>
                  <ul ref={list} role="listbox" aria-label={t.search}>
                    {hits.map((h, i) => (
                      <li
                        key={`${h.entry.lang}/${h.entry.section}/${h.entry.slug}#${h.entry.headingId ?? ''}`}
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={i === sel}
                          data-idx={i}
                          onMouseMove={() => setSel(i)}
                          onClick={() => go(h)}
                          className={cx(
                            'flex w-full gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                            i === sel ? 'bg-raised' : 'hover:bg-raised/60',
                          )}
                        >
                          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border border-line bg-surface text-faint">
                            {h.entry.headingId ? (
                              <Hash className="size-3.5" />
                            ) : (
                              <FileText className="size-3.5" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-medium text-fg">
                              {h.entry.heading ?? h.entry.pageTitle}
                            </span>
                            <span className="block truncate text-[12px] text-faint">
                              {t.sections[h.entry.section as 'guide']} · {h.entry.pageTitle}
                            </span>
                            <span
                              className="mt-1 line-clamp-2 block text-[13px] leading-relaxed text-muted"
                              dangerouslySetInnerHTML={{ __html: h.snippet }}
                            />
                          </span>
                          {i === sel && (
                            <CornerDownLeft className="mt-1 size-4 shrink-0 text-faint" />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <div className="hidden border-t border-line px-4 py-2 text-[12px] text-faint sm:block">
              {t.searchNav}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
