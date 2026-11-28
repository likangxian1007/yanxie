import { ArrowRight, Clock, SearchX } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect } from 'react';
import { SECTION_ICONS } from '../components/Sidebar';
import { EASE, Link } from '../components/ui';
import { useLang } from '../i18n';
import { groupsOf, prefetch, type Section } from '../lib/content';
import { setPageMeta } from '../lib/seo';

export function SectionIndex({ section }: { section: Section }) {
  const { lang, t } = useLang();
  const groups = groupsOf(lang, section);
  const Icon = SECTION_ICONS[section];
  useEffect(() => {
    setPageMeta({
      title: `${t.sections[section]} · ${t.brand}${t.docs}`,
      description: t.sectionDesc[section],
      path: `/${section}`,
      lang,
      hasEn: true,
    });
    window.scrollTo({ top: 0 });
  }, [section, t, lang]);
  let n = 0;
  return (
    <div className="mx-auto w-full max-w-[1000px] px-5 pb-24 pt-10 sm:px-8 lg:pt-12">
      <span className="grid size-11 place-items-center rounded-xl border border-line bg-surface text-agent">
        <Icon className="size-5" />
      </span>
      <h1 className="mt-5 text-[30px] font-semibold tracking-tight sm:text-[36px]">
        {t.sections[section]}
      </h1>
      <p className="mt-3 max-w-[680px] text-[16px] leading-relaxed text-muted">
        {t.sectionDesc[section]}
      </p>
      <div className="mt-10 space-y-12">
        {groups.map((g) => (
          <section key={g.name}>
            <h2 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.08em] text-faint">
              {g.name}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {g.pages.map(({ meta }) => {
                const i = n++;
                return (
                  <motion.div
                    key={meta.slug}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, ease: EASE, delay: Math.min(i, 12) * 0.03 }}
                  >
                    <Link
                      to={`/${section}/${meta.slug}`}
                      onHover={() => prefetch(meta)}
                      className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 transition-[border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-line-strong"
                    >
                      <span className="flex items-start gap-2 text-[15.5px] font-semibold leading-snug text-fg">
                        <span className="flex-1">{meta.title}</span>
                        <ArrowRight className="mt-0.5 size-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />
                      </span>
                      {meta.description && (
                        <span className="mt-2 flex-1 text-[13.5px] leading-relaxed text-muted">
                          {meta.description}
                        </span>
                      )}
                      <span className="mt-4 inline-flex items-center gap-1.5 text-[12px] text-faint">
                        <Clock className="size-3.5" />
                        {t.readTime(meta.minutes)}
                      </span>
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export function NotFound() {
  const { t } = useLang();
  useEffect(() => {
    document.title = `${t.notFound} · ${t.brand}${t.docs}`;
  }, [t]);
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col items-center px-6 py-28 text-center">
      <span className="grid size-12 place-items-center rounded-xl border border-line bg-surface text-faint">
        <SearchX className="size-6" />
      </span>
      <h1 className="mt-5 text-[26px] font-semibold">{t.notFound}</h1>
      <p className="mt-2 text-[15px] text-muted">{t.notFoundDesc}</p>
      <Link
        to="/"
        className="mt-6 inline-flex min-h-10 items-center rounded-lg bg-fg px-4 text-[14px] font-medium text-canvas hover:opacity-85"
      >
        {t.backHome}
      </Link>
    </div>
  );
}
