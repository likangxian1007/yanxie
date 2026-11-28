import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LangProvider } from '../i18n';
import { fetchFeatured, Results, RESULTS_ENDPOINT, type LandingResult } from './Results';

const sample: LandingResult = {
  slug: 'abcDEF123_',
  title: '本地测试成果',
  prompt: '本地测试指令',
  caption: '(a) 本地测试图',
  meta: { software: 'numpy', keyNumbers: 'F1 0.5' },
  figure: 0,
  attachments: [{ index: 0, name: 'fig.png' }],
  projectName: '测试课题',
  checked: true,
};

// 只还原 fetch：测试环境用 stubGlobal 补的 IntersectionObserver 等要保留
const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  globalThis.fetch = realFetch;
});

describe('真实成果板块', () => {
  it('没有精选成果时整个板块不渲染', () => {
    render(
      <LangProvider initial="zh">
        <Results initial={[]} />
      </LangProvider>,
    );
    expect(document.getElementById('results')).toBeNull();
  });

  it('有成果时显示指令、窗口框文件名、图注与运行信息，链接到公开页', () => {
    render(
      <LangProvider initial="zh">
        <Results initial={[sample]} />
      </LangProvider>,
    );
    const section = document.getElementById('results');
    const text = section?.textContent ?? '';
    expect(text).toContain('“本地测试指令”');
    expect(text).toContain('fig.png');
    expect(text).toContain('图 1｜(a) 本地测试图');
    expect(text).toContain('numpy · F1 0.5');
    expect(screen.getByRole('link', { name: /查看成果/u })).toHaveAttribute(
      'href',
      'https://co.thinkloft.io/app/r/abcDEF123_',
    );
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'https://co.thinkloft.io/app/api/v1/public/results/abcDEF123_/files/0',
    );
  });

  it('请求失败或返回异常数据都当作没有', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline')) as typeof fetch;
    expect(await fetchFeatured()).toEqual([]);
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false }) as typeof fetch;
    expect(await fetchFeatured()).toEqual([]);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [sample, { slug: '../x', title: 1 }],
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    expect(await fetchFeatured()).toEqual([sample]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(RESULTS_ENDPOINT);
  });
});
