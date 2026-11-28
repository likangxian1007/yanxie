import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { LangProvider } from './i18n';
import { allMetas } from './lib/content';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('[]', { status: 200 })),
  );
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function mount(path: string) {
  window.history.replaceState(null, '', path);
  return render(
    <LangProvider>
      <App />
    </LangProvider>,
  );
}

describe('App', () => {
  it('首页渲染四个分区', async () => {
    mount('/docs/');
    expect(
      await screen.findByRole('heading', { level: 1, name: '研协使用说明' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('工程细节').length).toBeGreaterThan(0);
    expect(screen.getAllByText('更新日志').length).toBeGreaterThan(0);
  });

  it('每个分区至少有一篇，文章页能渲染正文', async () => {
    const zh = allMetas().filter((m) => m.lang === 'zh');
    for (const s of ['guide', 'engineering']) expect(zh.some((m) => m.section === s)).toBe(true);
    const page = zh.find((m) => m.section === 'engineering')!;
    mount(`/docs/engineering/${page.slug}`);
    expect(await screen.findByRole('heading', { level: 1, name: page.title })).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(document.querySelector('.prose h2')).not.toBeNull();
  });

  it('每篇都有标题和描述，组名不空', () => {
    for (const m of allMetas()) {
      expect(m.title, `${m.lang}/${m.section}/${m.slug}`).not.toBe(m.slug);
      expect(m.description, `${m.lang}/${m.section}/${m.slug}`).not.toBe('');
      expect(m.group, `${m.lang}/${m.section}/${m.slug}`).not.toBe('');
    }
  });

  it('切换语言后外壳变英文', async () => {
    mount('/docs/');
    await screen.findByRole('heading', { level: 1, name: '研协使用说明' });
    await act(async () => {
      screen.getByRole('button', { name: 'Switch to English' }).click();
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Thinkloft documentation' }),
    ).toBeInTheDocument();
  });

  it('未知路径显示 404', async () => {
    mount('/docs/guide/not-a-page');
    expect(await screen.findByText('没有这一页')).toBeInTheDocument();
  });
});
