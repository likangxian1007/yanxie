import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message, Thread, User } from '@srh/shared';
import { MessageItem } from './MessageItem';

vi.mock('@/lib/project', () => ({
  useCoordinator: () => ({ id: 'coordinator' }),
  useMembers: () => ({ data: [] }),
}));
vi.mock('@/lib/messages', () => ({
  useDeleteMessage: () => ({}),
  useEditMessage: () => ({}),
  useToggleReaction: () => ({}),
  useSteerQueued: () => ({}),
  useWithdrawQueued: () => ({}),
}));

const me = { id: 'self', name: '成员' } as User;
const root: Message = {
  id: 'msg_root',
  projectId: 'p',
  threadId: null,
  author: { id: 'self', name: '成员', kind: 'user' },
  kind: 'text',
  body: '研究审美判断',
  meta: {},
  agentVisible: true,
  reactions: [],
  outputs: [],
  rootOfThreadId: 'thr_1',
  editedAt: null,
  createdAt: '2026-10-30T00:00:00Z',
};
const delivery = (id: string, body: string) => ({
  messageId: id,
  body,
  outputs: [],
  createdAt: '2026-10-30T00:00:00Z',
});
const thread = (recentDeliveries: ReturnType<typeof delivery>[]) =>
  ({
    id: 'thr_1',
    projectId: 'p',
    title: '审美判断研究',
    kind: 'topic',
    status: 'idle',
    statusText: '',
    resolved: false,
    replyCount: 3,
    forwardedAt: null,
    agentSessionId: null,
    lastActivityAt: '2026-10-30T00:00:00Z',
    createdAt: '2026-10-30T00:00:00Z',
    recentDeliveries,
  }) as unknown as Thread;

function renderRoot(t: Thread) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/p/p']}>
        <Routes>
          <Route
            path="/p/:projectId"
            element={
              <MessageItem
                projectId="p"
                message={root}
                me={me}
                thread={t}
                threadHref="/p/p/threads/thr_1"
                readOnly
              />
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe('时间线线程卡片下的「查看这次结果」', () => {
  it('只有一次结果时占满整行，正文里的文档引用渲染成链接', () => {
    renderRoot(thread([delivery('msg_d1', '综述已写好，见[审美判断综述](#doc_01ABC)。')]));
    const link = screen.getByRole('link', { name: '审美判断综述' });
    expect(link).toHaveAttribute('href', '/p/p/docs/doc_01ABC');
    expect(screen.queryByText(/\(#doc_01ABC\)/u)).toBeNull();
    const grid = link.closest('section')?.parentElement;
    expect(grid).toHaveClass('grid');
    expect(grid).not.toHaveClass('sm:grid-cols-2');
  });

  it('两次以上的结果在宽屏并排', () => {
    renderRoot(thread([delivery('msg_d1', '第一次'), delivery('msg_d2', '第二次')]));
    const grid = screen.getByText('第一次').closest('section')?.parentElement;
    expect(grid).toHaveClass('sm:grid-cols-2');
  });
});
