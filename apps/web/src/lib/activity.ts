import type { AnyProjectEvent } from '@srh/shared';
import { tr } from '@/lib/i18n';
import { messagePath } from '@/lib/message-link';

/**
 * 项目动态的统一描述：实时事件（apply-event.ts）和“加载更早”的历史事件都走这里，
 * 产出一条带种类、归属对象（线程 / 文档 / 协作台…）的动态，供动态树分组。
 */

export type ActivityKind =
  | 'thread_open'
  | 'thread_done'
  | 'reply'
  | 'chat'
  | 'discussion'
  | 'forward'
  | 'decision_ask'
  | 'decision_answer'
  | 'memory'
  | 'claim'
  | 'conflict'
  | 'member_join'
  | 'doc'
  | 'experiment'
  | 'experiment_log'
  | 'report'
  | 'file';

export type ActivitySubjectKind =
  | 'thread'
  | 'timeline'
  | 'doc'
  | 'experiment'
  | 'report'
  | 'memory'
  | 'members'
  | 'files'
  | 'claim';

/** 动态归属的对象：同一天里同一个对象的动态收进一个分支。 */
export interface ActivitySubject {
  /** 分组键，如 `thread:thr_…`、`timeline` */
  key: string;
  kind: ActivitySubjectKind;
  id: string | null;
  /** 事件里带的标题（线程标题以线程缓存为准） */
  title: string | null;
  href: string | null;
}

/** 会产生动态的事件类型（历史补拉按这些类型过滤） */
export const ACTIVITY_EVENT_TYPES = [
  'message.created',
  'thread.created',
  'thread.updated',
  'decision.created',
  'decision.updated',
  'memory.updated',
  'claim.created',
  'claim.conflict',
  'member.joined',
  'document.created',
  'experiment.created',
  'experiment.log_created',
  'report.created',
  'file.created',
] as const satisfies readonly AnyProjectEvent['type'][];

/** 关键节点：一个分支的“起点”或里程碑，不与相邻动态合并 */
export const KEY_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>([
  'thread_open',
  'thread_done',
  'decision_ask',
  'decision_answer',
  'claim',
  'conflict',
  'doc',
  'experiment',
  'report',
  'forward',
]);

/** 连续出现时合并成一行“×N”的种类 */
export const MERGEABLE_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>([
  'reply',
  'chat',
  'discussion',
  'memory',
  'experiment_log',
  'file',
  'member_join',
]);

export interface ActivityDescription {
  kind: ActivityKind;
  subject: ActivitySubject;
  /** 一句话描述（不含操作者名字） */
  text: string;
  /** 在所属分支里的简短说法（去掉重复的线程标题）；没有时用 text */
  short?: string;
  /** 消息正文摘要（回复、发言） */
  snippet?: string;
  href: string | null;
}

export interface ActivityContext {
  /** 线程缓存：personal 线程的动态不进面板；标题用于文案 */
  thread: (id: string) => { kind: string; title: string } | undefined;
}

const threadHref = (pid: string, threadId: string) => `/p/${pid}/threads/${threadId}`;

function threadSubject(pid: string, id: string, title: string | null): ActivitySubject {
  return { key: `thread:${id}`, kind: 'thread', id, title, href: threadHref(pid, id) };
}

function timelineSubject(pid: string): ActivitySubject {
  return { key: 'timeline', kind: 'timeline', id: null, title: null, href: `/p/${pid}` };
}

