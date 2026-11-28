import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ActorRef } from '@srh/shared';
import type { ActivityEntry } from '@/lib/realtime-store';
import { ActivityTree } from './ActivityTree';
import { GROUP_PAGE, useActivityTreeUi } from './activity-tree-ui';
import type { PanelLookup } from './panel-labels';

const PID = 'prj_1';
const THR = 'thr_A';
const coord: ActorRef = { kind: 'agent', id: 'agent:coordinator', name: '研协' };
const threadAgent: ActorRef = { kind: 'agent', id: `agent:${THR}`, name: '研协' };
const lee: ActorRef = { kind: 'user', id: 'usr_lee', name: 'LEE' };

const lookup: PanelLookup = {
  pid: PID,
  docTitle: () => undefined,
  experimentTitle: () => undefined,
  threadTitle: (id) => (id === THR ? '思路发散' : undefined),
  memberName: (id) => (id === 'usr_lee' ? 'LEE KANGHYUN' : undefined),
  memberColor: () => 2,
  agent: () => undefined,
};

let seq = 0;
const now = Date.now();
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const threadSubject = {
  key: `thread:${THR}`,
  kind: 'thread' as const,
  id: THR,
  title: '思路发散',
  href: `/p/${PID}/threads/${THR}`,
};
const timeline = {
  key: 'timeline',
  kind: 'timeline' as const,
  id: null,
  title: null,
  href: `/p/${PID}`,
};

function e(over: Partial<ActivityEntry> & Pick<ActivityEntry, 'kind'>): ActivityEntry {
  seq += 1;
  return {
    seq,
    type: 'message.created',
    actor: threadAgent,
    threadId: THR,
    createdAt: ago(1),
    text: '回复了线程「思路发散」',
    ...(over.kind === 'reply' ? { short: '回复了线程' } : {}),
    href: `/p/${PID}/threads/${THR}#msg_${seq}`,
    subject: threadSubject,
    ...over,
  };
}

function feed(): ActivityEntry[] {
  return [
    e({
      kind: 'chat',
      actor: lee,
      threadId: null,
      subject: timeline,
      createdAt: ago(4),
      text: '在协作台发言',
      href: `/p/${PID}`,
    }),
    e({
      kind: 'thread_open',
      actor: coord,
      createdAt: ago(4),
      text: '开了线程「思路发散」',
      short: '开启了线程',
      href: threadSubject.href,
    }),
    e({ kind: 'reply', createdAt: ago(2), snippet: '第一条回复的摘要' }),
    e({ kind: 'reply', createdAt: ago(1), snippet: '第二条回复的摘要' }),
    e({
      kind: 'doc',
      createdAt: ago(0),
      text: '新建了文档「想法清单」',
      href: `/p/${PID}/docs/doc_1`,
    }),
  ];
}

function renderTree(
  entries: ActivityEntry[],
  props: Partial<Parameters<typeof ActivityTree>[0]> = {},
) {
  return render(
    <MemoryRouter>
      <ActivityTree projectId={PID} entries={entries} lookup={lookup} claims={[]} {...props} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useActivityTreeUi.setState({ open: {}, shown: {}, more: {} });
});

