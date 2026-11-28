import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PANEL_VIEWS,
  dropPanelView,
  effectivePanelTab,
  movePanelView,
  neighborPanelTab,
  normalizePanelViews,
  togglePanelView,
  visiblePanelTabs,
} from './panel-views';

const ids = (v: { id: string }[]) => v.map((x) => x.id);

describe('辅助面板标签', () => {
  it('默认四个标签显示、产出默认收在「+」里，线程在最前', () => {
    expect(normalizePanelViews(null)).toEqual(DEFAULT_PANEL_VIEWS);
    expect(ids(normalizePanelViews(null))).toEqual([
      'threads',
      'todos',
      'activity',
      'usage',
      'outputs',
    ]);
    expect(visiblePanelTabs(normalizePanelViews(null))).toEqual([
      'threads',
      'todos',
      'activity',
      'usage',
    ]);
  });

  it('整理保存的顺序：去重、丢掉不认识的、补上新标签、线程固定最前且显示', () => {
    const saved = [
      { id: 'activity', shown: false },
      { id: 'threads', shown: false },
      { id: 'nope', shown: true },
      { id: 'activity', shown: true },
      { id: 'usage', shown: true },
    ];
    const v = normalizePanelViews(saved);
    expect(ids(v)).toEqual(['threads', 'activity', 'todos', 'usage', 'outputs']);
    // 以前存过偏好的账号：新加的产出补进来时是隐藏的
    expect(v.find((x) => x.id === 'outputs')?.shown).toBe(false);
    expect(v[0]).toEqual({ id: 'threads', shown: true });
    expect(v.find((x) => x.id === 'activity')?.shown).toBe(false);
    expect(normalizePanelViews('garbage')).toEqual(DEFAULT_PANEL_VIEWS);
  });

  it('显隐、上下移动、拖放都不动线程', () => {
    const base = normalizePanelViews(null);
    const hidden = togglePanelView(base, 'todos');
    expect(visiblePanelTabs(hidden)).toEqual(['threads', 'activity', 'usage']);
    expect(togglePanelView(base, 'threads')).toEqual(base);
    expect(ids(movePanelView(base, 'usage', -1))).toEqual([
      'threads',
      'todos',
      'usage',
      'activity',
      'outputs',
    ]);
    expect(ids(movePanelView(base, 'todos', -1))).toEqual(ids(base));
    expect(ids(movePanelView(base, 'threads', 1))).toEqual(ids(base));
    expect(ids(dropPanelView(base, 'usage', 'todos'))).toEqual([
      'threads',
      'usage',
      'todos',
      'activity',
      'outputs',
    ]);
    expect(ids(dropPanelView(base, 'todos', 'usage'))).toEqual([
      'threads',
      'activity',
      'usage',
      'todos',
      'outputs',
    ]);
    expect(ids(dropPanelView(base, 'usage', 'threads'))).toEqual([
      'threads',
      'usage',
      'todos',
      'activity',
      'outputs',
    ]);
  });

  it('想看的标签被隐藏时回到线程；方向键循环', () => {
    const v = togglePanelView(normalizePanelViews(null), 'usage');
    expect(effectivePanelTab('usage', v)).toBe('threads');
    expect(effectivePanelTab('todos', v)).toBe('todos');
    const tabs = visiblePanelTabs(v);
    expect(neighborPanelTab(tabs, 'activity', 'ArrowRight')).toBe('threads');
    expect(neighborPanelTab(tabs, 'threads', 'ArrowLeft')).toBe('activity');
    expect(neighborPanelTab(tabs, 'todos', 'End')).toBe('activity');
    expect(neighborPanelTab(tabs, 'todos', 'Home')).toBe('threads');
    expect(neighborPanelTab(tabs, 'todos', 'a')).toBeNull();
  });
});
