import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSession, AgentStep, Message } from '@srh/shared';
import { AgentLiveActivityView } from './AgentLiveActivity';
import { IDLE_HINT_MS, LIVE_OPEN_KEY, deriveLiveState } from '../live-activity';

let n = 0;
const step = (kind: AgentStep['kind'], over: Partial<AgentStep> = {}): AgentStep => {
  n += 1;
  return {
    id: `st_${n}`,
    sessionId: 'agt_1',
    turnId: 't1',
    index: n,
    kind,
    name: null,
    content: '',
    data: {},
    createdAt: '2026-10-26T08:00:00Z',
    ...over,
  };
};

const T0 = new Date('2026-10-26T08:00:00Z').getTime();

const agent = (over: Partial<AgentSession> = {}): AgentSession =>
  ({
    id: 'agt_1',
    projectId: 'prj_1',
    threadId: null,
    role: 'coordinator',
    status: 'running',
    model: 'm',
    activity: null,
    lastActivityAt: '2026-10-26T08:00:00Z',
    createdAt: '2026-10-26T07:00:00Z',
    tokenUsage: null,
    ...over,
  }) as unknown as AgentSession;

const BUSY_STEPS: AgentStep[] = [
  step('thinking', { content: '先看看开题报告里写了什么' }),
  step('tool_call', {
    name: 'create_experiment',
    content: '{"title":"消融：去掉增强"}',
    data: { callId: 'c1' },
    createdAt: '2026-10-26T08:00:05Z',
  }),
  step('tool_result', {
    name: 'create_experiment',
    content: '{"ok":true,"experiment_id":"exp_1","version":1}',
    data: { callId: 'c1', ok: true },
    createdAt: '2026-10-26T08:00:06Z',
  }),
];

function renderView(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  localStorage.clear();
});

