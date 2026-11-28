import { ArrowLeft, ArrowRight, Clock, MessageCircleQuestion, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lightbox, useLightbox } from '../components/Lightbox';
import { Toc, InlineToc } from '../components/Toc';
import { cx, EASE, Link } from '../components/ui';
import { DIAGRAMS } from '../diagrams';
import { useLang } from '../i18n';
import { hasEnglish, loadBody, pagesOf, prefetch, type ResolvedPage } from '../lib/content';
import { renderMarkdown } from '../lib/markdown';
import { scrollToHash } from '../lib/router';
import { setPageMeta } from '../lib/seo';
import SHOT_SIZES from '../shots.json';

function DiagramMissing({ name }: { name: string }) {
  return (
    <div className="grid h-40 place-items-center rounded-2xl border border-dashed border-line-strong text-[13px] text-faint">
      {name}
    </div>
  );
}

/** 复制按钮（事件委托） */
function useCopyButtons(root: React.RefObject<HTMLElement | null>, copied: string, copy: string) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest('.copy-btn');
      if (!btn) return;
      const code = btn.closest('.code-block')?.querySelector('pre')?.textContent ?? '';
      void navigator.clipboard?.writeText(code).then(() => {
        const label = btn.querySelector('span');
        if (!label) return;
        label.textContent = copied;
        btn.classList.add('copied');
        setTimeout(() => {
          label.textContent = copy;
          btn.classList.remove('copied');
        }, 1400);
      });
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [root, copied, copy]);
}

export function formatDate(iso: string, lang: 'zh' | 'en'): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return lang === 'zh'
    ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
    : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function Article({ page, hash }: { page: ResolvedPage; hash: string }) {
  const { lang, t } = useLang();
  const { meta, fallback } = page;
  // 正文按「页 + 语言」缓存；切页时旧正文自动失效，不必在 effect 里先清空
  const pageKey = `${meta.lang}/${meta.section}/${meta.slug}/${t.copy}`;
  const [rendered, setRendered] = useState<{ key: string; html: string } | null>(null);
  const html = rendered?.key === pageKey ? rendered.html : null;
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  const body = useRef<HTMLDivElement>(null);
  useCopyButtons(body, t.copied, t.copy);
  const lightbox = useLightbox(body, html);

  useEffect(() => {
    let live = true;
    void loadBody(meta).then((md) => {
      if (live)
        setRendered({
          key: pageKey,
          html: renderMarkdown(md, {
            copyLabel: t.copy,
            lang: meta.lang,
            sizes: SHOT_SIZES as unknown as Record<string, [number, number]>,
          }),
        });
    });
    return () => {
      live = false;
    };
  }, [meta, pageKey, t.copy]);

  useLayoutEffect(() => {
    if (!body.current || html === null) {
      setSlots([]);
      return;
    }
    setSlots([...body.current.querySelectorAll<HTMLElement>('[data-diagram]')]);
  }, [html]);

  // 正文渲染完再滚到锚点；没有锚点回到顶部
  useEffect(() => {
    if (html === null) return;
    if (!hash || !scrollToHash(hash, false)) window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html]);

  useEffect(() => {
    setPageMeta({
      title: `${meta.title} · ${t.brand}${t.docs}`,
      description: meta.description,
      path: `/${meta.section}/${meta.slug}`,
      lang,
      hasEn: hasEnglish(meta.section, meta.slug),
    });
  }, [meta.title, meta.description, meta.section, meta.slug, lang, t]);

  const siblings = useMemo(() => pagesOf(lang, meta.section), [lang, meta.section]);
  const idx = siblings.findIndex((p) => p.meta.slug === meta.slug);
  const prev = idx > 0 ? siblings[idx - 1] : undefined;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : undefined;

  return (
    <div className="flex min-w-0 flex-1">
      <motion.article
        key={`${meta.lang}/${meta.section}/${meta.slug}`}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE }}
        className="mx-auto w-full min-w-0 max-w-[800px] px-5 pb-20 pt-8 sm:px-8 lg:px-12 lg:pt-10"
      >
        <nav
          aria-label="breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-[13px] text-faint"
        >
          <Link to={`/${meta.section}`} className="hover:text-fg">
            {t.sections[meta.section as 'guide']}
          </Link>
          {meta.group && (
            <>
              <span aria-hidden>/</span>
              <span>{meta.group}</span>
            </>
          )}
        </nav>
        <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-tight text-fg sm:text-[34px]">
          {meta.title}
        </h1>
        {meta.description && (
          <p className="mt-3 text-[16px] leading-relaxed text-muted sm:text-[17px]">
            {meta.description}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-faint">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" />
            {t.readTime(meta.minutes)}
          </span>
          {meta.updated && (
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-3.5" />
              {t.updated(formatDate(meta.updated, lang))}
            </span>
          )}
        </div>
        {fallback && (
          <p className="mt-5 rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-[13.5px] text-fg">
            {t.fallbackNotice}
          </p>
        )}
        <InlineToc headings={meta.headings} />

        <div ref={body} className="mt-8 min-h-[40vh]">
          {html === null ? (
            <div className="space-y-3" aria-busy="true">
              {[92, 80, 86, 60, 90, 72].map((w, i) => (
                <div
                  key={i}
                  className="h-4 animate-pulse rounded bg-raised"
                  style={{ width: `${w}%` }}
                />
              ))}
            </div>
          ) : (
            <div
              className="prose"
              lang={meta.lang === 'en' ? 'en' : 'zh-CN'}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </div>
        {slots.map((el, i) => {
          const name = el.dataset.diagram ?? '';
          const D = DIAGRAMS[name];
          return createPortal(D ? <D /> : <DiagramMissing name={name} />, el, `${name}-${i}`);
        })}

        <div className="mt-14 grid gap-3 sm:grid-cols-2">
          {prev ? (
            <PageCard page={prev} dir="prev" label={t.prev} />
          ) : (
            <span className="hidden sm:block" />
          )}
          {next && <PageCard page={next} dir="next" label={t.next} />}
        </div>

        <div className="mt-8 flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface p-5 sm:flex-row sm:items-center">
          <MessageCircleQuestion className="size-5 shrink-0 text-agent" />
          <p className="flex-1 text-[14px] text-muted">{t.helpful}</p>
          <a
            href="https://co.thinkloft.io/app/feedback"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line-strong px-3.5 text-[13.5px] text-fg transition-colors hover:bg-raised"
          >
            {t.feedbackCta}
            <ArrowRight className="size-3.5" />
          </a>
        </div>
      </motion.article>
      <Toc headings={meta.headings} ready={html !== null} />
      <Lightbox open={lightbox.open} onClose={lightbox.close} />
    </div>
  );
}

function PageCard({
  page,
  dir,
  label,
}: {
  page: ResolvedPage;
  dir: 'prev' | 'next';
  label: string;
}) {
  return (
    <Link
      to={`/${page.meta.section}/${page.meta.slug}`}
      onHover={() => prefetch(page.meta)}
      className={cx(
        'group flex flex-col gap-1 rounded-2xl border border-line p-4 transition-colors hover:border-line-strong hover:bg-surface',
        dir === 'next' && 'sm:items-end sm:text-right',
      )}
    >
      <span className="inline-flex items-center gap-1 text-[12.5px] text-faint">
        {dir === 'prev' && (
          <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
        )}
        {label}
        {dir === 'next' && (
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        )}
      </span>
      <span className="text-[15px] font-medium text-fg">{page.meta.title}</span>
    </Link>
  );
}
