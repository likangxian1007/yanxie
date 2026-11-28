import { describe, expect, it } from 'vitest';
import type { GoalState, ModelCatalog } from '@srh/shared';
import { GOAL_BADGE, goalOf, goalSummary, goalToggle } from './goal';
import { followsProjectDefault, projectDefaultModelId, showMaxEffortNotice } from './model-utils';

const goal = (patch: Partial<GoalState> = {}): GoalState => ({
  text: '完成三组消融实验',
  status: 'active',
  note: null,
  setBy: null,
  setAt: null,
  ...patch,
});

describe('持续目标的展示', () => {
  it('没有目标返回 null；旧服务端只有 goal 字符串时按推进中', () => {
    expect(goalOf(null)).toBeNull();
    expect(goalOf({ goal: null, goalState: null })).toBeNull();
    expect(goalOf({ goal: '写方法部分' })).toMatchObject({ text: '写方法部分', status: 'active' });
    expect(goalOf({ goal: 'x', goalState: goal({ status: 'paused' }) })?.status).toBe('paused');
  });

  it('一行摘要：受阻带原因，暂停带前缀，多余空白压成一个', () => {
    expect(goalSummary(goal({ text: '完成\n三组   实验' }))).toBe('完成 三组 实验');
    expect(goalSummary(goal({ status: 'blocked', note: '缺数据集授权' }))).toBe(
      '受阻：缺数据集授权',
    );
    expect(goalSummary(goal({ status: 'blocked' }))).toBe('完成三组消融实验');
    expect(goalSummary(goal({ status: 'paused' }))).toBe('已暂停 · 完成三组消融实验');
  });

  it('徽标与暂停 / 继续按钮', () => {
    expect(GOAL_BADGE.active).toEqual({ label: '推进中', tone: 'accent' });
    expect(GOAL_BADGE.blocked.tone).toBe('warning');
    expect(goalToggle('active')).toEqual({ next: 'paused', label: '暂停目标' });
    expect(goalToggle('paused').next).toBe('active');
    expect(goalToggle('blocked').next).toBe('active');
  });
});

const catalog: ModelCatalog = {
  defaultModel: 'ds/flash',
  defaultEffort: 'high',
  providers: [
    {
      id: 'ds',
      name: 'DeepSeek',
      source: 'env',
      baseUrl: 'https://api.deepseek.com',
      hasApiKey: true,
      enabled: true,
      thinkingFormat: 'deepseek',
      models: [
        {
          id: 'ds/flash',
          model: 'flash',
          name: 'Flash',
          description: null,
          efforts: ['off', 'high', 'max'],
          defaultEffort: 'high',
        },
        {
          id: 'ds/pro',
          model: 'pro',
          name: 'Pro',
          description: null,
          efforts: ['off', 'high', 'max'],
          defaultEffort: 'high',
        },
      ],
    },
  ] as ModelCatalog['providers'],
};

describe('课题默认模型', () => {
  it('按角色取默认；没设或已下线时回到部署默认；个人会话没有课题默认', () => {
    const settings = { coordinatorModel: 'ds/pro', threadModel: 'gone/x' };
    expect(projectDefaultModelId(catalog, settings, 'coordinator')).toBe('ds/pro');
    expect(projectDefaultModelId(catalog, settings, 'thread')).toBe('ds/flash');
    expect(projectDefaultModelId(catalog, {}, 'coordinator')).toBe('ds/flash');
    expect(projectDefaultModelId(catalog, settings, 'personal')).toBeNull();
    expect(projectDefaultModelId(undefined, settings, 'thread')).toBeNull();
  });

  it('是否跟随：有 modelPinned 看它；旧服务端按是否等于默认推断', () => {
    expect(
      followsProjectDefault({ role: 'thread', model: 'ds/pro', modelPinned: false }, 'ds/flash'),
    ).toBe(true);
    expect(
      followsProjectDefault({ role: 'thread', model: 'ds/flash', modelPinned: true }, 'ds/flash'),
    ).toBe(false);
    expect(followsProjectDefault({ role: 'thread', model: 'ds/flash' }, 'ds/flash')).toBe(true);
    expect(followsProjectDefault({ role: 'thread', model: 'ds/pro' }, 'ds/flash')).toBe(false);
    expect(
      followsProjectDefault(
        { role: 'personal', model: 'ds/flash', modelPinned: false },
        'ds/flash',
      ),
    ).toBe(false);
  });

  it('最高强度提醒：只在 max 且这个会话没关过时显示', () => {
    expect(showMaxEffortNotice('max', null, 'agt_1')).toBe(true);
    expect(showMaxEffortNotice('max', 'agt_1', 'agt_1')).toBe(false);
    expect(showMaxEffortNotice('max', 'agt_1', 'agt_2')).toBe(true);
    expect(showMaxEffortNotice('high', null, 'agt_1')).toBe(false);
  });
});
