import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { collect, parseFrontmatter, type PageMeta } from './content-plugin';
import { escapeHtml } from './src/lib/highlight';
import { renderMarkdown } from './src/lib/markdown';
import { absoluteUrl } from './src/lib/seo';

/**
 * 构建期 SEO：
 *   1. 每页写一份静态 HTML（dist/<section>/<slug>/index.html），head 里是这一页自己的
 *      title / description / canonical / hreflang / Open Graph，#root 里先放渲染好的正文，
 *      搜索引擎和没开 JS 的读者也能读到；前端加载后 createRoot 整块接管。
 *   2. dist/sitemap.xml：全部页面（中文为主地址，有英文原稿的再列 ?lang=en），带 lastmod 与 hreflang。
 * 服务器按 /docs/* 托管静态文件时，/docs/learn/x/ 直接命中这份 HTML；没命中时退回 SPA 的 index.html，行为不变。
 */

const SECTION_TITLE: Record<string, { zh: string; en: string }> = {
  guide: { zh: '功能帮助', en: 'Guide' },
  learn: { zh: '教程', en: 'Tutorials' },
  compare: { zh: '对比', en: 'Compare' },
  engineering: { zh: '工程细节', en: 'Engineering' },
  faq: { zh: '常见问题', en: 'FAQ' },
};
const SECTION_ORDER = ['guide', 'learn', 'compare', 'engineering', 'faq'];

