import { describe, expect, it } from 'vitest';
import { wakeSummary } from './live-activity';

describe('wakeSummary', () => {
  it('子 agent 交回时不露出信封标签', () => {
    const text =
      '<wake reason="subagent" current-time="x"><subagent-finished id="sub_1" name="lit-a" status="done" tool-calls="3" trust="relay"><task>t</task></subagent-finished></wake>';
    expect(wakeSummary(text)).toBe('子 agent lit-a 交回了结论');
    expect(wakeSummary('<wake reason="mention">你好</wake>')).not.toContain('<wake');
  });
});
