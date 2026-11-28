import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Composer } from './Composer';

/**
 * 窄容器（辅助面板 320–400px、手机）排版靠容器查询，jsdom 不算样式；
 * 这里锁住结构上的保证：工具区可收缩、发送 / 停止按钮在它外面且不收缩，提示始终能被读屏读到。
 */
describe('Composer 工具行', () => {
  function setup(props: Partial<Parameters<typeof Composer>[0]> = {}) {
    render(
      <Composer
        value="你好"
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        inline
        toolbar={<button type="button">很长很长的工具按钮</button>}
        {...props}
      />,
    );
  }

  it('Composer 自身是容器查询的容器，工具区可收缩，发送按钮不收缩', () => {
    setup();
    const send = screen.getByRole('button', { name: '发送' });
    const tool = screen.getByRole('button', { name: '很长很长的工具按钮' });
    const group = tool.parentElement!;
    expect(group).toHaveClass('min-w-0', 'flex-1', 'overflow-x-clip');
    expect(group).not.toContainElement(send);
    expect(send).toHaveClass('shrink-0');
    expect(send.closest('form')).toHaveClass('@container/composer');
  });

  it('工作中：停止按钮同样在工具区外、不收缩', () => {
    setup({ value: '', onStop: vi.fn() });
    const stop = screen.getByRole('button', { name: '停止智能体回复' });
    expect(stop).toHaveClass('shrink-0');
    expect(
      screen.getByRole('button', { name: '很长很长的工具按钮' }).parentElement,
    ).not.toContainElement(stop);
    expect(screen.queryByRole('button', { name: '发送' })).toBeNull();
  });

  it('工作中有字：同一位置换成发送，停止藏起来（inert、读屏读不到）', () => {
    const onStop = vi.fn();
    setup({ value: '再补一句', onStop });
    const send = screen.getByRole('button', { name: '发送' });
    expect(send).toBeEnabled();
    expect(screen.queryByRole('button', { name: '停止智能体回复' })).toBeNull();
    const stop = screen.getByRole('button', { name: '停止智能体回复', hidden: true });
    // 两个按钮叠在同一格里，不再并排
    expect(stop.parentElement!.parentElement).toBe(send.parentElement!.parentElement);
    expect(stop.parentElement).toHaveAttribute('inert');
    expect(stop.parentElement).toHaveClass('pointer-events-none');
  });

  it('工作中没字：只露出停止，发送藏起来', () => {
    setup({ value: '  ', onStop: vi.fn() });
    expect(screen.getByRole('button', { name: '停止智能体回复' })).toBeVisible();
    const send = screen.getByRole('button', { name: '发送', hidden: true });
    expect(send.parentElement).toHaveAttribute('inert');
  });

  it('快捷键提示窄时视觉隐藏，但仍是输入框的描述', () => {
    setup();
    const input = screen.getByRole('textbox', { name: '给协调者的消息' });
    const hint = document.getElementById(input.getAttribute('aria-describedby')!)!;
    expect(hint).toHaveTextContent('Enter 发送 · Shift + Enter 换行');
    expect(hint).toHaveClass('sr-only', '@min-[42rem]/composer:not-sr-only');
  });
});
