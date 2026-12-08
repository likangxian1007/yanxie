import { describe, expect, it } from 'vitest';
import {
  buildSteps,
  parseBgDirective,
  parseSlideDrafts,
  parseTransitionDirective,
  planSlide,
  slideThemeById,
  targetKey,
  visibilityAt,
  type SlideAnim,
} from '../src';

const DECK = `---
theme: midnight
transition: push left 0.8s
build: rise
bg: linear-gradient(135deg, #0b1020, #4338ca)
---

# 发布会
副标题

---

## 要点
- 一
- 二
- 三

---

## 对比
<!-- transition: morph -->
<!-- build: none -->
<!-- enter: fade -->
<!-- anims: 3 -->
左边的说明
`;

describe('slides motion directives', () => {
  it('front-matter 是全篇默认，单页注释覆盖；bg 只给第一页；theme 在第一页', () => {
    const d = parseSlideDrafts(DECK);
    expect(d.map((x) => x.title)).toEqual(['发布会', '要点', '对比']);
    expect(d[0]!.theme).toBe('midnight');
    expect(d[1]!.theme).toBeUndefined();
    expect(d[0]!.motion?.transition).toEqual({ type: 'push', dur: 0.8, dir: 'left' });
    expect(d[0]!.motion?.bg).toEqual({
      type: 'gradient',
      angle: 45,
      stops: [
        { pos: 0, color: '#0B1020' },
        { pos: 1, color: '#4338CA' },
      ],
    });
    expect(d[1]!.motion?.bg).toBeUndefined();
    expect(d[1]!.motion?.build).toEqual({ effect: 'rise' });
    // 单页覆盖：build: none → null（关掉全篇默认），transition 换成 morph
    expect(d[2]!.motion?.build).toBeNull();
    expect(d[2]!.motion?.transition).toEqual({ type: 'morph', dur: 0.8 });
    expect(d[2]!.motion?.enter).toEqual({ effect: 'fade' });
    // 指令注释（含不认识的 anims 摘要）不进备注
    expect(d.map((x) => x.notes)).toEqual(['', '', '']);
  });

  it('Marp 的 `<!-- theme: x -->` 也是整份文档的主题', () => {
    const d = parseSlideDrafts('## 封面\n<!-- theme: aurora -->\n\n## 二\n- a');
    expect(d[0]!.theme).toBe('aurora');
    expect(d[0]!.notes).toBe('');
  });

  it('规划：build 让正文按段落单击出现，enter 让其余元素自动错开入场', () => {
    const [, points, compare] = parseSlideDrafts(DECK).map((x) => planSlide(x)[0]!);
    expect(points!.transition).toEqual({ type: 'push', dur: 0.8, dir: 'left' });
    expect(points!.anims).toEqual([
      { key: 'body', kind: 'in', effect: 'rise', trigger: 'click', dur: 0.5, delay: 0, by: 'para' },
    ]);
    expect(points!.anims!.every((a) => points!.elements.some((e) => e.key === a.key))).toBe(true);
    expect(compare!.transition).toEqual({ type: 'morph', dur: 0.8 });
    expect(compare!.anims!.map((a) => [a.trigger, a.effect, a.delay])).toEqual([
      ['with', 'fade', 0],
      ['with', 'fade', 0.08],
    ]);
  });

  it('解析切换 / 背景的各种写法', () => {
    expect(parseTransitionDirective('slide-up')).toEqual({ type: 'push', dur: 0.7, dir: 'up' });
    expect(parseTransitionDirective('fade 400ms')).toEqual({ type: 'fade', dur: 0.4 });
    expect(parseTransitionDirective('morph 0.3s')).toEqual({ type: 'morph', dur: 0.8 });
    expect(parseTransitionDirective('none')).toBeNull();
    expect(parseTransitionDirective('sparkle')).toBeUndefined();
    expect(parseBgDirective('#0b1020')).toEqual({ type: 'color', color: '#0B1020' });
    expect(parseBgDirective('gradient #111111 #222222 #333333 90')).toEqual({
      type: 'gradient',
      angle: 0,
      stops: [
        { pos: 0, color: '#111111' },
        { pos: 0.5, color: '#222222' },
        { pos: 1, color: '#333333' },
      ],
    });
    expect(parseBgDirective('url(/api/v1/files/f1)')).toEqual({
      type: 'image',
      src: '/api/v1/files/f1',
    });
    expect(parseBgDirective('none')).toBeNull();
    expect(parseBgDirective('javascript:alert(1)')).toBeUndefined();
  });

  it('主题 id 与别名', () => {
    expect(slideThemeById('Midnight')?.id).toBe('midnight');
    expect(slideThemeById('keynote')?.id).toBe('midnight');
    expect(slideThemeById('launch')?.id).toBe('midnight');
    expect(slideThemeById('gradient')?.id).toBe('aurora');
    expect(slideThemeById('default')?.id).toBe('simple');
    expect(slideThemeById('gaia')).toBeNull();
    expect(slideThemeById(undefined)).toBeNull();
  });
});

