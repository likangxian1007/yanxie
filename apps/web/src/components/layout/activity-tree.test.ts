import { describe, expect, it } from 'vitest';
import type { ActorRef, AnyProjectEvent } from '@srh/shared';
import { describeActivity, snippetOf } from '@/lib/activity';
import type { ActivityEntry } from '@/lib/realtime-store';
import {
  activityDayLabel,
  buildActivityTree,
  clockSpan,
  dayKeyOf,
  mergeActivity,
  takeGroups,
} from './activity-tree';

const PID = 'prj_1';
const THR = 'thr_A';
const THR2 = 'thr_B';
const coord: ActorRef = { kind: 'agent', id: 'agent:coordinator', name: '研协' };
const agentA: ActorRef = { kind: 'agent', id: 'agt_a', name: '研协' };
const lee: ActorRef = { kind: 'user', id: 'usr_lee', name: 'LEE' };

let seq = 0;
/** 2026-11-26 本地时间 hh:mm */
const at = (hh: number, mm: number, day = 26) => new Date(2026, 10, day, hh, mm).toISOString();

function entry(
  over: Partial<ActivityEntry> & Pick<ActivityEntry, 'kind' | 'createdAt'>,
): ActivityEntry {
  seq += 1;
  return {
    seq,
    type: 'message.created',
    actor: agentA,
    threadId: THR,
    text: '回复了线程「思路发散」',
    short: '回复了线程',
    href: `/p/${PID}/threads/${THR}`,
    subject: {
      key: `thread:${THR}`,
      kind: 'thread',
      id: THR,
      title: '思路发散',
      href: `/p/${PID}/threads/${THR}`,
    },
    ...over,
  };
}

const timeline = {
  key: 'timeline',
  kind: 'timeline' as const,
  id: null,
  title: null,
  href: '/p/prj_1',
};

/** 截图里的那组动态（时间正序） */
function screenshotFeed(): ActivityEntry[] {
  return [
    entry({
      kind: 'chat',
      actor: lee,
      threadId: null,
      subject: timeline,
      createdAt: at(10, 0),
      text: '在协作台发言',
    }),
    entry({
      kind: 'thread_open',
      actor: coord,
      createdAt: at(10, 0),
      text: '开了线程「思路发散」',
      short: '开启了线程',
    }),
    entry({
      kind: 'chat',
      actor: coord,
      threadId: null,
      subject: timeline,
      createdAt: at(10, 0),
      text: '在协作台发言',
    }),
    entry({ kind: 'claim', createdAt: at(10, 0), text: '认领了 议题：发散' }),
    entry({ kind: 'reply', createdAt: at(10, 2) }),
    entry({ kind: 'reply', createdAt: at(10, 3) }),
    entry({ kind: 'doc', createdAt: at(10, 4), text: '新建了文档「想法清单」' }),
  ];
}

