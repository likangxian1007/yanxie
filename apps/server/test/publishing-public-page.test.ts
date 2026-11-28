import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../src/context';
import { publicPressPage } from '../src/modules/publishing/page';

function context(article?: { venue: string; id: string; title: string; abstract: string }) {
  const where = vi.fn(async () =>
    article
      ? [
          {
            article: {
              ...article,
              publishedAt: '2026-11-19',
              authors: [{ name: '林原' }],
              issue: '2026 · 11',
              mainFile: { id: 'a'.repeat(64) },
            },
          },
        ]
      : [],
  );
  return {
    config: { PUBLIC_URL: 'https://example.test/app/' },
    db: { db: { select: () => ({ from: () => ({ where }) }) } },
  } as unknown as AppContext;
}

const shell = '<html><head><title>研协</title><meta name="description" content="" /></head></html>';

describe('公开刊会 HTML 元数据', () => {
  it('刊会首页使用当前刊名、公开 canonical 和 referer 策略', async () => {
    const page = await publicPressPage(context(), shell, '/press/wall-acoustics');
    expect(page.status).toBe(200);
    expect(page.html).toContain('<title>隔墙有声</title>');
    expect(page.html).toContain('href="https://example.test/app/press/wall-acoustics"');
    expect(page.html).toContain('name="referrer" content="no-referrer"');
  });

  it('合法会议届次使用独立 canonical，排除文档和界面参数', async () => {
    const page = await publicPressPage(
      context(),
      shell,
      '/press/token-gesture?edition=TG-2026-10&docId=doc_private&projectId=prj_private&lang=en',
    );
    expect(page.status).toBe(200);
    expect(page.html).toContain('<title>Token Gesture · TG-2026-10</title>');
    expect(page.html).toContain(
      'href="https://example.test/app/press/token-gesture?edition=TG-2026-10"',
    );
    expect(page.html).not.toContain('doc_private');
    const invalid = await publicPressPage(
      context(),
      shell,
      '/press/token-gesture?edition=SH-2026-10',
    );
    expect(invalid.html).toContain('href="https://example.test/app/press/token-gesture"');
  });

  it('旧作品沿用原刊名和永久地址，并转义作品元数据', async () => {
    const article = {
      venue: 'field-and-folio',
      id: 'archived',
      title: 'A < B',
      abstract: '故事 & 档案',
    };
    const page = await publicPressPage(context(article), shell, '/press/field-and-folio/archived');
    expect(page.status).toBe(200);
    expect(page.html).toContain('<title>A &lt; B | 田野与故纸</title>');
    expect(page.html).toContain('name="citation_journal_title" content="田野与故纸"');
    expect(page.html).toContain('href="https://example.test/app/press/field-and-folio/archived"');
    expect(page.html).toContain('name="description" content="故事 &amp; 档案"');
    expect(page.html).toContain(
      '/api/v1/publishing/venues/field-and-folio/articles/archived/assets/',
    );
  });

  it('未公开稿件与不存在的刊会返回 404 且没有公开引文', async () => {
    for (const path of ['/press/wall-acoustics/draft', '/press/unknown']) {
      const page = await publicPressPage(context(), shell, path);
      expect(page.status).toBe(404);
      expect(page.html).not.toContain('citation_title');
      expect(page.html).not.toContain('rel="canonical"');
    }
  });
});
