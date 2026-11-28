import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { pageHtml, sitemapXml } from '../../seo-plugin';
import { collect } from '../../content-plugin';
import { absoluteUrl, setPageMeta } from './seo';

const TEMPLATE = `<!doctype html>
<html lang="zh-CN">
  <head>
    <title>研协使用说明</title>
    <meta
      name="description"
      content="旧描述"
    />
    <link rel="canonical" href="https://co.thinkloft.io/docs/" />
    <meta property="og:title" content="旧标题" />
  </head>
  <body><div id="root"></div></body>
</html>`;

afterEach(() => {
  document.head.innerHTML = '';
});

describe('seo', () => {
  it('站内路径换成完整地址，英文加 ?lang=en', () => {
    expect(absoluteUrl('/')).toBe('https://co.thinkloft.io/docs/');
    expect(absoluteUrl('/learn/translate-pdf')).toBe(
      'https://co.thinkloft.io/docs/learn/translate-pdf',
    );
    expect(absoluteUrl('compare/', 'en')).toBe('https://co.thinkloft.io/docs/compare?lang=en');
  });

  it('setPageMeta 写入标题、描述、canonical 与 hreflang；没有英文版时不留 hreflang', () => {
    setPageMeta({
      title: 'T',
      description: 'D',
      path: '/faq/positioning',
      lang: 'en',
      hasEn: true,
    });
    expect(document.title).toBe('T');
    const q = (s: string) => document.head.querySelector(s);
    expect(q('meta[name="description"]')?.getAttribute('content')).toBe('D');
    expect(q('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://co.thinkloft.io/docs/faq/positioning?lang=en',
    );
    expect(q('link[hreflang="zh-CN"]')?.getAttribute('href')).toBe(
      'https://co.thinkloft.io/docs/faq/positioning',
    );
    setPageMeta({ title: 'T2', path: '/guide/x', lang: 'en', hasEn: false });
    // 英文退回中文原稿：canonical 指向中文，hreflang 清掉
    expect(q('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://co.thinkloft.io/docs/guide/x',
    );
    expect(document.head.querySelectorAll('link[hreflang]').length).toBe(0);
  });

  it('静态页 head 换成本页信息，#root 里是可读正文，转义 HTML', () => {
    const html = pageHtml(TEMPLATE, {
      path: '/compare/chatgpt-deepseek',
      lang: 'zh',
      title: '研协 vs <ChatGPT>',
      description: '对比 "引号"',
      hasEn: true,
      bodyHtml: '<p>正文</p>',
    });
    expect(html).toContain('<title>研协 vs &lt;ChatGPT&gt;</title>');
    expect(html).toContain('content="对比 &quot;引号&quot;"');
    expect(html).toContain(
      '<link rel="canonical" href="https://co.thinkloft.io/docs/compare/chatgpt-deepseek" />',
    );
    expect(html).toContain('hreflang="en"');
    expect(html).toContain('<div class="prose"><p>正文</p></div>');
    expect(html).not.toContain('旧描述');
  });

  it('sitemap 收录全部中文页、对比与教程分区，有英文原稿的带 ?lang=en', () => {
    const { metas } = collect(resolve(process.cwd(), 'src/content'));
    const xml = sitemapXml(metas);
    expect(xml.startsWith('<?xml')).toBe(true);
    const zh = metas.filter((m) => m.lang === 'zh');
    for (const m of zh)
      expect(xml).toContain(`<loc>https://co.thinkloft.io/docs/${m.section}/${m.slug}</loc>`);
    expect(xml).toContain('<loc>https://co.thinkloft.io/docs/compare</loc>');
    expect(xml).toContain('<loc>https://co.thinkloft.io/docs/learn</loc>');
    expect(xml).toContain('<loc>https://co.thinkloft.io/docs/faq/positioning?lang=en</loc>');
    expect(zh.filter((m) => m.section === 'compare').length).toBeGreaterThanOrEqual(3);
    expect(zh.filter((m) => m.section === 'learn').length).toBeGreaterThanOrEqual(6);
  });
});