describe('ActivityTree', () => {
  it('线程分支默认收起：一行标题 + 开启者与统计，单条动态直接成行', () => {
    renderTree(feed());
    expect(screen.getByText('今天')).toBeInTheDocument();
    const head = screen.getByRole('button', { name: /思路发散，协调者 开启 · 2 条回复/ });
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('回复了线程')).not.toBeInTheDocument();
    // 协作台只有一条：直接显示操作者与内容，可点
    const leaf = screen.getByRole('link', { name: /LEE KANGHYUN 在协作台发言/ });
    expect(leaf).toHaveAttribute('href', `/p/${PID}`);
    expect(screen.getByRole('link', { name: '打开 思路发散' })).toHaveAttribute(
      'href',
      `/p/${PID}/threads/${THR}`,
    );
  });

  it('展开后按时间正序显示子节点，连续回复合并为 ×2，可再展开看每条摘要', () => {
    renderTree(feed());
    fireEvent.click(screen.getByRole('button', { name: /思路发散/ }));
    expect(screen.getByRole('button', { name: /思路发散/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    // “思路发散 的 agent”在自己的分支里简称“线程 agent”，同一人连续两行只写一次
    expect(screen.getByText('协调者', { selector: 'span.font-medium' })).toBeInTheDocument();
    const run = screen.getByRole('button', { name: /线程 agent 回复了线程×2/ });
    expect(run).toHaveAttribute('aria-expanded', 'false');
    const doc = screen.getByRole('link', { name: /新建了文档「想法清单」/ });
    expect(doc).toHaveAttribute('href', `/p/${PID}/docs/doc_1`);
    expect(within(doc).queryByText('线程 agent')).not.toBeInTheDocument();

    fireEvent.click(run);
    const first = screen.getByRole('link', { name: /第一条回复的摘要/ });
    expect(first.getAttribute('href')).toMatch(/#msg_/);
    expect(screen.getByText('第二条回复的摘要')).toBeInTheDocument();
  });

  it('展开状态在面板重新挂载后保留', () => {
    const { unmount } = renderTree(feed());
    fireEvent.click(screen.getByRole('button', { name: /思路发散/ }));
    unmount();
    renderTree(feed());
    expect(screen.getByRole('button', { name: /思路发散/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('键盘：→ 展开、↓ 进入子节点、← 回到分支并收起', () => {
    renderTree(feed());
    const head = screen.getByRole('button', { name: /思路发散/ });
    head.focus();
    fireEvent.keyDown(head, { key: 'ArrowRight' });
    expect(head).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(head, { key: 'ArrowDown' });
    const next = document.activeElement as HTMLElement;
    expect(next).toHaveAccessibleName('打开 思路发散');
    fireEvent.keyDown(next, { key: 'ArrowDown' });
    const child = document.activeElement as HTMLElement;
    expect(child.textContent).toContain('开启了线程');
    fireEvent.keyDown(child, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(head);
    fireEvent.keyDown(head, { key: 'ArrowLeft' });
    expect(head).toHaveAttribute('aria-expanded', 'false');
  });

  it('几百条动态只渲染一页分支，“显示更早的动态”逐页加载并向服务端要更早的', () => {
    const many: ActivityEntry[] = [];
    for (let i = 0; i < 40; i++) {
      const subject = {
        key: `doc:${i}`,
        kind: 'doc' as const,
        id: `doc_${i}`,
        title: `文档 ${i}`,
        href: null,
      };
      for (let j = 0; j < 10; j++)
        many.push(
          e({
            kind: 'reply',
            threadId: null,
            subject,
            createdAt: ago(400 - i * 10 - j),
            href: null,
          }),
        );
    }
    const onLoadMore = vi.fn();
    renderTree(many, { hasMore: true, onLoadMore });
    const heads = () => screen.getAllByRole('button', { name: /《文档 \d+》/ });
    expect(heads()).toHaveLength(GROUP_PAGE);
    // 400 条动态，收起时一页只有 15 行
    expect(document.querySelectorAll('[data-activity-row]').length).toBeLessThan(20);
    fireEvent.click(screen.getByRole('button', { name: '显示更早的动态' }));
    expect(heads()).toHaveLength(GROUP_PAGE * 2);
    expect(onLoadMore).toHaveBeenCalled();
  });

  it('加载、出错与空状态', () => {
    const onRetry = vi.fn();
    const { rerender } = renderTree([], { loading: true });
    expect(screen.getByLabelText('加载中')).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <ActivityTree
          projectId={PID}
          entries={[]}
          lookup={lookup}
          claims={[]}
          error
          onRetry={onRetry}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalled();
    rerender(
      <MemoryRouter>
        <ActivityTree
          projectId={PID}
          entries={[]}
          lookup={lookup}
          claims={[]}
          empty={<p>暂无项目动态。</p>}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('暂无项目动态。')).toBeInTheDocument();
  });
});