describe('buildActivityTree', () => {
  it('按对象分支：线程的开启、认领、回复、文档收进同一个分支，协作台发言另成一支', () => {
    const days = buildActivityTree(screenshotFeed());
    expect(days).toHaveLength(1);
    const [thread, board] = days[0]!.groups;
    expect(thread!.subject.key).toBe(`thread:${THR}`);
    expect(thread!.count).toBe(5);
    expect(thread!.root?.kind).toBe('thread_open');
    // 分支内时间正序：开启 → 认领 → 回复 ×2（合并）→ 文档
    expect(thread!.runs.map((r) => [r.kind, r.entries.length])).toEqual([
      ['thread_open', 1],
      ['claim', 1],
      ['reply', 2],
      ['doc', 1],
    ]);
    expect(thread!.actors.map((a) => a.id)).toEqual(['agent:coordinator', 'agt_a']);
    expect(thread!.tally[0]).toEqual({ kind: 'reply', count: 2 });
    // 协作台：两个人连续发言合并成一行，记下两位参与者
    expect(board!.subject.key).toBe('timeline');
    expect(board!.runs.map((r) => r.entries.length)).toEqual([2]);
    expect(board!.runs[0]!.actors).toHaveLength(2);
  });

  it('分支按最近动态倒序；新动态进来时分支 id 与合并行 id 不变', () => {
    const feed = screenshotFeed();
    const before = buildActivityTree(feed)[0]!.groups;
    const later = [...feed, entry({ kind: 'reply', createdAt: at(10, 5) })];
    const after = buildActivityTree(later)[0]!.groups;
    expect(after.map((g) => g.id)).toEqual(before.map((g) => g.id));
    expect(after[0]!.latest.createdAt).toBe(at(10, 5));
    // 文档打断了回复，新的回复另起一行
    expect(after[0]!.runs.at(-1)!.kind).toBe('reply');
    expect(after[0]!.runs[2]!.id).toBe(before[0]!.runs[2]!.id);

    const board = [
      ...feed,
      entry({ kind: 'chat', actor: lee, threadId: null, subject: timeline, createdAt: at(11, 0) }),
    ];
    expect(buildActivityTree(board)[0]!.groups[0]!.subject.key).toBe('timeline');
  });

  it('几百条重复回复合并成一行，统计正确', () => {
    const many = Array.from({ length: 300 }, () =>
      entry({ kind: 'reply', createdAt: at(9, 0) }),
    ).map((e, i) => ({
      ...e,
      createdAt: new Date(new Date(at(9, 0)).getTime() + i * 1000).toISOString(),
    }));
    const [group] = buildActivityTree(many)[0]!.groups;
    expect(group!.runs).toHaveLength(1);
    expect(group!.runs[0]!.entries).toHaveLength(300);
    expect(group!.count).toBe(300);
  });

  it('不同的人交替回复也合并成一行并记下参与者；关键节点从不合并', () => {
    const feed = [
      entry({ kind: 'reply', createdAt: at(9, 0) }),
      entry({ kind: 'reply', actor: lee, createdAt: at(9, 1) }),
      entry({ kind: 'reply', createdAt: at(9, 2) }),
      entry({ kind: 'doc', createdAt: at(9, 3) }),
      entry({ kind: 'doc', createdAt: at(9, 4) }),
    ];
    const [g] = buildActivityTree(feed)[0]!.groups;
    expect(g!.runs.map((r) => r.entries.length)).toEqual([3, 1, 1]);
    expect(g!.runs[0]!.actors.map((a) => a.id)).toEqual(['agt_a', 'usr_lee']);
    expect(g!.root?.kind).toBe('doc');
  });

  it('按天切分，同一线程跨天成两个分支；输入乱序、重复 seq 去重', () => {
    const y = entry({ kind: 'reply', createdAt: at(23, 50, 25) });
    const t = entry({ kind: 'reply', createdAt: at(0, 10, 26) });
    const other = entry({
      kind: 'reply',
      threadId: THR2,
      subject: { key: `thread:${THR2}`, kind: 'thread', id: THR2, title: '另一个', href: null },
      createdAt: at(8, 0, 26),
    });
    const days = buildActivityTree([y, t, other, t]);
    expect(days.map((d) => d.key)).toEqual(['2026-11-26', '2026-11-25']);
    expect(days[0]!.groups.map((g) => g.subject.key)).toEqual([`thread:${THR2}`, `thread:${THR}`]);
    expect(days[1]!.groups[0]!.count).toBe(1);
  });

  it('分支标题取带标题的最新一条', () => {
    const feed = [
      entry({
        kind: 'reply',
        createdAt: at(9, 0),
        subject: { key: `thread:${THR}`, kind: 'thread', id: THR, title: null, href: null },
      }),
      entry({
        kind: 'thread_done',
        createdAt: at(9, 1),
        subject: { key: `thread:${THR}`, kind: 'thread', id: THR, title: '改名后', href: null },
      }),
    ];
    expect(buildActivityTree(feed)[0]!.groups[0]!.subject.title).toBe('改名后');
  });
});