describe('AgentLiveActivity', () => {
  it('工作中：显示动画状态、计时和工作过程（默认展开）', () => {
    const now = T0 + 12_000;
    const state = deriveLiveState({
      agent: agent({ activity: '正在读文档' }),
      steps: BUSY_STEPS,
      messages: [],
      sentAt: null,
      now,
    });
    expect(state.live).toBe(true);
    renderView(<AgentLiveActivityView state={state} now={now} />);
    expect(screen.getByRole('status').textContent).toContain('正在读文档');
    expect(screen.getByText('12s')).toBeTruthy();
    const toggle = screen.getByRole('button', { expanded: true });
    expect(toggle).toBeTruthy();
    expect(screen.getByText(/先看看开题报告/u)).toBeTruthy();
    expect(screen.getByText('新建了实验记录「消融：去掉增强」')).toBeTruthy();
    expect(document.body.textContent).not.toContain('create_experiment');
  });

  it('发出后还没回复：显示等待；超过 20s 提示还没开始处理', () => {
    const sentAt = T0 + 60_000;
    const early = deriveLiveState({
      agent: agent({ status: 'idle' }),
      steps: BUSY_STEPS,
      messages: [],
      sentAt,
      now: sentAt + 3000,
    });
    expect(early.live).toBe(true);
    expect(early.label).toContain('已发送');
    expect(early.turnSteps).toHaveLength(0);
    expect(early.error).toBeNull();
    const late = deriveLiveState({
      agent: agent({ status: 'idle' }),
      steps: BUSY_STEPS,
      messages: [],
      sentAt,
      now: sentAt + IDLE_HINT_MS + 1000,
    });
    expect(late.error?.title).toBe('协调者还没开始处理');
  });

  it('本机时钟比服务器快：一轮已经跑完并回复，不误报还没开始处理', () => {
    // 本机快 9 秒：服务器上消息 08:01:00 发出，本机记的 sentAt 是 08:01:09
    const serverSent = T0 + 60_000;
    const sentAt = serverSent + 9000;
    const at = (d: number) => new Date(serverSent + d).toISOString();
    const msg = (over: Record<string, unknown>) =>
      ({
        id: 'm',
        projectId: 'prj_1',
        threadId: null,
        kind: 'text',
        body: '',
        meta: {},
        agentVisible: true,
        reactions: [],
        outputs: [],
        rootOfThreadId: null,
        editedAt: null,
        ...over,
      }) as unknown as Message;
    const state = deriveLiveState({
      agent: agent({ status: 'idle' }),
      steps: [
        step('tool_call', {
          name: 'reply',
          content: '{}',
          data: { callId: 'x1' },
          createdAt: at(2000),
        }),
        step('tool_result', {
          name: 'reply',
          content: '{"ok":true}',
          data: { callId: 'x1', ok: true },
          createdAt: at(3000),
        }),
      ],
      messages: [
        msg({ id: 'u1', author: { kind: 'user', id: 'usr_1', name: '我' }, createdAt: at(0) }),
        msg({
          id: 'a1',
          author: { kind: 'agent', id: 'agt_1', name: '协调者' },
          createdAt: at(3000),
        }),
      ],
      sentAt,
      now: sentAt + IDLE_HINT_MS + 10_000,
    });
    expect(state.error).toBeNull();
    expect(state.live).toBe(false);
  });

  it('协调者给刚发的消息点了表情：算已回应，不再提示还没开始处理', () => {
    const sentAt = T0 + 60_000;
    const mine = {
      id: 'msg_1',
      projectId: 'prj_1',
      threadId: null,
      author: { kind: 'user', id: 'usr_1', name: '我' },
      kind: 'text',
      body: '给我的这条消息点个爱心',
      meta: {},
      agentVisible: true,
      reactions: [{ emoji: '❤️', actors: [{ kind: 'agent', id: 'agt_1', name: '协调者' }] }],
      outputs: [],
      rootOfThreadId: null,
      editedAt: null,
      createdAt: new Date(sentAt).toISOString(),
    } as unknown as Message;
    const state = deriveLiveState({
      agent: agent({ status: 'idle' }),
      steps: BUSY_STEPS,
      messages: [mine],
      sentAt,
      now: sentAt + IDLE_HINT_MS + 30_000,
    });
    expect(state.error).toBeNull();
    expect(state.live).toBe(false);
  });

  it('折叠后记住选择；结束后收成「已完成 · N 步 · 用时」并可再展开', () => {
    const now = T0 + 5000;
    const live = deriveLiveState({
      agent: agent(),
      steps: BUSY_STEPS,
      messages: [],
      sentAt: null,
      now,
    });
    const { unmount } = renderView(<AgentLiveActivityView state={live} now={now} />);
    fireEvent.click(screen.getByRole('button', { expanded: true }));
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(localStorage.getItem(LIVE_OPEN_KEY)).toBe('0');
    expect(screen.queryByText(/先看看开题报告/u)).toBeNull();
    unmount();

    const reply: Message = {
      id: 'msg_1',
      author: { kind: 'agent', id: 'agt_1', name: '研协' },
      createdAt: '2026-10-26T08:00:07Z',
    } as unknown as Message;
    const done = deriveLiveState({
      agent: agent({ status: 'idle' }),
      steps: BUSY_STEPS,
      messages: [reply],
      sentAt: T0 - 1000,
      now: T0 + 30_000,
    });
    expect(done.live).toBe(false);
    expect(done.error).toBeNull();
    renderView(<AgentLiveActivityView state={done} now={T0 + 30_000} />);
    const summary = screen.getByRole('button', { expanded: false });
    expect(summary.textContent).toContain('已完成');
    expect(summary.textContent).toContain('2 步');
    expect(summary.textContent).toContain('用时 6s');
    fireEvent.click(summary);
    expect(screen.getByText(/先看看开题报告/u)).toBeTruthy();
  });

  it('出错停下：红字说明原因，点「重试」让它接着做', () => {
    const steps = [
      ...BUSY_STEPS,
      step('note', {
        name: 'error',
        content: '出错：模型接口超时',
        createdAt: '2026-10-26T08:00:09Z',
      }),
    ];
    const state = deriveLiveState({
      agent: agent({ status: 'failed' }),
      steps,
      messages: [],
      sentAt: null,
      now: T0 + 20_000,
    });
    const onRetry = vi.fn();
    renderView(<AgentLiveActivityView state={state} now={T0 + 20_000} onRetry={onRetry} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('这一轮出错停下了');
    expect(alert.textContent).toContain('模型接口超时');
    fireEvent.click(screen.getByRole('button', { name: /重试/u }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('工具调用失败、一轮结束没回复都给出说明', () => {
    const failed = deriveLiveState({
      agent: agent(),
      steps: [
        step('tool_call', { name: 'edit_document', content: '{}', data: { callId: 'c9' } }),
        step('tool_result', {
          name: 'edit_document',
          content: '{"error":"文档里找不到这段原文"}',
          data: { callId: 'c9', ok: false },
        }),
      ],
      messages: [],
      sentAt: null,
      now: T0 + 1000,
    });
    expect(failed.error?.kind).toBe('step');
    expect(failed.error?.reason).toBe('文档里找不到这段原文');

    const noReply = deriveLiveState({
      agent: agent({ status: 'idle' }),
      steps: BUSY_STEPS,
      messages: [],
      sentAt: T0 - 1000,
      now: T0 + 30_000,
    });
    expect(noReply.error?.kind).toBe('noReply');
  });

  it('只点了表情或说明不需要回复就结束，不算「没有给出回复」', () => {
    for (const name of ['react', 'no_reply_needed', 'update_status']) {
      const state = deriveLiveState({
        agent: agent({ status: 'idle' }),
        steps: [
          step('tool_call', {
            name,
            content: '{"message_id":"msg_1","emoji":"❤️"}',
            data: { callId: `ack_${name}` },
            createdAt: '2026-10-26T08:00:02Z',
          }),
          step('tool_result', {
            name,
            content: '{"ok":true}',
            data: { callId: `ack_${name}`, ok: true },
            createdAt: '2026-10-26T08:00:03Z',
          }),
        ],
        messages: [],
        sentAt: T0 - 1000,
        now: T0 + 30_000,
      });
      expect(state.error, name).toBeNull();
    }

    // 点表情失败了，仍然提示没有回应
    const failedReact = deriveLiveState({
      agent: agent({ status: 'idle' }),
      steps: [
        step('tool_call', {
          name: 'react',
          content: '{}',
          data: { callId: 'r1' },
          createdAt: '2026-10-26T08:00:02Z',
        }),
        step('tool_result', {
          name: 'react',
          content: '{"error":"找不到这条消息"}',
          data: { callId: 'r1', ok: false },
          createdAt: '2026-10-26T08:00:03Z',
        }),
        step('text', { content: '', createdAt: '2026-10-26T08:00:04Z' }),
      ],
      messages: [],
      sentAt: T0 - 1000,
      now: T0 + 30_000,
    });
    expect(failedReact.error?.kind).toBe('noReply');
  });

  it('工作过程不露出原始消息头和给 agent 的内部提醒', () => {
    const steps = [
      step('note', {
        name: 'wake',
        content:
          '<wake reason="mention" current-time="2026-10-26T16:00:00+08:00">\n' +
          '<message from="human" trust="principal" id="msg_01M8ABC" author="LEE KA HO" sent-at="x" where="timeline">' +
          '你能看到我租用的云主机吗</message>\n</wake>',
        data: { reason: 'mention', round: 0 },
      }),
      step('text', { content: 'I can check that.' }),
      // 历史记录：没有 data.internal 的必须用工具结束提醒
      step('note', {
        name: 'nudge',
        content:
          '<system-note>工具之外写的文字没有人能看到。这一轮还没有对外可见的工具调用：请用 reply / post_message / update_status / react / no_reply_needed 之一结束本轮。</system-note>',
        data: { round: 1 },
      }),
      step('note', {
        name: 'goal_reminder',
        content: '<system-note>提醒：你的任务只有这一件。</system-note>',
        data: { round: 8, internal: true },
      }),
      ...BUSY_STEPS,
    ];
    const now = T0 + 10_000;
    const state = deriveLiveState({ agent: agent(), steps, messages: [], sentAt: null, now });
    renderView(<AgentLiveActivityView state={state} now={now} />);
    const text = document.body.textContent ?? '';
    expect(text).toContain('收到');
    expect(text).toContain('你能看到我租用的云主机吗');
    expect(text).not.toMatch(/<message|trust=|msg_01M8|LEE KA HO/u);
    expect(text).not.toContain('工具之外写的文字');
    expect(text).not.toContain('你的任务只有这一件');
  });

  it('出错已由页面横幅处理时不重复「重试」按钮', () => {
    const state = deriveLiveState({
      agent: agent({ status: 'stopped' }),
      steps: BUSY_STEPS,
      messages: [],
      sentAt: null,
      now: T0 + 20_000,
    });
    renderView(
      <AgentLiveActivityView
        state={state}
        now={T0 + 20_000}
        onRetry={() => undefined}
        haltedHandled
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('已被停止');
    expect(screen.queryByRole('button', { name: /重试/u })).toBeNull();
  });
});
