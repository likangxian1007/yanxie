import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AgentContextUsage } from '@srh/shared';
import { ContextMeter } from './ContextMeter';

const usage = (over: Partial<AgentContextUsage> = {}): AgentContextUsage => ({
  used: 20_000,
  window: 128_000,
  limit: 112_000,
  parts: { system: 8_000, tools: 4_000, messages: 8_000 },
  summarized: false,
  at: '2026-11-24T10:00:00.000Z',
  ...over,
});

describe('ContextMeter', () => {
  it('圆环显示百分比，点开看拆分和离自动压缩还有多远，可以立即压缩', () => {
    const onCompact = vi.fn();
    render(<ContextMeter usage={usage()} name="协调者" canCompact onCompact={onCompact} />);
    fireEvent.click(screen.getByRole('button', { name: '上下文占用 18%' }));
    expect(screen.getByText('协调者的上下文用了 18%')).toBeInTheDocument();
    expect(screen.getByText('工具定义')).toBeInTheDocument();
    expect(screen.getByText(/用到 11.2 万 时会在下一轮开始前自动压缩/u)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '立即压缩' }));
    expect(onCompact).toHaveBeenCalledOnce();
  });

  it('快满时提示会自动压缩；刚压缩过标明占用待更新；不能压缩时说明原因', () => {
    render(
      <ContextMeter
        usage={usage({ used: 105_000, summarized: true })}
        name="研协"
        canCompact={false}
        compactHint="agent 正在工作，这一轮结束后再压缩"
        onCompact={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '上下文占用 94%' }));
    expect(screen.getByText(/快满了/u)).toBeInTheDocument();
    expect(screen.getByText(/较早的对话已经压缩成摘要/u)).toBeInTheDocument();
    expect(screen.getByText('agent 正在工作，这一轮结束后再压缩')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '立即压缩' })).toBeDisabled();
  });

  it('刚压缩过：提示占用待更新，不再说快满了', () => {
    render(
      <ContextMeter
        usage={usage({ used: 105_000, summarized: true, stale: true })}
        name="协调者"
        canCompact
        onCompact={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '上下文占用 94%' }));
    expect(screen.getByText('刚压缩或清空过，下一次回复后这里会更新。')).toBeInTheDocument();
    expect(screen.queryByText(/快满了/u)).toBeNull();
  });
});
