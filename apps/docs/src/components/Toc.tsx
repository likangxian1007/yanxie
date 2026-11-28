import { ChevronDown, ListTree } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useLang } from '../i18n';
import type { PageMeta } from '../lib/content';
import { scrollToHash } from '../lib/router';
import { cx } from './ui';

type Heading = PageMeta['headings'][number];

/** 滚动时高亮当前小节：取最后一个越过视口上方 30% 的标题 */
function useActiveHeading(headings: Heading[], ready: boolean): string | null {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (!ready || !headings.length) return;
    const els = headings
      .map((h) => document.getElementById(h.id))
      .filter((e): e is HTMLElement => !!e);
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const line = window.innerHeight * 0.3;
        let cur: string | null = els[0]?.id ?? null;
        for (const el of els) if (el.getBoundingClientRect().top <= line) cur = el.id;
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4)
          cur = els[els.length - 1]?.id ?? cur;
        setActive(cur);
      });
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, [headings, ready]);
  return active;
}

function go(id: string) {
  window.history.replaceState(null, '', `#${encodeURIComponent(id)}`);
  scrollToHash(`#${id}`);
}

function TocList({
  headings,
  active,
  onPick,
}: {
  headings: Heading[];
  active: string | null;
  onPick?: () => void;
}) {
  return (
    <ul className="relative space-y-px border-l border-line">
      {headings.map((h) => {
        const on = active === h.id;
        return (
          <li key={h.id} className="relative">
            {on && (
              <motion.span
                layoutId="toc-active"
                className="absolute -left-px top-0 h-full w-[2px] rounded-full bg-accent"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
            <a
              href={`#${h.id}`}
              onClick={(e) => {
                e.preventDefault();
                go(h.id);
                onPick?.();
              }}
              className={cx(
                'block py-1 pr-2 text-[13px] leading-snug transition-colors',
                h.depth === 3 ? 'pl-6' : 'pl-3.5',
                on ? 'text-fg' : 'text-faint hover:text-muted',
              )}
            >
              {h.text}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function Toc({ headings, ready }: { headings: Heading[]; ready: boolean }) {
  const { t } = useLang();
  const active = useActiveHeading(headings, ready);
  if (headings.length < 2) return null;
  return (
    <nav
      aria-label={t.onThisPage}
      className="scrollbar-thin sticky top-14 hidden max-h-[calc(100dvh-3.5rem)] w-[232px] shrink-0 overflow-y-auto py-9 pl-2 pr-4 xl:block"
    >
      <p className="mb-3 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-faint">
        <ListTree className="size-3.5" />
        {t.onThisPage}
      </p>
      <TocList headings={headings} active={active} />
    </nav>
  );
}

/** 窄屏：文首可折叠的本页目录 */
export function InlineToc({ headings }: { headings: Heading[] }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  if (headings.length < 2) return null;
  return (
    <div className="mt-6 rounded-xl border border-line bg-surface xl:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-2 px-4 text-[13.5px] font-medium text-muted"
      >
        <ListTree className="size-4" />
        {t.onThisPage}
        <span className="ml-1 text-faint">{headings.filter((h) => h.depth === 2).length}</span>
        <ChevronDown className={cx('ml-auto size-4 transition-transform', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="px-3 pb-3">
              <TocList headings={headings} active={null} onPick={() => setOpen(false)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
