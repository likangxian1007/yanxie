import { describe, expect, it } from 'vitest';
import { ANIM_EFFECTS, type AnimKind, type SlideAnim } from '@srh/shared';
import {
  defaultTransitionKeyframes,
  effectKeyframes,
  fxDuration,
  MOTION_EASE,
  transitionKeyframes,
  type FxContext,
} from './motionFx';

const ctx: FxContext = { pageW: 960, pageH: 540, box: { x: 100, y: 200, w: 300, h: 100, rot: 0 } };

function anim(kind: AnimKind, effect: string, extra: Partial<SlideAnim> = {}): SlideAnim {
  return {
    id: 'a',
    el: 'e',
    kind,
    effect: effect as SlideAnim['effect'],
    trigger: 'click',
    dur: 0.6,
    delay: 0,
    ...extra,
  };
}

/** '12pt 34pt' → [12, 34] */
function parseTranslate(v: unknown): [number, number] {
  const m = /^(-?[\d.]+)pt (-?[\d.]+)pt$/u.exec(String(v));
  if (!m) throw new Error(`bad translate ${String(v)}`);
  return [Number(m[1]), Number(m[2])];
}

describe('effectKeyframes', () => {
  const all = (Object.keys(ANIM_EFFECTS) as AnimKind[]).flatMap((kind) =>
    (ANIM_EFFECTS[kind] as readonly string[]).map((effect): [AnimKind, string] => [kind, effect]),
  );

  it.each(all)('%s/%s 生成关键帧，不用 transform（与元素自身旋转叠加）', (kind, effect) => {
    const fx = effectKeyframes(anim(kind, effect), ctx, false);
    expect(fx.keyframes.length).toBeGreaterThanOrEqual(2);
    expect(fx.easing).toBeTruthy();
    for (const k of fx.keyframes) expect(k).not.toHaveProperty('transform');
  });

  it.each(all)('%s/%s 在减少动态效果时只改透明度', (kind, effect) => {
    const fx = effectKeyframes(anim(kind, effect), ctx, true);
    for (const k of fx.keyframes) {
      for (const key of Object.keys(k)) expect(['opacity', 'offset', 'easing']).toContain(key);
    }
  });

  it('caps reduced durations at 200ms', () => {
    expect(fxDuration(0.6, true)).toBe(0.2);
    expect(fxDuration(0.1, true)).toBe(0.1);
    expect(fxDuration(0.6, false)).toBe(0.6);
  });

  it('fly enters from a short offset, never from off the page', () => {
    const left = effectKeyframes(anim('in', 'fly', { dir: 'left' }), ctx, false);
    const [lx, ly] = parseTranslate(left.keyframes[0]?.translate);
    expect(ly).toBe(0);
    expect(lx).toBeGreaterThan(0);
    expect(lx).toBeLessThanOrEqual(64);
    expect(parseTranslate(left.keyframes.slice(-1)[0]?.translate)).toEqual([0, 0]);
    const right = effectKeyframes(anim('in', 'fly', { dir: 'right' }), ctx, false);
    const [rx] = parseTranslate(right.keyframes[0]?.translate);
    expect(rx).toBeLessThan(0);
    expect(rx).toBeGreaterThanOrEqual(-64);
  });

  it('fly out moves a short way along the direction and fades', () => {
    const fx = effectKeyframes(anim('out', 'fly', { dir: 'left' }), ctx, false);
    const last = fx.keyframes.slice(-1)[0];
    const [x] = parseTranslate(last?.translate);
    expect(x).toBeLessThan(0);
    expect(x).toBeGreaterThanOrEqual(-64);
    expect(last?.opacity).toBe(0);
    expect(fx.easing).toBe(MOTION_EASE.exit);
  });

  it('entrances never scale up from zero', () => {
    for (const e of ['zoom', 'pop', 'spin-in']) {
      const fx = effectKeyframes(anim('in', e), ctx, false);
      const s = Number(String(fx.keyframes[0]?.scale ?? '1').split(' ')[0]);
      expect(s).toBeGreaterThanOrEqual(0.9);
      expect(fx.keyframes.slice(-1)[0]?.scale).toBe('1');
    }
  });

  it('spin-in only turns a few degrees', () => {
    const fx = effectKeyframes(anim('in', 'spin-in'), ctx, false);
    expect(Math.abs(parseFloat(String(fx.keyframes[0]?.rotate)))).toBeLessThanOrEqual(8);
  });

  it('wipe sweeps a soft-edged mask in from the start side', () => {
    const fx = effectKeyframes(anim('in', 'wipe', { dir: 'right' }), ctx, false);
    expect(String(fx.keyframes[0]?.maskImage)).toContain('linear-gradient(90deg');
    expect(fx.keyframes[0]?.maskPosition).toBe('100% 0%');
    expect(fx.keyframes.slice(-1)[0]?.maskPosition).toBe('0% 0%');
  });
});

