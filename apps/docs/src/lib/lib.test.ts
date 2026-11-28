import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyze, toPlain } from '../../content-plugin';
import { highlight } from './highlight';
import { renderMarkdown, sanitizeHtml } from './markdown';
import { search } from './search';
import { makeSlugger, slugify } from './slug';

describe('slug', () => {
  it('中文保留、标点去掉、重复加序号', () => {
    expect(slugify('上下文压缩：触发条件')).toBe('上下文压缩触发条件');
    expect(slugify('Token `budget` & more')).toBe('token-budget-more');
    const s = makeSlugger();
    expect([s('取舍'), s('取舍'), s('取舍')]).toEqual(['取舍', '取舍-2', '取舍-3']);
  });

  it('构建期目录与渲染出的标题 id 一致', () => {
    const md = '## 设计目标\n\n```ts\n## 不是标题\n```\n\n### Token 估算\n\n## 设计目标\n';
    const { meta } = analyze('zh', 'engineering', 'x', `---\ntitle: X\n---\n${md}`);
    const html = renderMarkdown(md);
    expect(meta.headings.map((h) => h.id)).toEqual(['设计目标', 'token-估算', '设计目标-2']);
    for (const h of meta.headings) expect(html).toContain(`id="${h.id}"`);
  });
});

describe('markdown', () => {
  it('提示框、步骤、示意图占位与嵌套', () => {
    const html = renderMarkdown(
      ':::tip 小技巧\n正文 **加粗**\n\n:::note\n内层\n:::\n:::\n\n:::steps\n1. 一\n2. 二\n:::\n\n::diagram[turn-loop]\n',
    );
    expect(html).toContain('callout callout-tip');
    expect(html).toContain('<p class="callout-title">小技巧</p>');
    expect(html).toContain('callout callout-note');
    expect(html).toContain('<div class="steps">');
    expect(html).toContain('data-diagram="turn-loop"');
  });

  it('代码块里的 ::: 不解析', () => {
    const html = renderMarkdown('```md\n:::tip\n::diagram[x]\n```\n');
    expect(html).not.toContain('callout-tip');
    expect(html).not.toContain('data-diagram');
  });

  it('站内链接改写、外链新窗口、平台链接不改', () => {
    const html = renderMarkdown(
      '[a](/guide/threads#归档) [b](https://example.com) [c](https://co.thinkloft.io/app/)',
    );
    expect(html).toContain('href="/docs/guide/threads#归档" data-internal');
    expect(html).toContain('href="https://example.com" target="_blank"');
    expect(html).not.toContain('/docs/app');
  });

  it('表格可横向滚动', () => {
    expect(renderMarkdown('|a|b|\n|-|-|\n|1|2|\n')).toContain('<div class="table-wrap"><table>');
  });

  it('单独成段的截图包成 figure：BASE_URL 前缀、懒加载、尺寸与说明', () => {
    const html = renderMarkdown('段落\n\n![协作台 **全貌**](shots/hub.webp)\n', {
      assetBase: '/docs/',
      sizes: { 'hub.webp': [1600, 1000] },
    });
    expect(html).toContain('<figure class="shot"><img src="/docs/shots/hub.webp"');
    expect(html).toContain('alt="协作台 **全貌**"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('width="1600" height="1000"');
    expect(html).toContain('<figcaption>协作台 <strong>全貌</strong></figcaption>');
  });

  it('英文页有 .en 版就用，暗色版写进 data-dark-src；行内图片不包 figure', () => {
    const sizes: Record<string, [number, number]> = {
      'a.webp': [10, 10],
      'a.en.webp': [10, 10],
      'a-dark.en.webp': [10, 10],
    };
    const en = renderMarkdown('![x](shots/a.webp)', { assetBase: '/docs', lang: 'en', sizes });
    expect(en).toContain('src="/docs/shots/a.en.webp"');
    expect(en).toContain('data-dark-src="/docs/shots/a-dark.en.webp"');
    const zh = renderMarkdown('![x](shots/b.webp)', { assetBase: '/docs/', lang: 'en', sizes });
    expect(zh).toContain('src="/docs/shots/b.webp"');
    expect(zh).not.toContain('width=');
    const inline = renderMarkdown('看 ![x](shots/a.webp) 这里', { assetBase: '/docs/', sizes });
    expect(inline).not.toContain('<figure');
    expect(inline).toContain('<img src="/docs/shots/a.webp"');
    expect(renderMarkdown('![x](https://e.com/a.png)')).toContain('src="https://e.com/a.png"');
    expect(renderMarkdown('![x](javascript:alert(1))')).not.toContain('javascript:');
  });

  it('外部数据不放行原样 HTML 与 javascript: 链接', () => {
    const html = sanitizeHtml(
      renderMarkdown('<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))', {
        untrusted: true,
      }),
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('javascript:');
  });
});

describe('highlight', () => {
  it('先转义再着色，不产生错乱 HTML', () => {
    const out = highlight('const a = "<b>" // </span>\nlet n = 128', 'ts');
    expect(out).toContain('<span class="tok-k">const</span>');
    expect(out).toContain('<span class="tok-s">&quot;&lt;b&gt;&quot;</span>');
    expect(out).toContain('<span class="tok-c">// &lt;/span&gt;</span>');
    expect(out).toContain('<span class="tok-n">128</span>');
    expect(out).not.toContain('<b>');
  });
});

describe('search', () => {
  const entries = [
    {
      lang: 'zh',
      section: 'engineering',
      slug: 'compaction',
      pageTitle: '上下文压缩',
      headingId: null,
      heading: null,
      text: '较早的对话合成摘要',
    },
    {
      lang: 'zh',
      section: 'engineering',
      slug: 'compaction',
      pageTitle: '上下文压缩',
      headingId: '触发条件',
      heading: '触发条件',
      text: '超过 prompt 预算时压缩',
    },
    {
      lang: 'zh',
      section: 'guide',
      slug: 'billing',
      pageTitle: '积分与用量',
      headingId: null,
      heading: null,
      text: '压缩也会消耗少量积分',
    },
  ] as const;

  it('中文无空格也能搜，标题命中排前，摘录带高亮', () => {
    const hits = search([...entries], '压缩');
    expect(hits[0]?.entry.slug).toBe('compaction');
    expect(hits.at(-1)?.entry.slug).toBe('billing');
    expect(hits[0]?.snippet).toBeDefined();
    expect(search([...entries], '触发 预算')[0]?.entry.headingId).toBe('触发条件');
  });

  it('每个词都要出现', () => {
    expect(search([...entries], '压缩 不存在的词')).toEqual([]);
  });

  it('摘录先转义再高亮', () => {
    const hits = search([{ ...entries[0], text: '<script>压缩</script>' }], '压缩');
    expect(hits[0]?.snippet).toContain('&lt;script&gt;<mark class="hit">压缩</mark>');
  });
});

describe('toPlain', () => {
  it('去掉记号保留文字', () => {
    expect(toPlain(':::tip 标题\n**加粗** [链接](/x) `code`\n:::\n::diagram[a]')).toBe(
      '加粗 链接 code',
    );
  });
});

describe('changelog store', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('收到 changed 重新拉取；SSE 关闭后退回轮询', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        return new Response(
          JSON.stringify(calls > 1 ? [{ id: 'b' }, { id: 'a' }] : [{ id: 'a' }]),
          {
            status: 200,
          },
        );
      }),
    );
    const sources: FakeES[] = [];
    class FakeES {
      static CLOSED = 2;
      readyState = 1;
      onerror: (() => void) | null = null;
      private l = new Map<string, () => void>();
      constructor() {
        sources.push(this);
      }
      addEventListener(t: string, fn: () => void) {
        this.l.set(t, fn);
      }
      emit(t: string) {
        this.l.get(t)?.();
      }
      close() {}
    }
    vi.stubGlobal('EventSource', FakeES);
    const { renderHook, act } = await import('@testing-library/react');
    const mod = await import('./changelog');
    const { result } = renderHook(() => mod.useChangelog());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.entries?.map((e) => e.id)).toEqual(['a']);
    await act(async () => {
      sources[0]!.emit('ready');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.status).toBe('live');
    expect(result.current.fresh.has('b')).toBe(true);
    await act(async () => {
      sources[0]!.readyState = FakeES.CLOSED;
      sources[0]!.onerror?.();
    });
    expect(result.current.status).toBe('polling');
    const before = calls;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(calls).toBeGreaterThan(before);
    mod.__resetChangelog();
    vi.useRealTimers();
  });
});

describe('对比页两栏', () => {
  it(':::cols 里嵌 :::col 渲染成并排两栏，栏标题单独成行', () => {
    const html = renderMarkdown(
      ':::cols\n:::col 更适合先用 X\n- 一\n:::\n:::col 更适合先用研协\n- 二\n:::\n:::\n',
    );
    expect(html).toContain('<div class="cols">');
    expect(html.match(/<section class="col">/gu)?.length).toBe(2);
    expect(html).toContain('<p class="col-title">更适合先用研协</p>');
    expect(html).not.toContain(':::');
  });
});
