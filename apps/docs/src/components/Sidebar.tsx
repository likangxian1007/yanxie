import { BookOpen, Cpu, GraduationCap, History, LifeBuoy, Scale, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { useLang } from '../i18n';
import { groupsOf, prefetch } from '../lib/content';
import { NAV_SECTIONS, type NavSection } from './Header';
import { cx, EASE, Link } from './ui';

export const SECTION_ICONS = {
  guide: BookOpen,
  learn: GraduationCap,
  compare: Scale,
  engineering: Cpu,
  faq: LifeBuoy,
  changelog: History,
};

/** 某分区的分组目录 */
export function SectionNav({
  section,
  current,
  onNavigate,
  layoutGroup = 'side',
}: {
  section: string;
  current: string | null;
  onNavigate?: () => void;
  layoutGroup?: string;
}) {
  const { lang } = useLang();
  const groups = groupsOf(lang, section);
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <div key={g.name}>
          <p className="mb-1.5 px-3 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-faint">
            {g.name}
          </p>
          <ul className="space-y-px">
            {g.pages.map(({ meta }) => {
              const on = current === meta.slug;
              return (
                <li key={meta.slug} className="relative">
                  {on && (
                    <motion.span
                      layoutId={`${layoutGroup}-active`}
                      className="absolute inset-0 rounded-lg bg-raised"
                      transition={{ type: 'spring', stiffness: 500, damping: 42 }}
                    />
                  )}
                  <Link
                    to={`/${section}/${meta.slug}`}
                    onHover={() => prefetch(meta)}
                    onClick={onNavigate}
                    aria-current={on ? 'page' : undefined}
                    className={cx(
                      'relative flex min-h-9 items-center rounded-lg px-3 py-1.5 text-[13.5px] leading-snug transition-colors',
                      on ? 'font-medium text-fg' : 'text-muted hover:text-fg',
                    )}
                  >
                    {on && (
                      <span className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-accent" />
                    )}
                    {meta.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function Sidebar({ section, current }: { section: string; current: string | null }) {
  const ref = useRef<HTMLElement>(null);
  // 当前页滚进侧栏可视区
  useEffect(() => {
    const el = ref.current?.querySelector('[aria-current="page"]');
    if (el && 'scrollIntoView' in el) (el as HTMLElement).scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <aside
      ref={ref}
      className="scrollbar-thin sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-[264px] shrink-0 overflow-y-auto border-r border-line py-7 pl-3 pr-3 lg:block"
    >
      <SectionNav section={section} current={current} />
    </aside>
  );
}

/** 手机 / 平板抽屉：分区切换 + 当前分区目录 */
export function MobileDrawer({
  open,
  onClose,
  section,
  current,
}: {
  open: boolean;
  onClose: () => void;
  section: string | null;
  current: string | null;
}) {
  const { t } = useLang();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <motion.div
            className="absolute inset-0 bg-black/50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={t.menu}
            className="absolute inset-y-0 left-0 flex w-[86%] max-w-[340px] flex-col border-r border-line bg-canvas outline-none"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration: 0.32, ease: EASE }}
          >
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="text-[15px] font-semibold">
                {t.brand} <span className="font-normal text-faint">{t.docs}</span>
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label={t.close}
                className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-fg"
              >
                <X className="size-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 border-b border-line p-3">
              {NAV_SECTIONS.map((s: NavSection) => {
                const Icon = SECTION_ICONS[s];
                return (
                  <Link
                    key={s}
                    to={`/${s}`}
                    onClick={onClose}
                    className={cx(
                      'flex min-h-11 items-center gap-2 rounded-xl border px-3 text-[13.5px] transition-colors',
                      section === s
                        ? 'border-accent/50 bg-accent/10 text-fg'
                        : 'border-line text-muted hover:text-fg',
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    {t.sections[s]}
                  </Link>
                );
              })}
            </div>
            <div className="scrollbar-thin flex-1 overflow-y-auto px-2 py-5">
              {section && section !== 'changelog' && (
                <SectionNav
                  section={section}
                  current={current}
                  onNavigate={onClose}
                  layoutGroup="drawer"
                />
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