describe('buildSteps / visibilityAt', () => {
  const anim = (p: Partial<SlideAnim> & Pick<SlideAnim, 'id' | 'el'>): SlideAnim => ({
    kind: 'in',
    effect: 'fade',
    trigger: 'click',
    dur: 0.5,
    delay: 0,
    ...p,
  });

  const anims: SlideAnim[] = [
    anim({ id: 'a1', el: 'title', trigger: 'with', dur: 0.6 }),
    anim({ id: 'a2', el: 'body', by: 'para' }),
    anim({ id: 'a3', el: 'img', trigger: 'after', dur: 1 }),
    anim({ id: 'a4', el: 'logo', kind: 'out', trigger: 'with', delay: 0.2 }),
    anim({ id: 'a5', el: 'title', kind: 'emph', effect: 'pulse' }),
  ];
  const paras = (el: string) => (el === 'body' ? 3 : 1);

  it('第一个不是 click 时自动播放；by=para 的 click 每段一步；after / with 按上一个排时间', () => {
    const steps = buildSteps(anims, paras);
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.auto)).toEqual([true, false, false, false, false]);
    expect(steps[0]!.items.map((i) => targetKey(i.target))).toEqual(['title']);
    expect(steps[1]!.items.map((i) => targetKey(i.target))).toEqual(['body#0']);
    expect(steps[3]!.items.map((i) => [targetKey(i.target), i.start])).toEqual([
      ['body#2', 0],
      ['img', 0.5],
      ['logo', 0.7],
    ]);
    expect(steps[3]!.end).toBe(1.5);
    expect(steps[4]!.items.map((i) => i.anim.id)).toEqual(['a5']);
  });

  it('with / after 触发的按段落动画自动错开，不累加', () => {
    const steps = buildSteps(
      [anim({ id: 'b', el: 'body', by: 'para', trigger: 'with', dur: 0.6, delay: 0.1 })],
      paras,
    );
    expect(steps).toHaveLength(1);
    expect(steps[0]!.auto).toBe(true);
    expect(steps[0]!.items.map((i) => Math.round(i.start * 100) / 100)).toEqual([0.1, 0.2, 0.3]);
  });

  it('可见性：进入动画之前隐藏，退出动画之后隐藏，强调不影响', () => {
    const steps = buildSteps(anims, paras);
    const at = (n: number) => Object.fromEntries(visibilityAt(steps, n));
    expect(at(0)).toEqual({
      title: false,
      'body#0': false,
      'body#1': false,
      'body#2': false,
      img: false,
      logo: true,
    });
    expect(at(1)).toMatchObject({ title: true, 'body#0': false });
    expect(at(2)).toMatchObject({ 'body#0': true, 'body#1': false });
    expect(at(4)).toMatchObject({ 'body#2': true, img: true, logo: false });
    expect(at(5)).toEqual(at(4));
  });
});
