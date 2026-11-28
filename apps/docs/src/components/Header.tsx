import { ArrowUpRight, Menu, Search as SearchIcon } from 'lucide-react';
import { motion, useScroll, useSpring } from 'motion/react';
import { useEffect, useState } from 'react';
import { useLang } from '../i18n';
import { cx, isApple, Kbd, LangToggle, Link, ThemeToggle } from './ui';

export const APP_URL = 'https://co.thinkloft.io/app/';
export const LANDING_URL = 'https://co.thinkloft.io/';
export const NAV_SECTIONS = [
  'guide',
  'learn',
  'compare',
  'engineering',
  'faq',
  'changelog',
] as const;
export type NavSection = (typeof NAV_SECTIONS)[number];

export function Header({
  active,
  onSearch,
  onMenu,
  showMenu,
}: {
  active: NavSection | null;
  onSearch: () => void;
  onMenu: () => void;
  showMenu: boolean;
}) {
  const { t } = useLang();
  const [scrolled, setScrolled] = useState(false);
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 220, damping: 40, restDelta: 0.001 });
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const apple = isApple();

  return (
    <header
      className={cx(
        'sticky top-0 z-40 border-b transition-[background-color,border-color] duration-300',
        scrolled
          ? 'border-line bg-canvas md:bg-canvas/85 md:backdrop-blur-xl'
          : 'border-transparent bg-canvas',
      )}
    >
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:px-5">
        {showMenu && (
          <button
            type="button"
            onClick={onMenu}
            aria-label={t.menu}
            className="-ml-1 inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-fg lg:hidden"
          >
            <Menu className="size-5" />
          </button>
        )}
        {/* Logo 和产品名回落地页；「使用说明」回说明站首页 */}
        <div className="flex min-h-10 shrink-0 items-center gap-2">
          <a
            href={LANDING_URL}
            title={t.backToSite}
            className="flex min-h-10 items-center gap-2 rounded-lg"
          >
            <img
              src={`${import.meta.env.BASE_URL}favicon.svg`}
              alt=""
              width={22}
              height={22}
              className="size-[22px]"
            />
            <span className="text-[15px] font-semibold tracking-tight text-fg">{t.brand}</span>
          </a>
          <Link
            to="/"
            className="hidden min-h-10 items-center rounded-lg pr-1 text-[15px] text-faint hover:text-fg sm:inline-flex"
          >
            {t.docs}
          </Link>
        </div>

        <nav aria-label={t.docs} className="ml-4 hidden items-center gap-0.5 md:flex">
          {NAV_SECTIONS.map((s) => (
            <Link
              key={s}
              to={`/${s}`}
              aria-current={active === s ? 'page' : undefined}
              className={cx(
                'relative rounded-lg px-3 py-2 text-[13.5px] transition-colors hover:text-fg',
                active === s ? 'text-fg' : 'text-muted',
              )}
            >
              {t.sections[s]}
              {active === s && (
                <motion.span
                  layoutId="nav-underline"
                  className="absolute inset-x-3 -bottom-[9px] h-[2px] rounded-full bg-accent"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={onSearch}
            aria-label={t.search}
            className="hidden h-9 w-56 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-faint transition-colors hover:border-line-strong hover:text-muted lg:flex xl:w-64"
          >
            <SearchIcon className="size-4" />
            <span className="flex-1 text-left">{t.search}</span>
            <Kbd>{apple ? '⌘' : 'Ctrl'}</Kbd>
            <Kbd>K</Kbd>
          </button>
          <button
            type="button"
            onClick={onSearch}
            aria-label={t.search}
            className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-fg lg:hidden"
          >
            <SearchIcon className="size-[18px]" />
          </button>
          <LangToggle />
          <ThemeToggle />
          <a
            href={APP_URL}
            className="ml-1 hidden h-9 items-center gap-1 rounded-lg bg-fg px-3 text-[13px] font-medium text-canvas transition-opacity hover:opacity-85 sm:inline-flex"
          >
            {t.openApp}
            <ArrowUpRight className="size-3.5" />
          </a>
        </div>
      </div>
      <motion.div
        aria-hidden
        className="absolute inset-x-0 -bottom-px h-[2px] origin-left bg-accent"
        style={{ scaleX: progress }}
      />
    </header>
  );
}
