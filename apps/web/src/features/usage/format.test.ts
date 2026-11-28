import { describe, expect, it } from 'vitest';
import type { ProjectUsage, UsageThreadRow } from '@srh/shared';
import {
  formatCompact,
  formatPercent,
  rowLabel,
  shortModel,
  sortRows,
  usageSummaryText,
} from './format';

const row = (over: Partial<UsageThreadRow> & { key: string }): UsageThreadRow => ({
  kind: 'thread',
  threadId: `thr_${over.key}`,
  title: over.key,
  note: null,
  model: null,
  lastActiveAt: null,
  sessions: 0,
  share: 0,
  input: 0,
  output: 0,
  cached: 0,
  tokens: 0,
  hitRate: null,
  credits: 0,
  requests: 0,
  ...over,
});

describe('formatCompact', () => {
  it('中文按万 / 亿缩写', () => {
    expect(formatCompact(0, 'zh')).toBe('0');
    expect(formatCompact(9999, 'zh')).toBe('9,999');
    expect(formatCompact(36_000, 'zh')).toBe('3.6万');
    expect(formatCompact(36_700_000, 'zh')).toBe('3670万');
    expect(formatCompact(99_990_000, 'zh')).toBe('9999万');
    expect(formatCompact(99_996_000, 'zh')).toBe('1亿');
    expect(formatCompact(123_000_000, 'zh')).toBe('1.2亿');
    expect(formatCompact(-45_000, 'zh')).toBe('-4.5万');
  });

  it('英文按 k / M / B 缩写，进位换档', () => {
    expect(formatCompact(999, 'en')).toBe('999');
    expect(formatCompact(1_234, 'en')).toBe('1.2k');
    expect(formatCompact(999_960, 'en')).toBe('1M');
    expect(formatCompact(36_700_000, 'en')).toBe('36.7M');
    expect(formatCompact(250_000_000, 'en')).toBe('250M');
    expect(formatCompact(2_500_000_000, 'en')).toBe('2.5B');
  });

  it('非数显示破折号', () => {
    expect(formatCompact(Number.NaN, 'zh')).toBe('—');
  });
});

describe('formatPercent', () => {
  it('取整、极小值、空值', () => {
    expect(formatPercent(0.374)).toBe('37%');
    expect(formatPercent(1)).toBe('100%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.001)).toBe('<1%');
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(Number.NaN)).toBe('—');
  });
});

describe('shortModel / rowLabel', () => {
  it('只留模型名最后一段', () => {
    expect(shortModel('deepseek/deepseek-chat')).toBe('deepseek-chat');
    expect(shortModel('openrouter/anthropic/claude-sonnet-5.5')).toBe('claude-sonnet-5.5');
    expect(shortModel(null)).toBe('');
  });

  it('各类行的显示名', () => {
    expect(rowLabel(row({ key: 'c', kind: 'coordinator', title: null }))).toBe('协调者');
    expect(rowLabel(row({ key: 'p', kind: 'personal', title: null }))).toBe('我的个人会话');
    expect(rowLabel(row({ key: 'o', kind: 'other', title: null, note: 'library' }))).toBe('文献库');
    expect(rowLabel(row({ key: 'o2', kind: 'other', title: null, note: 'xyz' }))).toBe('其他调用');
    expect(rowLabel(row({ key: 't', title: '' }))).toBe('未命名线程');
  });
});

describe('sortRows', () => {
  const rows = [
    row({ key: 'a', share: 0.2, tokens: 200, credits: 9, lastActiveAt: '2026-11-20T00:00:00Z' }),
    row({ key: 'coord', kind: 'coordinator', share: 0.1, tokens: 100 }),
    row({ key: 'b', share: 0.7, tokens: 700, credits: 1, lastActiveAt: '2026-11-01T00:00:00Z' }),
  ];
  it('协调者始终第一行，其余按所选方式', () => {
    expect(sortRows(rows, 'share').map((r) => r.key)).toEqual(['coord', 'b', 'a']);
    expect(sortRows(rows, 'tokens').map((r) => r.key)).toEqual(['coord', 'b', 'a']);
    expect(sortRows(rows, 'credits').map((r) => r.key)).toEqual(['coord', 'a', 'b']);
    expect(sortRows(rows, 'recent').map((r) => r.key)).toEqual(['coord', 'a', 'b']);
  });
  it('不改原数组', () => {
    sortRows(rows, 'credits');
    expect(rows[0]!.key).toBe('a');
  });
});

describe('usageSummaryText', () => {
  it('复制的汇总包含关键数字', () => {
    const amounts = {
      input: 30_000,
      output: 6_000,
      cached: 24_000,
      tokens: 36_000,
      hitRate: 0.8,
      credits: 1234,
      requests: 12,
    };
    const u: ProjectUsage = {
      projectId: 'prj',
      range: '7d',
      since: null,
      generatedAt: '2026-11-24T00:00:00Z',
      billingEnabled: true,
      membersDetailed: true,
      totals: {
        ...amounts,
        threads: 3,
        coordinatorShare: 0.25,
        creditsTeam: 1000,
        creditsPersonal: 234,
      },
      models: [{ ...amounts, model: 'deepseek/deepseek-chat', share: 1 }],
      threads: [],
      members: [],
      days: [],
    };
    const text = usageSummaryText(u, '图对比学习');
    expect(text).toContain('图对比学习');
    expect(text).toContain('最近 7 天');
    expect(text).toContain('线程：3');
    expect(text).toContain('3.6万');
    expect(text).toContain('80%');
    expect(text).toContain('25%');
    expect(text).toContain('1,234');
    expect(text).toContain('deepseek-chat');
  });
});
