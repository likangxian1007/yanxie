import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LangProvider, type Lang } from '../i18n';
import { DiagramGallery } from './Gallery';
import { DIAGRAMS } from './index';

/** CONTENT.md 里「可用的名字」表格中的示意图名 */
function namesInContentMd(): string[] {
  const md = readFileSync(resolve(__dirname, '../../CONTENT.md'), 'utf8');
  return [...md.matchAll(/^\s*\|\s*`([\w-]+)`\s*\|/gmu)].map((m) => m[1]!);
}

function renderIn(lang: Lang, name: string) {
  const D = DIAGRAMS[name]!;
  return render(
    <LangProvider initial={lang}>
      <D />
    </LangProvider>,
  );
}

describe('示意图', () => {
  it('注册的名字与 CONTENT.md 的表一致', () => {
    expect(Object.keys(DIAGRAMS).sort()).toEqual(namesInContentMd().sort());
  });

  for (const name of Object.keys(DIAGRAMS)) {
    for (const lang of ['zh', 'en'] as const) {
      it(`${name} 在 ${lang} 下能渲染并有说明`, () => {
        const { container, unmount } = renderIn(lang, name);
        const figure = container.querySelector('figure');
        expect(figure).not.toBeNull();
        const caption = container.querySelector('[aria-live="polite"]');
        expect(caption?.textContent?.trim().length ?? 0).toBeGreaterThan(10);
        if (lang === 'zh') expect(caption!.textContent).toMatch(/[\u4e00-\u9fff]/u);
        else expect(caption!.textContent).toMatch(/^[\d.]*[\s\S]*[A-Za-z]{4,}/u);
        unmount();
      });
    }
  }

  it('控制条可以逐步前进、跳转、播放', () => {
    const { container } = renderIn('zh', 'turn-loop');
    const next = screen.getByRole('button', { name: '下一步' });
    const live = () => container.querySelector('[aria-live="polite"]')!.textContent;
    const first = live();
    act(() => fireEvent.click(next));
    expect(live()).not.toBe(first);
    act(() => fireEvent.click(screen.getByRole('button', { name: '第 4 / 7 步' })));
    expect(live()).toContain('24');
    act(() => fireEvent.keyDown(container.querySelector('figure')!, { key: 'ArrowLeft' }));
    expect(live()).toMatch(/^3\./u);
    act(() => fireEvent.click(screen.getByRole('button', { name: '重新播放' })));
    expect(live()).toMatch(/^1\./u);
    expect(screen.getByRole('button', { name: '暂停' })).toBeInTheDocument();
  });

  it('预览页渲染全部示意图', () => {
    const { container } = render(
      <LangProvider initial="en">
        <DiagramGallery />
      </LangProvider>,
    );
    expect(container.querySelectorAll('figure')).toHaveLength(Object.keys(DIAGRAMS).length);
  });
});