/** 消息正文 → 一行纯文本摘要（去掉常见 Markdown 记号） */
export function snippetOf(body: string, max = 140): string {
  const text = body
    .replace(/```[\s\S]*?(```|$)/gu, ' ')
    .replace(/`([^`]*)`/gu, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gmu, '')
    .replace(/[*_~]{1,3}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * 事件 → 动态描述；不进动态面板的事件返回 null。
 * 事件挂在某个线程上（线程 agent 新建的文档、认领……）时，归到这个线程分支。
 */
export function describeActivity(
  event: AnyProjectEvent,
  ctx: ActivityContext,
): ActivityDescription | null {
  const pid = event.projectId;
  const personal = (id: string | null | undefined) => !!id && ctx.thread(id)?.kind === 'personal';
  if (personal(event.threadId)) return null;
  const owner = (fallback: ActivitySubject, threadId = event.threadId): ActivitySubject =>
    threadId ? threadSubject(pid, threadId, ctx.thread(threadId)?.title ?? null) : fallback;

  switch (event.type) {
    case 'message.created': {
      const m = event.payload;
      const snippet = m.body ? snippetOf(m.body) : undefined;
      if (m.kind === 'forward')
        return {
          kind: 'forward',
          subject: timelineSubject(pid),
          text: tr('把个人会话转发给了协调者'),
          href: `/p/${pid}`,
        };
      if (!m.threadId)
        return {
          kind: m.agentVisible ? 'chat' : 'discussion',
          subject: timelineSubject(pid),
          text: m.agentVisible ? tr('在协作台发言') : tr('在团队讨论发言'),
          ...(snippet ? { snippet } : {}),
          href: messagePath(pid, m.id, null, m.agentVisible),
        };
      if (personal(m.threadId)) return null;
      const title = ctx.thread(m.threadId)?.title;
      return {
        kind: 'reply',
        subject: threadSubject(pid, m.threadId, title ?? null),
        text: tr('回复了线程{value}', { value: title ? tr('「{title}」', { title }) : '' }),
        short: tr('回复了线程{value}', { value: '' }),
        ...(snippet ? { snippet } : {}),
        href: messagePath(pid, m.id, { id: m.threadId, kind: 'project' }, m.agentVisible),
      };
    }
    case 'thread.created': {
      const t = event.payload;
      if (t.kind === 'personal') return null;
      return {
        kind: 'thread_open',
        subject: threadSubject(pid, t.id, t.title),
        text: tr('开了线程「{title}」', { title: t.title }),
        short: tr('开启了线程'),
        href: threadHref(pid, t.id),
      };
    }
    case 'thread.updated': {
      const t = event.payload;
      if (t.kind === 'personal' || !t.resolved) return null;
      return {
        kind: 'thread_done',
        subject: threadSubject(pid, t.id, t.title),
        text: tr('完成了线程「{title}」', { title: t.title }),
        short: tr('完成了线程'),
        href: threadHref(pid, t.id),
      };
    }
    case 'decision.created':
    case 'decision.updated': {
      const d = event.payload;
      if (event.type === 'decision.updated' && d.state !== 'answered') return null;
      if (personal(d.threadId)) return null;
      const answered = event.type === 'decision.updated';
      return {
        kind: answered ? 'decision_answer' : 'decision_ask',
        subject: owner(timelineSubject(pid), d.threadId ?? event.threadId),
        text: answered
          ? tr('回答了决策「{question}」', { question: d.question })
          : tr('请人拍板：{question}', { question: d.question }),
        href: d.threadId ? threadHref(pid, d.threadId) : `/p/${pid}`,
      };
    }
    case 'memory.updated':
      return {
        kind: 'memory',
        subject: owner({
          key: 'memory',
          kind: 'memory',
          id: null,
          title: null,
          href: `/p/${pid}/settings?tab=memory`,
        }),
        text: tr('更新了项目记忆 {path}', { path: event.payload.path }),
        href: `/p/${pid}/settings?tab=memory`,
      };
    case 'claim.created':
    case 'claim.conflict': {
      const c = event.type === 'claim.created' ? event.payload : event.payload.claim;
      const threadId = event.threadId ?? c.threadId;
      if (personal(threadId)) return null;
      const fallback: ActivitySubject = {
        key: `claim:${c.resourceRef}`,
        kind: 'claim',
        id: c.resourceRef,
        title: null,
        href: null,
      };
      return event.type === 'claim.created'
        ? {
            kind: 'claim',
            subject: owner(fallback, threadId),
            text: tr('认领了 {resourceRef}：{intent}', {
              resourceRef: c.resourceRef,
              intent: c.intent,
            }),
            href: null,
          }
        : {
            kind: 'conflict',
            subject: owner(fallback, threadId),
            text: tr('与他人的认领重叠：{resourceRef}', { resourceRef: c.resourceRef }),
            href: null,
          };
    }
    case 'member.joined':
      return {
        kind: 'member_join',
        subject: {
          key: 'members',
          kind: 'members',
          id: null,
          title: null,
          href: `/p/${pid}/settings?tab=members`,
        },
        text: tr('加入了项目'),
        href: `/p/${pid}/settings?tab=members`,
      };
    case 'document.created': {
      const d = event.payload;
      const href = `/p/${pid}/docs/${d.id}`;
      return {
        kind: 'doc',
        subject: owner({ key: `doc:${d.id}`, kind: 'doc', id: d.id, title: d.title, href }),
        text: tr('新建了文档「{title}」', { title: d.title }),
        href,
      };
    }
    case 'experiment.created':
    case 'experiment.log_created': {
      const id =
        event.type === 'experiment.created' ? event.payload.id : event.payload.experimentId;
      const href = `/p/${pid}/experiments/${id}`;
      const subject = owner({
        key: `experiment:${id}`,
        kind: 'experiment',
        id,
        title: event.type === 'experiment.created' ? event.payload.title : null,
        href,
      });
      return event.type === 'experiment.created'
        ? {
            kind: 'experiment',
            subject,
            text: tr('新建了实验「{title}」', { title: event.payload.title }),
            href,
          }
        : { kind: 'experiment_log', subject, text: tr('追加了一条实验日志'), href };
    }
    case 'report.created': {
      const r = event.payload;
      const href = `/p/${pid}/reports/${r.id}`;
      return {
        kind: 'report',
        subject: owner({ key: `report:${r.id}`, kind: 'report', id: r.id, title: r.title, href }),
        text: tr('开始生成组会汇报「{title}」', { title: r.title }),
        href,
      };
    }
    case 'file.created':
      return {
        kind: 'file',
        subject: owner({ key: 'files', kind: 'files', id: null, title: null, href: null }),
        text: tr('上传了 {name}', { name: event.payload.name }),
        href: null,
      };
    default:
      return null;
  }
}