describe('takeGroups / mergeActivity / 时间', () => {
  it('只取前 n 个分支并报告总数', () => {
    const feed = Array.from({ length: 30 }, (_, i) =>
      entry({
        kind: 'doc',
        threadId: null,
        subject: { key: `doc:${i}`, kind: 'doc', id: `doc_${i}`, title: `文档 ${i}`, href: null },
        createdAt: at(8, i),
      }),
    );
    const page = takeGroups(buildActivityTree(feed), 12);
    expect(page.shown).toBe(12);
    expect(page.total).toBe(30);
    expect(page.days[0]!.groups[0]!.subject.title).toBe('文档 29');
  });

  it('实时与历史合并按 seq 去重、新的在前', () => {
    const a = entry({ kind: 'reply', createdAt: at(9, 0) });
    const b = entry({ kind: 'reply', createdAt: at(9, 1) });
    expect(mergeActivity([b], [a, b]).map((e) => e.seq)).toEqual([b.seq, a.seq]);
  });

  it('日期标签与时间段', () => {
    const now = new Date(2026, 10, 26, 12, 0);
    expect(activityDayLabel('2026-11-26', now)).toBe('今天');
    expect(activityDayLabel('2026-11-25', now)).toBe('昨天');
    expect(activityDayLabel('2026-11-20', now)).toMatch(/11月20日/);
    expect(dayKeyOf(at(0, 5))).toBe('2026-11-26');
    expect(clockSpan(at(10, 2), at(10, 2))).toBe('10:02');
    expect(clockSpan(at(10, 2), at(10, 40))).toBe('10:02–10:40');
  });
});

describe('describeActivity', () => {
  const ctx = {
    thread: (id: string) =>
      id === THR
        ? { kind: 'project', title: '思路发散' }
        : id === 'thr_me'
          ? { kind: 'personal', title: '我的' }
          : undefined,
  };
  const ev = (e: Partial<AnyProjectEvent> & Pick<AnyProjectEvent, 'type' | 'payload'>) =>
    ({
      seq: 1,
      projectId: PID,
      threadId: null,
      actor: agentA,
      createdAt: at(9, 0),
      ...e,
    }) as AnyProjectEvent;

  it('线程里的回复归到线程分支，带摘要并链接到那条消息', () => {
    const d = describeActivity(
      ev({
        type: 'message.created',
        threadId: THR,
        payload: {
          id: 'msg_1',
          threadId: THR,
          kind: 'text',
          body: '## 结论\n**先**做消融',
          agentVisible: true,
        },
      } as never),
      ctx,
    )!;
    expect(d.kind).toBe('reply');
    expect(d.subject.key).toBe(`thread:${THR}`);
    expect(d.text).toBe('回复了线程「思路发散」');
    expect(d.short).toBe('回复了线程');
    expect(d.snippet).toBe('结论 先做消融');
    expect(d.href).toBe(`/p/${PID}/threads/${THR}#msg_1`);
  });

  it('线程 agent 新建的文档挂在线程下；没有线程时自成一支', () => {
    const doc = { id: 'doc_1', title: '想法清单' };
    expect(
      describeActivity(ev({ type: 'document.created', threadId: THR, payload: doc } as never), ctx)!
        .subject.key,
    ).toBe(`thread:${THR}`);
    const alone = describeActivity(ev({ type: 'document.created', payload: doc } as never), ctx)!;
    expect(alone.subject).toMatchObject({ key: 'doc:doc_1', kind: 'doc', title: '想法清单' });
    expect(alone.kind).toBe('doc');
  });

  it('个人线程与未完成的线程更新不进面板', () => {
    expect(
      describeActivity(
        ev({
          type: 'message.created',
          threadId: 'thr_me',
          payload: { id: 'msg_2', threadId: 'thr_me', kind: 'text', body: 'x', agentVisible: true },
        } as never),
        ctx,
      ),
    ).toBeNull();
    expect(
      describeActivity(
        ev({
          type: 'thread.updated',
          payload: { id: THR, kind: 'project', title: 't', resolved: false },
        } as never),
        ctx,
      ),
    ).toBeNull();
    expect(
      describeActivity(
        ev({
          type: 'thread.created',
          payload: { id: 'thr_p', kind: 'personal', title: 't' },
        } as never),
        ctx,
      ),
    ).toBeNull();
  });

  it('协作台与团队讨论是不同种类，不会合并', () => {
    const chat = (agentVisible: boolean) =>
      describeActivity(
        ev({
          type: 'message.created',
          payload: { id: 'msg_3', threadId: null, kind: 'text', body: 'hi', agentVisible },
        } as never),
        ctx,
      )!;
    expect(chat(true).kind).toBe('chat');
    expect(chat(false).kind).toBe('discussion');
    expect(chat(true).subject.key).toBe('timeline');
  });

  it('snippetOf 去掉 Markdown 并截断', () => {
    expect(snippetOf('```js\ncode\n```\n看 [论文](http://x) `a`')).toBe('看 论文 a');
    expect(snippetOf('长'.repeat(200), 10)).toHaveLength(10);
  });
});
