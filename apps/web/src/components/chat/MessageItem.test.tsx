import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message, User } from '@srh/shared';
import { MessageItem } from './MessageItem';
import { StreamingMessage } from './StreamingMessage';
vi.mock('@/lib/project', () => ({
  useCoordinator: () => ({ id: 'coordinator' }),
  useMembers: () => ({ data: [] }),
}));
vi.mock('@/lib/messages', () => ({
  useDeleteMessage: () => ({}),
  useEditMessage: () => ({}),
  useToggleReaction: () => ({}),
}));
const me = { id: 'self', name: '同名成员' } as User;
const message = (authorId: string, kind: 'user' | 'agent' = 'user'): Message => ({
  id: 'msg_test',
  projectId: 'p',
  threadId: null,
  author: { id: authorId, name: '同名成员', kind },
  kind: 'text',
  body: '内容',
  meta: {},
  agentVisible: true,
  reactions: [],
  outputs: [],
  rootOfThreadId: null,
  editedAt: null,
  createdAt: '2026-10-27T00:00:00Z',
});
afterEach(cleanup);
describe('conversation identity and brand', () => {
  it('offers quote as an accessible toolbar icon without repeated body text', () => {
    const onQuote = vi.fn();
    const item = message('other');
    render(
      <MemoryRouter>
        <MessageItem projectId="p" message={item} me={me} onQuote={onQuote} />
      </MemoryRouter>,
    );
    const quote = screen.getByRole('button', { name: '引用到智能体对话' });
    expect(quote.textContent).toBe('');
    fireEvent.click(quote);
    expect(onQuote).toHaveBeenCalledWith(item);
    expect(screen.getByRole('button', { name: '更多操作' }).closest('.absolute')).toHaveClass(
      'top-0',
    );
  });
  it('触屏长按 450ms 才出操作条，点别处收起；滑动 / 鼠标不触发', () => {
    vi.useFakeTimers();
    try {
      render(
        <MemoryRouter>
          <div>
            <MessageItem projectId="p" message={message('self')} me={me} />
            <button type="button">别处</button>
          </div>
        </MemoryRouter>,
      );
      const article = screen.getByRole('article');
      const bar = screen.getByRole('button', { name: '更多操作' }).closest('[data-msg-actions]')!;
      // 平时隐藏且点不到；悬停 / 长按 / 键盘焦点才出现
      expect(bar).toHaveClass(
        'opacity-0',
        'pointer-events-none',
        'group-data-[actions]/msg:opacity-100',
      );
      expect(bar).toHaveClass('group-has-[:focus-visible]/msg:opacity-100');

      const body = screen.getByText('内容');
      // 鼠标按住不算
      fireEvent.pointerDown(body, { pointerType: 'mouse', isPrimary: true });
      vi.advanceTimersByTime(600);
      expect(article).not.toHaveAttribute('data-actions');
      // 手指按下后滑走（滚动）不算
      fireEvent.pointerDown(body, {
        pointerType: 'touch',
        isPrimary: true,
        clientX: 0,
        clientY: 0,
      });
      fireEvent.pointerMove(body, { pointerType: 'touch', clientX: 0, clientY: 30 });
      vi.advanceTimersByTime(600);
      expect(article).not.toHaveAttribute('data-actions');
      // 按住不到 450ms 就松开不算
      fireEvent.pointerDown(body, { pointerType: 'touch', isPrimary: true });
      vi.advanceTimersByTime(300);
      fireEvent.pointerUp(body, { pointerType: 'touch' });
      vi.advanceTimersByTime(600);
      expect(article).not.toHaveAttribute('data-actions');
      // 长按
      fireEvent.pointerDown(body, { pointerType: 'touch', isPrimary: true });
      act(() => vi.advanceTimersByTime(450));
      expect(article).toHaveAttribute('data-actions');
      // 点操作条里的按钮不收起
      fireEvent.pointerDown(screen.getByRole('button', { name: '更多操作' }));
      expect(article).toHaveAttribute('data-actions');
      // 点别处收起
      fireEvent.pointerDown(screen.getByRole('button', { name: '别处' }));
      expect(article).not.toHaveAttribute('data-actions');
    } finally {
      vi.useRealTimers();
    }
  });
  it('aligns the current user by ID, not display name', () => {
    const view = render(
      <MemoryRouter>
        <MessageItem projectId="p" message={message('self')} me={me} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('article')).toHaveClass('flex-row-reverse');
    view.rerender(
      <MemoryRouter>
        <MessageItem projectId="p" message={message('other')} me={me} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('article')).not.toHaveClass('flex-row-reverse');
  });
  it('uses the same circular brand for personal assistant history and streaming', () => {
    const view = render(
      <MemoryRouter>
        <MessageItem projectId="p" message={message('personal-agent', 'agent')} me={me} />
      </MemoryRouter>,
    );
    const historical = view.container.querySelector('[data-kind="agent"] svg')?.outerHTML;
    expect(historical).toContain('viewBox="0 0 40 40"');
    view.rerender(<StreamingMessage name="个人智能体" kind="agent" text="正在整理" />);
    expect(view.container.querySelector('[data-kind="agent"] svg')?.outerHTML).toBe(historical);
    expect(view.container.querySelector('.lucide-sparkles')).toBeNull();
  });
});
