import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentSession, HarnessSummary, SlashCommand } from '@srh/shared';
import type { ComposerSubmit } from '@/components/chat/Composer';
import { api } from '@/lib/api';
import { harnessKeys } from '@/lib/harness';
import { qk } from '@/lib/query-keys';
import { HarnessComposer } from './HarnessComposer';

/** 忙时插话 / 排队、/btw 旁支提问 */
const cmd = (name: string, kind: SlashCommand['kind'], argumentHint = ''): SlashCommand => ({
  id: `builtin:${name}`,
  projectId: null,
  scope: 'builtin',
  ownerUserId: null,
  name,
  description: `${name} 说明`,
  argumentHint,
  kind,
  template: '',
  updatedAt: null,
});

const SUMMARY: HarnessSummary = {
  catalog: { defaultModel: 'ds/pro', defaultEffort: 'high', providers: [] },
  commands: [cmd('help', 'client'), cmd('btw', 'client', '<问题>')],
  skills: [],
  profiles: [],
};

const agent = (status: AgentSession['status']): AgentSession => ({
  id: 'agt_1',
  projectId: 'prj_1',
  threadId: 'thr_1',
  role: 'thread',
  status,
  model: 'ds/pro',
  activity: null,
  workingForUserId: null,
  tokenUsage: { input: 0, output: 0, cached: 0 },
  effort: null,
  profile: null,
  goal: null,
  lastActivityAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
});

function setup(status: AgentSession['status'], writable = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(harnessKeys.summary('prj_1'), SUMMARY);
  qc.setQueryData<AgentSession[]>(qk.agents('prj_1'), [agent(status)]);
  const onSubmit = vi.fn<(m: ComposerSubmit) => void>();
  function Host() {
    const [value, setValue] = useState('');
    return (
      <HarnessComposer
        projectId="prj_1"
        threadId="thr_1"
        agent={agent(status)}
        writable={writable}
        value={value}
        onChange={setValue}
        onSubmit={onSubmit}
      />
    );
  }
  render(
    <QueryClientProvider client={qc}>
      <Host />
    </QueryClientProvider>,
  );
  const input = screen.getByRole('combobox') as HTMLTextAreaElement;
  const send = (text: string) => {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });
  };
  return { onSubmit, input, send };
}

afterEach(() => vi.restoreAllMocks());

describe('忙时送达方式', () => {
  it('空闲时不显示，消息不带 delivery', () => {
    const { onSubmit, send } = setup('idle');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    send('你好');
    expect(onSubmit).toHaveBeenCalledWith(expect.not.objectContaining({ delivery: 'queue' }));
  });

  it('工作中默认插话；选了排队后发出的消息带 delivery=queue', () => {
    const { onSubmit, send } = setup('running');
    const steer = screen.getByRole('radio', { name: '插话' });
    const queue = screen.getByRole('radio', { name: '排队' });
    expect(steer).toHaveAttribute('aria-checked', 'true');
    // 并进输入框卡片：分段控件和输入框在同一张卡片（form）里，不再单独浮在上方
    expect(screen.getByRole('radiogroup').closest('form')).toContainElement(
      screen.getByRole('combobox'),
    );
    send('插一句');
    expect(onSubmit.mock.calls[0]![0].delivery).toBeUndefined();

    fireEvent.click(queue);
    expect(queue).toHaveAttribute('aria-checked', 'true');
    send('做完再看');
    expect(onSubmit.mock.calls[1]![0]).toMatchObject({ body: '做完再看', delivery: 'queue' });
  });

  it('访客看不到送达方式', () => {
    setup('running', false);
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });
});

describe('/btw 旁支提问', () => {
  it('回答显示在输入框上方的卡片里，不当消息发出，可以关掉', async () => {
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue({ question: '读到哪了？', answer: '第 3 篇', model: 'ds/pro' });
    const { onSubmit, input, send } = setup('running');
    send('/btw 读到哪了？');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith('/projects/prj_1/btw', {
      threadId: 'thr_1',
      question: '读到哪了？',
    });
    expect(input.value).toBe('');
    const card = screen.getByRole('region', { name: '旁支提问' });
    expect(card).toHaveTextContent('读到哪了？');
    await waitFor(() => expect(card).toHaveTextContent('第 3 篇'));
    fireEvent.click(screen.getByRole('button', { name: '关闭旁支提问' }));
    expect(screen.queryByRole('region', { name: '旁支提问' })).toBeNull();
  });

  it('没写问题时保留草稿、不发请求', () => {
    const post = vi.spyOn(api, 'post');
    const { input, send } = setup('idle');
    // 菜单里 Enter 选中 /btw：插入「/btw 」等用户写问题
    send('/btw');
    expect(input.value).toBe('/btw ');
    // 什么都没写就发：提示一下，保留草稿
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(post).not.toHaveBeenCalled();
    expect(input.value).toBe('/btw ');
  });

  it('出错时在卡片里说明', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new Error('模型服务没有启动，暂时不能旁支提问'));
    const { send } = setup('idle');
    send('/btw 进度？');
    await waitFor(() =>
      expect(screen.getByRole('region', { name: '旁支提问' })).toHaveTextContent(
        '模型服务没有启动',
      ),
    );
  });
});
