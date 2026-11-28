import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { orderedPresence, samePresence } from './presence-members';
import type { ActorRef, AnyProjectEvent, PresenceState, WorkClaim } from '@srh/shared';
import type { RealtimeStatus } from './ws';
import type { ActivityDescription } from './activity';

/**
 * 实时状态（不进 react-query 的那部分）：连接状态、在线成员、agent 流式草稿、最近动态、冲突预警。
 */

export interface AgentDraft {
  sessionId: string;
  threadId: string | null;
  turnId: string;
  text: string;
  updatedAt: number;
}

export interface ActivityEntry extends ActivityDescription {
  seq: number;
  type: AnyProjectEvent['type'];
  actor: ActorRef;
  threadId: string | null;
  createdAt: string;
}

export interface ConflictAlert {
  id: string;
  claim: WorkClaim;
  conflictsWith: WorkClaim[];
  at: string;
}

/** 本次会话里实时收到的动态上限；更早的由动态面板按需从服务端补拉 */
const MAX_ACTIVITY = 400;

interface RealtimeState {
  status: RealtimeStatus;
  presence: Record<string, PresenceState[]>;
  drafts: Record<string, AgentDraft>;
  activity: Record<string, ActivityEntry[]>;
  conflicts: Record<string, ConflictAlert[]>;
  setStatus: (status: RealtimeStatus) => void;
  clearPresence: (projectId: string) => void;
  setPresence: (projectId: string, members: PresenceState[]) => void;
  appendDelta: (d: Omit<AgentDraft, 'text' | 'updatedAt'> & { delta: string }) => void;
  clearDraft: (sessionId: string) => void;
  pushActivity: (projectId: string, entry: ActivityEntry) => void;
  pushConflict: (projectId: string, alert: ConflictAlert) => void;
  dismissConflict: (projectId: string, id: string) => void;
}

/** 每个 agent 会话最近一次清掉「屏幕上有字的」流式草稿的时刻（ms） */
const draftEndedAt = new Map<string, number>();
/** 草稿结束到正式消息进列表之间允许的间隔：react-query 通知是异步批量的，留足余量 */
const HANDOFF_MS = 2000;

/**
 * 这个 agent 会话刚结束一份正在显示的流式草稿：它的正式消息是「草稿原地换成定稿」，
 * MessageItem 据此跳过入场动画，同一段文字不会再从下面推上来一次。
 */
export function draftJustEnded(sessionId: string, now = Date.now()): boolean {
  // 只读不删：在 useState 初始化里调用，StrictMode 会调两次，必须是纯的；过期自然失效
  const at = draftEndedAt.get(sessionId);
  return at !== undefined && now - at <= HANDOFF_MS;
}

export const useRealtimeStore = create<RealtimeState>()((set) => ({
  status: 'idle',
  presence: {},
  drafts: {},
  activity: {},
  conflicts: {},
  setStatus: (status) =>
    set((s) =>
      status === s.status ? s : { status, ...(status !== 'open' ? { presence: {} } : {}) },
    ),
  clearPresence: (projectId) =>
    set((s) => {
      if (!Object.hasOwn(s.presence, projectId)) return s;
      const presence = { ...s.presence };
      delete presence[projectId];
      return { presence };
    }),
  setPresence: (projectId, members) =>
    set((s) => {
      const next = orderedPresence(members);
      return samePresence(s.presence[projectId], next)
        ? s
        : { presence: { ...s.presence, [projectId]: next } };
    }),
  appendDelta: ({ sessionId, threadId, turnId, delta }) =>
    set((s) => {
      const prev = s.drafts[sessionId];
      const text = prev && prev.turnId === turnId ? prev.text + delta : delta;
      return {
        drafts: {
          ...s.drafts,
          [sessionId]: { sessionId, threadId, turnId, text, updatedAt: Date.now() },
        },
      };
    }),
  clearDraft: (sessionId) =>
    set((s) => {
      const draft = s.drafts[sessionId];
      if (!draft) return s;
      // 屏幕上正显示着这份草稿（有字才渲染 StreamingMessage）：记下交接时刻
      if (draft.text.length > 0) draftEndedAt.set(sessionId, Date.now());
      const drafts = { ...s.drafts };
      delete drafts[sessionId];
      return { drafts };
    }),
  pushActivity: (projectId, entry) =>
    set((s) => {
      const list = s.activity[projectId] ?? [];
      if (list.some((e) => e.seq === entry.seq)) return s;
      return {
        activity: { ...s.activity, [projectId]: [entry, ...list].slice(0, MAX_ACTIVITY) },
      };
    }),
  pushConflict: (projectId, alert) =>
    set((s) => {
      const list = (s.conflicts[projectId] ?? []).filter((c) => c.id !== alert.id);
      return { conflicts: { ...s.conflicts, [projectId]: [alert, ...list].slice(0, 20) } };
    }),
  dismissConflict: (projectId, id) =>
    set((s) => ({
      conflicts: {
        ...s.conflicts,
        [projectId]: (s.conflicts[projectId] ?? []).filter((c) => c.id !== id),
      },
    })),
}));

const EMPTY_PRESENCE: PresenceState[] = [];
const EMPTY_ACTIVITY: ActivityEntry[] = [];
const EMPTY_CONFLICTS: ConflictAlert[] = [];

export function usePresence(projectId: string): PresenceState[] {
  return useRealtimeStore((s) => s.presence[projectId] ?? EMPTY_PRESENCE);
}

export function useActivity(projectId: string): ActivityEntry[] {
  return useRealtimeStore((s) => s.activity[projectId] ?? EMPTY_ACTIVITY);
}

export function useConflicts(projectId: string): ConflictAlert[] {
  return useRealtimeStore((s) => s.conflicts[projectId] ?? EMPTY_CONFLICTS);
}

/** 某个线程（threadId=null 为时间线）上正在流式输出的 agent 草稿。 */
export function useDraftsFor(threadId: string | null): AgentDraft[] {
  return useRealtimeStore(
    useShallow((s) =>
      Object.values(s.drafts).filter((d) => d.threadId === threadId && d.text.length > 0),
    ),
  );
}