describe('transitionKeyframes', () => {
  it('push left: new page enters from the right, the old page moves less (parallax), back mirrors it', () => {
    const fwd = transitionKeyframes({ type: 'push', dur: 0.7, dir: 'left' }, false, false);
    expect(fwd.enter.keyframes[0]?.translate).toBe('100% 0%');
    expect(fwd.exit.keyframes.slice(-1)[0]?.translate).toBe('-28% 0%');
    const back = transitionKeyframes({ type: 'push', dur: 0.7, dir: 'left' }, true, false);
    expect(back.enter.keyframes[0]?.translate).toBe('-100% 0%');
    expect(back.exit.keyframes.slice(-1)[0]?.translate).toBe('28% 0%');
  });

  it('cover and zoom put the outgoing page on top when going back', () => {
    expect(transitionKeyframes({ type: 'cover', dur: 0.7 }, false, false).exitOnTop).toBeFalsy();
    expect(transitionKeyframes({ type: 'cover', dur: 0.7 }, true, false).exitOnTop).toBe(true);
    expect(transitionKeyframes({ type: 'zoom', dur: 0.7 }, true, false).exitOnTop).toBe(true);
  });

  it('zoom is a shallow depth change (0.96 → 1), not a big scale', () => {
    const fx = transitionKeyframes({ type: 'zoom', dur: 0.7 }, false, false);
    expect(fx.enter.keyframes[0]?.scale).toBe('0.96');
    expect(fx.exit.keyframes.slice(-1)[0]?.scale).toBe('1.04');
  });

  it('flip is a restrained 3D tilt with a cross-fade, not a 180° turn', () => {
    const fx = transitionKeyframes({ type: 'flip', dur: 0.7, dir: 'left' }, false, false);
    const t = String(fx.enter.keyframes[0]?.transform);
    expect(t).toContain('perspective(');
    expect(t).toContain('rotateY(-8deg)');
    expect(fx.enter.keyframes[0]?.opacity).toBe(0);
    const up = transitionKeyframes({ type: 'flip', dur: 0.7, dir: 'up' }, false, false);
    expect(String(up.enter.keyframes[0]?.transform)).toContain('rotateX(');
  });

  it('the default transition is a cross-fade with a light blur bridge', () => {
    const fx = defaultTransitionKeyframes(false, false);
    expect(fx.enter.keyframes[0]?.filter).toBe('blur(2px)');
    expect(fx.enter.keyframes[0]?.opacity).toBe(0);
    // 旧页在下面不变透明，中途不会透出黑底
    expect(fx.exit.keyframes.some((k) => 'opacity' in k)).toBe(false);
  });

  it('reduced motion is a plain cross-fade', () => {
    for (const type of ['push', 'wipe', 'cover', 'zoom', 'flip', 'blur', 'fade'] as const) {
      const fx = transitionKeyframes({ type, dur: 0.7 }, false, true);
      expect(fx.enter.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
      expect(fx.exitOnTop).toBeFalsy();
    }
    expect(defaultTransitionKeyframes(false, true).enter.keyframes).toEqual([
      { opacity: 0 },
      { opacity: 1 },
    ]);
  });
});
