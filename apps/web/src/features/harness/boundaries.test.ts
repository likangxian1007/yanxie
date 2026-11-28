import { describe, expect, it } from 'vitest';
import type { Boundary, Project } from '@srh/shared';
import { boundariesIn, splitBlock } from './boundaries';

const r = (id: string, threadId: string | null): Boundary => ({
  id,
  text: id,
  block: [],
  threadId,
  via: 'member',
  userId: null,
  messageId: null,
  at: '2026-11-24T10:00:00.000Z',
});

describe('常驻规则', () => {
  it('拦截词：中英文逗号、分号、顿号、换行都能分隔，去引号去重', () => {
    expect(splitBlock('123, abc；“x y”、「z」\nabc')).toEqual(['123', 'abc', 'x y', 'z']);
    expect(splitBlock('  ')).toEqual([]);
  });

  it('设置里只看课题的；线程里看课题的加本线程的', () => {
    const project = {
      agentSettings: { boundaries: [r('p', null), r('a', 'thr_a'), r('b', 'thr_b')] },
    } as unknown as Project;
    expect(boundariesIn(project, null).map((x) => x.id)).toEqual(['p']);
    expect(boundariesIn(project, 'thr_a').map((x) => x.id)).toEqual(['p', 'a']);
    expect(boundariesIn(undefined, 'thr_a')).toEqual([]);
  });
});
