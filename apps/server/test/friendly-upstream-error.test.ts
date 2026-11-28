import { describe, expect, it } from 'vitest';
import { AGENT_MAX_OUTPUT_TOKENS, friendlyUpstreamError } from '../src/agents/llm/complete';

describe('friendlyUpstreamError', () => {
  it('OpenRouter 402 额度不足翻成人话，不带上游原文和链接', () => {
    const err = Object.assign(
      new Error(
        '402 This request requires more credits, or fewer max_tokens. You requested up to 131072 tokens, but can only afford 15104. To increase, visit https://openrouter.ai/settings/credits',
      ),
      { status: 402 },
    );
    const msg = friendlyUpstreamError(err);
    expect(msg).toContain('DeepSeek');
    expect(msg).not.toMatch(/openrouter|131072/iu);
  });

  it('只有消息文本、没有 status 也能认出', () => {
    expect(friendlyUpstreamError(new Error('requires more credits'))).not.toBeNull();
  });

  it('其它错误保留原文', () => {
    expect(friendlyUpstreamError(new Error('500 upstream timeout'))).toBeNull();
  });

  it('输出上限合理', () => {
    expect(AGENT_MAX_OUTPUT_TOKENS).toBeLessThanOrEqual(32_768);
    expect(AGENT_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(8_192);
  });
});
