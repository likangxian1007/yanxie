import { describe, expect, it } from 'vitest';
import { draftJustEnded, useRealtimeStore } from './realtime-store';

/** 流式草稿 → 正式消息的交接：正式消息据此跳过入场动画 */
describe('draftJustEnded', () => {
  const store = () => useRealtimeStore.getState();
  const delta = (sessionId: string, text: string) =>
    store().appendDelta({ sessionId, threadId: null, turnId: 't1', delta: text });

  it('屏幕上有字的草稿刚清掉：2 秒内算交接，之后不算', () => {
    delta('agt_a', '正在整理');
    const before = Date.now();
    store().clearDraft('agt_a');
    expect(draftJustEnded('agt_a', before + 500)).toBe(true);
    // 只读：StrictMode 下初始化调两次也得到同一个结果
    expect(draftJustEnded('agt_a', before + 500)).toBe(true);
    expect(draftJustEnded('agt_a', before + 5000)).toBe(false);
  });

  it('没出现过草稿（或草稿还没字）不算交接', () => {
    expect(draftJustEnded('agt_never')).toBe(false);
    delta('agt_b', '');
    store().clearDraft('agt_b');
    expect(draftJustEnded('agt_b')).toBe(false);
  });
});