function attr(s: string): string {
  return escapeHtml(s).replace(/"/gu, '&quot;');
}

/** 替换或补上 head 里的一个标签 */
function setTag(html: string, pattern: RegExp, tag: string): string {
  return pattern.test(html)
    ? html.replace(pattern, tag)
    : html.replace('</head>', `    ${tag}\n  </head>`);
}

export interface StaticPage {
  path: string;
  lang: 'zh' | 'en';
  title: string;
  description: string;
  hasEn: boolean;
  bodyHtml: string;
}

export function pageHtml(template: string, p: StaticPage): string {
  const canonical = absoluteUrl(p.path, p.lang === 'en' && p.hasEn ? 'en' : 'zh');
  let html = template;
  html = html.replace(/<html lang="[^"]*">/u, `<html lang="${p.lang === 'en' ? 'en' : 'zh-CN'}">`);
  html = html.replace(/<title>[\s\S]*?<\/title>/u, `<title>${escapeHtml(p.title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"[\s\S]*?\/>/u,
    `<meta name="description" content="${attr(p.description)}" />`,
  );
  html = setTag(
    html,
    /<link rel="canonical"[^>]*\/>/u,
    `<link rel="canonical" href="${attr(canonical)}" />`,
  );
  html = setTag(
    html,
    /<meta property="og:url"[^>]*\/>/u,
    `<meta property="og:url" content="${attr(canonical)}" />`,
  );
  html = setTag(
    html,
    /<meta property="og:title"[^>]*\/>/u,
    `<meta property="og:title" content="${attr(p.title)}" />`,
  );
  html = setTag(
    html,
    /<meta property="og:description"[^>]*\/>/u,
    `<meta property="og:description" content="${attr(p.description)}" />`,
  );
  if (p.hasEn) {
    html = html.replace(
      '</head>',
      `    <link rel="alternate" hreflang="zh-CN" href="${attr(absoluteUrl(p.path, 'zh'))}" />\n` +
        `    <link rel="alternate" hreflang="en" href="${attr(absoluteUrl(p.path, 'en'))}" />\n` +
        `    <link rel="alternate" hreflang="x-default" href="${attr(absoluteUrl(p.path, 'zh'))}" />\n  </head>`,
    );
  }
  return html.replace(
    '<div id="root"></div>',
    `<div id="root"><article class="prerender"><h1>${escapeHtml(p.title)}</h1>` +
      (p.description ? `<p class="lead">${escapeHtml(p.description)}</p>` : '') +
      `<div class="prose">${p.bodyHtml}</div></article></div>`,
  );
}

export function sitemapXml(metas: PageMeta[]): string {
  const hasEn = new Set(metas.filter((m) => m.lang === 'en').map((m) => `${m.section}/${m.slug}`));
  const urls: string[] = [];
  const entry = (path: string, lastmod: string, en: boolean) => {
    const alt = en
      ? `\n    <xhtml:link rel="alternate" hreflang="zh-CN" href="${attr(absoluteUrl(path, 'zh'))}"/>` +
        `\n    <xhtml:link rel="alternate" hreflang="en" href="${attr(absoluteUrl(path, 'en'))}"/>`
      : '';
    const mod = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : '';
    urls.push(`  <url>\n    <loc>${attr(absoluteUrl(path, 'zh'))}</loc>${mod}${alt}\n  </url>`);
    if (en)
      urls.push(`  <url>\n    <loc>${attr(absoluteUrl(path, 'en'))}</loc>${mod}${alt}\n  </url>`);
  };
  const latest = metas.reduce((a, m) => (m.updated > a ? m.updated : a), '');
  entry('/', latest, true);
  entry('/changelog', '', true);
  for (const s of SECTION_ORDER) {
    const inSection = metas.filter((m) => m.section === s);
    if (!inSection.length) continue;
    entry(
      `/${s}`,
      inSection.reduce((a, m) => (m.updated > a ? m.updated : a), ''),
      true,
    );
  }
  const zh = metas
    .filter((m) => m.lang === 'zh')
    .sort(
      (a, b) =>
        SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section) || a.order - b.order,
    );
  for (const m of zh)
    entry(`/${m.section}/${m.slug}`, m.updated, hasEn.has(`${m.section}/${m.slug}`));
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    `${urls.join('\n')}\n</urlset>\n`
  );
}

export function docsSeo(): Plugin {
  let root = '';
  let outDir = '';
  return {
    name: 'srh-docs-seo',
    apply: 'build',
    configResolved(cfg) {
      root = cfg.root;
      outDir = resolve(cfg.root, cfg.build.outDir);
    },
    writeBundle() {
      const contentDir = resolve(root, 'src/content');
      const template = readFileSync(join(outDir, 'index.html'), 'utf8');
      const { metas } = collect(contentDir);
      const enKeys = new Set(
        metas.filter((m) => m.lang === 'en').map((m) => `${m.section}/${m.slug}`),
      );
      const write = (path: string, html: string) => {
        const file = join(outDir, path.replace(/^\//u, ''), 'index.html');
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, html);
      };
      // 中文为主地址：每页一份；英文靠 ?lang=en 由前端切换，静态 HTML 只服务中文主地址
      for (const m of metas.filter((x) => x.lang === 'zh')) {
        const src = readFileSync(join(contentDir, m.lang, m.section, `${m.slug}.md`), 'utf8');
        const { body } = parseFrontmatter(src);
        const path = `/${m.section}/${m.slug}`;
        write(
          path,
          pageHtml(template, {
            path,
            lang: 'zh',
            title: `${m.title} · 研协使用说明`,
            description: m.description,
            hasEn: enKeys.has(`${m.section}/${m.slug}`),
            bodyHtml: renderMarkdown(body, { copyLabel: '复制' }),
          }),
        );
      }
      for (const s of SECTION_ORDER) {
        const pages = metas
          .filter((m) => m.lang === 'zh' && m.section === s)
          .sort((a, b) => a.order - b.order);
        if (!pages.length) continue;
        const list = pages
          .map(
            (m) =>
              `<li><a href="/docs/${m.section}/${m.slug}">${escapeHtml(m.title)}</a>` +
              (m.description ? ` — ${escapeHtml(m.description)}` : '') +
              '</li>',
          )
          .join('');
        write(
          `/${s}`,
          pageHtml(template, {
            path: `/${s}`,
            lang: 'zh',
            title: `${SECTION_TITLE[s]!.zh} · 研协使用说明`,
            description: pages
              .slice(0, 6)
              .map((m) => m.title)
              .join('、'),
            hasEn: true,
            bodyHtml: `<ul>${list}</ul>`,
          }),
        );
      }
      // robots.txt 只能放在站点根目录，由落地页（apps/landing/public/robots.txt）声明这份 sitemap
      writeFileSync(join(outDir, 'sitemap.xml'), sitemapXml(metas));
    },
  };
}
