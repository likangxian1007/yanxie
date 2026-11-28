import { ArrowRight, ArrowUpRight, Search as SearchIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect } from 'react';
import { APP_URL, NAV_SECTIONS } from '../components/Header';
import { SECTION_ICONS } from '../components/Sidebar';
import { cx, EASE, isApple, Kbd, Link } from '../components/ui';
import { DIAGRAMS } from '../diagrams';
import { useLang } from '../i18n';
import { useChangelog } from '../lib/changelog';
import { pagesOf, prefetch } from '../lib/content';
import { setPageMeta } from '../lib/seo';
import { EntryCard, StatusPill } from './Changelog';

const fade = (i: number) => ({
  initial: { opacity: 0, y: 10 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-40px' },
  transition: { duration: 0.5, ease: EASE, delay: Math.min(i, 8) * 0.05 },
});

export function Home({ onSearch }: { onSearch: () => void }) {
  const { lang, t } = useLang();
  const { entries, status, fresh } = useChangelog();
  useEffect(() => {
    setPageMeta({
      title: `${t.heroTitle} · ${t.sections.guide} · ${t.sections.learn} · ${t.sections.changelog}`,
      description: t.metaDescription,
      path: '/',
      lang,
      hasEn: true,
    });
  }, [t, lang]);
  const Hero = DIAGRAMS['coordinator-dispatch'];
  const counts: Record<string, number> = {
    guide: pagesOf(lang, 'guide').length,
    learn: pagesOf(lang, 'learn').length,
    compare: pagesOf(lang, 'compare').length,
    engineering: pagesOf(lang, 'engineering').length,
    faq: pagesOf(lang, 'faq').length,
    changelog: entries?.length ?? 0,
  };
  const route = pagesOf(lang, 'engineering').slice(0, 8);

  return (
    <div className="w-full">
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="bg-grid mask-radial pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid max-w-[1240px] items-center gap-10 px-5 pb-14 pt-12 sm:px-8 lg:grid-cols-[1fr_minmax(0,560px)] lg:gap-14 lg:pb-20 lg:pt-20">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE }}
          >
            <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-[12.5px] text-muted">
              <span className="size-1.5 rounded-full bg-accent" />
              {t.brand} · {t.docs}
            </p>
            <h1 className="mt-5 text-[34px] font-semibold leading-[1.12] tracking-tight sm:text-[46px]">
              {t.heroTitle}
            </h1>
            <p className="mt-4 max-w-[560px] text-[16px] leading-relaxed text-muted sm:text-[17px]">
              {t.heroLead}
            </p>
            <button
              type="button"
              onClick={onSearch}
              className="mt-7 flex h-12 w-full max-w-[520px] items-center gap-3 rounded-xl border border-line-strong bg-surface px-4 text-left text-[14.5px] text-faint shadow-sm transition-colors hover:border-accent/60 hover:text-muted"
            >
              <SearchIcon className="size-[18px]" />
              <span className="flex-1 truncate">{t.searchHint}</span>
              <span className="hidden items-center gap-1 sm:flex">
                <Kbd>{isApple() ? '⌘' : 'Ctrl'}</Kbd>
                <Kbd>K</Kbd>
              </span>
            </button>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] text-faint">{t.popular}</span>
              {t.popularLinks.map(([label, to]) => (
                <Link
                  key={to}
                  to={to}
                  className="inline-flex min-h-8 items-center rounded-full border border-line px-3 text-[12.5px] text-muted transition-colors hover:border-line-strong hover:text-fg"
                >
                  {label}
                </Link>
              ))}
            </div>
          </motion.div>
          {Hero && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
              className="min-w-0"
            >
              <Hero />
            </motion.div>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        {/* 四个分区 */}
        <section className="grid gap-3 py-12 sm:grid-cols-2 lg:grid-cols-3">
          {NAV_SECTIONS.map((s, i) => {
            const Icon = SECTION_ICONS[s];
            return (
              <motion.div key={s} {...fade(i)}>
                <Link
                  to={`/${s}`}
                  className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 transition-[border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-line-strong"
                >
                  <span className="grid size-10 place-items-center rounded-xl border border-line bg-canvas text-agent">
                    <Icon className="size-5" />
                  </span>
                  <span className="mt-4 flex items-center gap-2 text-[16px] font-semibold text-fg">
                    {t.sections[s]}
                    <ArrowRight className="size-4 -translate-x-1 text-faint opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
                  </span>
                  <span className="mt-1.5 flex-1 text-[13.5px] leading-relaxed text-muted">
                    {t.sectionDesc[s]}
                  </span>
                  <span className="mt-4 text-[12px] text-faint">{t.pages(counts[s] ?? 0)}</span>
                </Link>
              </motion.div>
            );
          })}
        </section>

        <section className="grid gap-10 border-t border-line py-14 lg:grid-cols-2 lg:gap-14">
          {/* 工程设计导读 */}
          <div>
            <h2 className="text-[22px] font-semibold tracking-tight">{t.readingPath}</h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{t.readingLead}</p>
            <ol className="relative mt-7 space-y-1 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-px before:bg-line">
              {route.map(({ meta }, i) => (
                <motion.li key={meta.slug} {...fade(i)} className="relative">
                  <Link
                    to={`/engineering/${meta.slug}`}
                    onHover={() => prefetch(meta)}
                    className="group flex gap-4 rounded-xl p-2 pr-3 transition-colors hover:bg-surface"
                  >
                    <span className="relative grid size-[30px] shrink-0 place-items-center rounded-full border border-line-strong bg-canvas font-mono text-[12px] text-muted transition-colors group-hover:border-accent group-hover:text-agent">
                      {i + 1}
                    </span>
                    <span className="min-w-0 pt-0.5">
                      <span className="block text-[14.5px] font-medium text-fg">{meta.title}</span>
                      {meta.description && (
                        <span className="mt-0.5 line-clamp-2 block text-[13px] leading-relaxed text-muted">
                          {meta.description}
                        </span>
                      )}
                    </span>
                  </Link>
                </motion.li>
              ))}
            </ol>
          </div>

          {/* 实时更新日志 */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[22px] font-semibold tracking-tight">{t.liveChangelog}</h2>
              <StatusPill status={status} />
              <Link
                to="/changelog"
                className="ml-auto inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg"
              >
                {t.viewAll}
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
              {t.sectionDesc.changelog}
            </p>
            <ul className="mt-7 space-y-5">
              {(entries ?? []).slice(0, 3).map((e) => (
                <EntryCard key={e.id} e={e} fresh={fresh.has(e.id)} compact />
              ))}
              {entries === null &&
                [0, 1].map((i) => (
                  <li key={i} className="h-24 animate-pulse rounded-2xl bg-raised" />
                ))}
              {entries?.length === 0 && (
                <li className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-[14px] text-muted">
                  {t.changelogEmpty}
                </li>
              )}
            </ul>
          </div>
        </section>
      </div>
      <Footer />
    </div>
  );
}

export function Footer() {
  const { t } = useLang();
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-3 px-5 py-8 text-[13px] text-faint sm:flex-row sm:items-center sm:px-8">
        <span className="flex-1">{t.footer}</span>
        <a href="https://co.thinkloft.io/" className={cx('hover:text-fg')}>
          co.thinkloft.io
        </a>
        <a href={APP_URL} className="inline-flex items-center gap-1 hover:text-fg">
          {t.openApp}
          <ArrowUpRight className="size-3.5" />
        </a>
      </div>
    </footer>
  );
}
