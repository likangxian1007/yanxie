import { describe, expect, it } from 'vitest';
import type { AgentContextUsage } from '@srh/shared';
import { contextView } from './context-meter';

const usage = (over: Partial<AgentContextUsage> = {}): AgentContextUsage => ({
  used: 20_000,
  window: 128_000,
  limit: 112_000,
  parts: { system: 8_000, tools: 4_000, messages: 8_000 },
  summarized: false,
  at: '2026-11-24T10:00:00.000Z',
  ...over,
});

describe('contextView', () => {
  it('按自动压缩线算百分比与剩余', () => {
    const v = contextView(usage());
    expect(v.percent).toBe(18);
    expect(v.level).toBe('ok');
    expect(v.left).toBe(92_000);
  });

  it('70% 起提醒，90% 起标满', () => {
    expect(contextView(usage({ used: 80_000 })).level).toBe('high');
    expect(contextView(usage({ used: 101_000 })).level).toBe('full');
  });

  it('超过压缩线时百分比封顶 100，剩余为 0', () => {
    const v = contextView(usage({ used: 130_000 }));
    expect(v.percent).toBe(100);
    expect(v.left).toBe(0);
    const total = v.segments.reduce((s, x) => s + x.share, 0);
    expect(total).toBeCloseTo(1, 5);
  });

  it('分段按估算比例分摊实际用量', () => {
    const v = contextView(usage({ used: 40_000 }));
    const [system, tools, messages] = v.segments;
    expect(system!.tokens).toBe(8_000);
    expect(system!.share).toBeCloseTo(16_000 / 112_000, 5);
    expect(tools!.share).toBeCloseTo(8_000 / 112_000, 5);
    expect(messages!.share).toBeCloseTo(16_000 / 112_000, 5);
  });

  it('没有拆分时分段为 0，不除零', () => {
    const v = contextView(usage({ parts: { system: 0, tools: 0, messages: 0 } }));
    expect(v.segments.every((s) => s.share === 0)).toBe(true);
  });
});
