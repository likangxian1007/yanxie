import { describe, expect, it } from 'vitest';
import type { SlideAnim } from '@srh/shared';
import {
  animBadges,
  animRows,
  compactNumbers,
  createAnims,
  moveAnim,
  patchAnim,
  presetAnims,
  removeAnim,
  secondsOptions,
  type AnimElementInfo,
} from './animations';

const anim = (
  id: string,
  el: string,
  trigger: SlideAnim['trigger'],
  extra: Partial<SlideAnim> = {},
): SlideAnim => ({ id, el, kind: 'in', effect: 'fade', trigger, dur: 0.5, delay: 0, ...extra });

const one = () => 1;
const counter = () => {
  let n = 0;
  return () => `a${(n += 1)}`;
};

describe('moveAnim / removeAnim', () => {
  const list = [anim('x', 'e1', 'click'), anim('y', 'e2', 'click'), anim('z', 'e3', 'click')];

  it('moves an item and clamps the target index', () => {
    expect(moveAnim(list, 0, 2).map((a) => a.id)).toEqual(['y', 'z', 'x']);
    expect(moveAnim(list, 2, -5).map((a) => a.id)).toEqual(['z', 'x', 'y']);
    expect(moveAnim(list, 1, 1).map((a) => a.id)).toEqual(['x', 'y', 'z']);
    expect(moveAnim(list, 7, 0).map((a) => a.id)).toEqual(['x', 'y', 'z']);
  });

  it('does not mutate the input', () => {
    moveAnim(list, 0, 2);
    expect(list.map((a) => a.id)).toEqual(['x', 'y', 'z']);
    expect(removeAnim(list, 'y').map((a) => a.id)).toEqual(['x', 'z']);
  });
});

describe('patchAnim', () => {
  it('falls back to a valid effect when the kind changes and drops the direction', () => {
    const [a] = patchAnim([anim('x', 'e', 'click', { effect: 'fly', dir: 'up' })], 'x', {
      kind: 'emph',
    });
    expect(a).toMatchObject({ kind: 'emph', effect: 'pulse' });
    expect(a).not.toHaveProperty('dir');
  });

  it('adds a default direction for directional effects', () => {
    expect(patchAnim([anim('x', 'e', 'click')], 'x', { effect: 'fly' })[0]?.dir).toBe('up');
    expect(
      patchAnim([anim('x', 'e', 'click', { kind: 'out' })], 'x', { effect: 'fly' })[0]?.dir,
    ).toBe('down');
  });

  it('removes by when switched back to whole element', () => {
    const [a] = patchAnim([anim('x', 'e', 'click', { by: 'para' })], 'x', { by: 'all' });
    expect(a).not.toHaveProperty('by');
  });
});

describe('createAnims', () => {
  it('starts on click and plays the rest together', () => {
    const out = createAnims(['e1', 'e2'], 'in', 'fly', counter());
    expect(out.map((a) => [a.id, a.el, a.trigger, a.dir])).toEqual([
      ['a1', 'e1', 'click', 'up'],
      ['a2', 'e2', 'with', 'up'],
    ]);
  });
});

describe('animRows / animBadges', () => {
  it('numbers click steps from 1 and marks with / after rows as continuations', () => {
    const list = [
      anim('a', 'e1', 'click'),
      anim('b', 'e2', 'with'),
      anim('c', 'e3', 'after'),
      anim('d', 'e1', 'click'),
    ];
    expect(animRows(list, one).map((r) => [r.step, r.lead])).toEqual([
      [1, true],
      [1, false],
      [1, false],
      [2, true],
    ]);
    expect(Object.fromEntries(animBadges(list, one))).toEqual({ e1: '1,2', e2: '1', e3: '1' });
  });

  it('uses 0 for the automatic first step', () => {
    const list = [anim('a', 'e1', 'with'), anim('b', 'e2', 'click')];
    expect(animRows(list, one).map((r) => [r.step, r.lead])).toEqual([
      [0, true],
      [1, true],
    ]);
  });

  it('expands paragraph clicks into a range', () => {
    const list = [anim('a', 'e1', 'click', { by: 'para' }), anim('b', 'e2', 'with')];
    const pc = (el: string) => (el === 'e1' ? 3 : 1);
    expect(animRows(list, pc).map((r) => [r.step, r.lastStep, r.lead])).toEqual([
      [1, 3, true],
      [3, 3, false],
    ]);
    expect(Object.fromEntries(animBadges(list, pc))).toEqual({ e1: '1–3', e2: '3' });
  });

  it('compacts runs of numbers', () => {
    expect(compactNumbers([1, 2, 3, 5])).toBe('1–3,5');
    expect(compactNumbers([1, 3])).toBe('1,3');
    expect(compactNumbers([])).toBe('');
  });
});

describe('presetAnims', () => {
  const els: AnimElementInfo[] = [
    { id: 'title', type: 'text', ph: 'title', x: 40, y: 30, paras: 1 },
    { id: 'body', type: 'text', ph: 'body', x: 40, y: 120, paras: 3 },
    { id: 'deco', type: 'shape', ph: null, x: 0, y: 0, paras: 0 },
    { id: 'pic', type: 'image', ph: null, x: 500, y: 120, paras: 0 },
  ];

  it('逐条出现: body paragraphs and pictures rise on click', () => {
    const out = presetAnims('build', els, counter());
    expect(out.map((a) => [a.id, a.el, a.trigger, a.effect, a.by ?? 'all'])).toEqual([
      ['a1', 'body', 'click', 'rise', 'para'],
      ['a2', 'pic', 'click', 'rise', 'all'],
    ]);
  });

  it('依次浮现: everything rises automatically in reading order, each 0.08s after the previous', () => {
    const out = presetAnims('enter', els, counter());
    expect(out.map((a) => [a.el, a.trigger, a.delay])).toEqual([
      ['deco', 'with', 0],
      ['title', 'with', 0.08],
      ['body', 'with', 0.08],
      ['pic', 'with', 0.08],
    ]);
    expect(animRows(out, one).every((r) => r.step === 0)).toBe(true);
  });

  it('清除动画 returns an empty list', () => {
    expect(presetAnims('clear', els, counter())).toEqual([]);
  });
});

describe('secondsOptions', () => {
  it('keeps the list and inserts an unknown current value in order', () => {
    expect(secondsOptions([0.4, 0.7, 1, 1.5], 0.7)).toEqual([0.4, 0.7, 1, 1.5]);
    expect(secondsOptions([0.4, 0.7, 1, 1.5], 0.45)).toEqual([0.4, 0.45, 0.7, 1, 1.5]);
  });
});
