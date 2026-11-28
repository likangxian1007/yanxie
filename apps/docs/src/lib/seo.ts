/**
 * 页面级 SEO 元信息：标题、描述、canonical、Open Graph、中英 hreflang。
 * 前端切页时调用 setPageMeta；构建期的预渲染（seo-plugin.ts）用同一套 URL 规则写进静态 HTML。
 */

export const SITE_ORIGIN = 'https://co.thinkloft.io';
export const DOCS_ROOT = `${SITE_ORIGIN}/docs`;

/** 站内路径（/learn/x、/、/compare）→ 完整地址；英文版加 ?lang=en */
export function absoluteUrl(path: string, lang: 'zh' | 'en' = 'zh'): string {
  const clean = path === '/' || path === '' ? '/' : `/${path.replace(/^\/+|\/+$/gu, '')}`;
  const base = `${DOCS_ROOT}${clean}`;
  return lang === 'en' ? `${base}?lang=en` : base;
}

export interface PageMetaInput {
  title: string;
  description?: string;
  /** 站内路径，不带 /docs 前缀 */
  path: string;
  lang: 'zh' | 'en';
  /** 这一页有英文版（决定 hreflang 与英文 canonical） */
  hasEn?: boolean;
}

function upsert(selector: string, create: () => HTMLElement, attr: string, value: string): void {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

function meta(key: 'name' | 'property', name: string, content: string): void {
  upsert(
    `meta[${key}="${name}"]`,
    () => {
      const m = document.createElement('meta');
      m.setAttribute(key, name);
      return m;
    },
    'content',
    content,
  );
}

function link(rel: string, href: string, hreflang?: string): void {
  const sel = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]`;
  upsert(
    sel,
    () => {
      const l = document.createElement('link');
      l.setAttribute('rel', rel);
      if (hreflang) l.setAttribute('hreflang', hreflang);
      return l;
    },
    'href',
    href,
  );
}

export function setPageMeta(p: PageMetaInput): void {
  if (typeof document === 'undefined') return;
  document.title = p.title;
  const enOwn = p.lang === 'en' && p.hasEn;
  const canonical = absoluteUrl(p.path, enOwn ? 'en' : 'zh');
  if (p.description) {
    meta('name', 'description', p.description);
    meta('property', 'og:description', p.description);
  }
  meta('property', 'og:title', p.title);
  meta('property', 'og:url', canonical);
  link('canonical', canonical);
  // hreflang：有英文版才互相指向，否则清掉，免得指到退回中文的「英文页」
  const alts = document.head.querySelectorAll('link[rel="alternate"][hreflang]');
  if (p.hasEn) {
    link('alternate', absoluteUrl(p.path, 'zh'), 'zh-CN');
    link('alternate', absoluteUrl(p.path, 'en'), 'en');
  } else alts.forEach((el) => el.remove());
}
