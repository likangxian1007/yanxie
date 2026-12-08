import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildSteps, slideTopBlocks, type SlideAnim } from '@srh/shared';
import type { PmNode } from '../model/richtext';
import {
  applyStatic,
  canAnimate,
  findEl,
  paragraphNodes,
  playStep,
  resolveTarget,
  type StepContext,
} from './buildPlayer';
import { RichTextStatic } from './RichText';

const li = (text: string): PmNode => ({
  type: 'listItem',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const DOC: PmNode = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: '标题' }] },
    // 空段落：渲染成 <p><br></p>，不算一段
    { type: 'paragraph' },
    { type: 'bulletList', content: [li('一'), li('二')] },
    { type: 'orderedList', content: [li('三')] },
  ],
};

/** 与 ElementView 的结构一致：.sl-el[data-el] > .sl-text > .sl-text-body > 富文本 */
function mount() {
  const { container } = render(
    <div>
      <div className="sl-el" data-el="t1">
        <div className="sl-text">
          <div className="sl-text-body">
            <RichTextStatic doc={DOC} />
          </div>
        </div>
      </div>
      <div className="sl-el" data-el={'i"1'} />
    </div>,
  );
  return container;
}

const anim = (a: Partial<SlideAnim> & Pick<SlideAnim, 'id' | 'el'>): SlideAnim => ({
  kind: 'in',
  effect: 'rise',
  trigger: 'click',
  dur: 0.5,
  delay: 0,
  ...a,
});

const ctx: StepContext = {
  pageW: 960,
  pageH: 540,
  boxes: new Map([
    ['t1', { x: 60, y: 60, w: 600, h: 300 }],
    ['i"1', { x: 700, y: 100, w: 200, h: 200 }],
  ]),
};

describe('paragraph targets', () => {
  it('lists paragraphs the same way slideTopBlocks counts them', () => {
    const root = mount();
    const el = findEl(root, 't1');
    expect(el).not.toBeNull();
    const paras = paragraphNodes(el!);
    expect(paras).toHaveLength(slideTopBlocks(DOC));
    expect(paras.map((p) => p.textContent)).toEqual(['标题', '一', '二', '三']);
    expect(paras.map((p) => p.tagName)).toEqual(['P', 'LI', 'LI', 'LI']);
  });

  it('resolves element and paragraph targets, including odd ids', () => {
    const root = mount();
    expect(resolveTarget(root, { el: 'i"1', para: null })?.getAttribute('data-el')).toBe('i"1');
    expect(resolveTarget(root, { el: 't1', para: 2 })?.textContent).toBe('二');
    expect(resolveTarget(root, { el: 't1', para: 9 })).toBeNull();
    expect(resolveTarget(root, { el: 'missing', para: null })).toBeNull();
  });
});

describe('static state and playback without element.animate', () => {
  const anims = [
    anim({ id: 'a1', el: 't1', by: 'para' }),
    anim({ id: 'a2', el: 'i"1', kind: 'out', effect: 'fade' }),
  ];
  const steps = buildSteps(anims, (id) => (id === 't1' ? 4 : 0));

  it('hides entering targets and shows them step by step', () => {
    const root = mount();
    expect(steps).toHaveLength(5);
    applyStatic(root, steps, 0);
    const paras = paragraphNodes(findEl(root, 't1')!);
    expect(paras.map((p) => p.style.visibility)).toEqual(['hidden', 'hidden', 'hidden', 'hidden']);
    expect(findEl(root, 'i"1')!.style.visibility).toBe('');

    applyStatic(root, steps, 2);
    expect(paras.map((p) => p.style.visibility)).toEqual(['', '', 'hidden', 'hidden']);

    // 全部播完：退出动画的目标不可见
    applyStatic(root, steps, steps.length);
    expect(paras.every((p) => p.style.visibility === '')).toBe(true);
    expect(findEl(root, 'i"1')!.style.visibility).toBe('hidden');
  });

  it('falls back to the end state when animate is unavailable', async () => {
    const root = mount();
    const target = findEl(root, 't1')!;
    // jsdom 没有 Web Animations：走直接落到终态的分支
    expect(canAnimate(target)).toBe(false);
    applyStatic(root, steps, 0);
    await playStep(root, steps[0]!, ctx, false);
    const paras = paragraphNodes(target);
    expect(paras[0]!.style.visibility).toBe('');
    expect(paras[1]!.style.visibility).toBe('hidden');

    await playStep(root, steps[4]!, ctx, false);
    expect(findEl(root, 'i"1')!.style.visibility).toBe('hidden');
  });

  it('re-applying static state clears hidden targets whose animation was removed', () => {
    const root = mount();
    applyStatic(root, steps, 0);
    applyStatic(root, [], 0);
    expect(paragraphNodes(findEl(root, 't1')!).every((p) => p.style.visibility === '')).toBe(true);
  });
});
