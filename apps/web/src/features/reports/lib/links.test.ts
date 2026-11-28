import { expect, it } from 'vitest';
import { isExperimentLogRef } from './links';

it('只拦截实验日志引用', () => {
  expect(isExperimentLogRef('#elg_01ABC')).toBe(true);
  for (const ref of ['#rev_01ABC', '#tdo_01ABC', '#thr_01ABC', '#本周进展', null])
    expect(isExperimentLogRef(ref)).toBe(false);
});
