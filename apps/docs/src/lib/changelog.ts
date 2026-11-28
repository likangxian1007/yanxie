import { useEffect, useSyncExternalStore } from 'react';

/**
 * 更新日志：读平台反馈中心已发布的条目（同域 /app/api/v1/public/changelog），
 * 用 SSE（…/stream）收到 changed 就重新拉取；SSE 不可用时每 60 秒轮询，另有 5 分钟兜底刷新。
 * 模块级单例：首页和更新日志页共用一条连接。
 */
export interface ChangelogEntry {
  id: string;
  version: string;
  title: string;
  body: string;
  tags: ('feature' | 'improve' | 'fix')[];
  publishedAt: string;
  updatedAt: string;
}

export type ChangelogStatus = 'connecting' | 'live' | 'polling' | 'error';

export interface ChangelogState {
  entries: ChangelogEntry[] | null;
  status: ChangelogStatus;
  error: string | null;
  /** 本次打开页面之后新出现的条目 id（用来高亮「刚刚发布」） */
  fresh: Set<string>;
}

export const API_BASE = '/app/api/v1/public/changelog';
const POLL_MS = 60_000;
const SAFETY_MS = 5 * 60_000;

let state: ChangelogState = { entries: null, status: 'connecting', error: null, fresh: new Set() };
const listeners = new Set<() => void>();
let users = 0;
let es: EventSource | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let safetyTimer: ReturnType<typeof setInterval> | null = null;
let inflight: Promise<void> | null = null;

function set(patch: Partial<ChangelogState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export async function refresh(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch(API_BASE, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = (await res.json()) as ChangelogEntry[];
      const prev = state.entries;
      const fresh = new Set(state.fresh);
      if (prev) {
        const known = new Set(prev.map((e) => e.id));
        for (const e of list) if (!known.has(e.id)) fresh.add(e.id);
      }
      set({
        entries: list,
        fresh,
        error: null,
        status: state.status === 'error' ? (es ? 'live' : 'polling') : state.status,
      });
    } catch (err) {
      set({ error: (err as Error).message, status: state.entries ? state.status : 'error' });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void refresh();
  }, POLL_MS);
  if (state.status !== 'error') set({ status: 'polling' });
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

function connect() {
  if (typeof EventSource === 'undefined') {
    startPolling();
    return;
  }
  try {
    es = new EventSource(`${API_BASE}/stream`);
  } catch {
    es = null;
    startPolling();
    return;
  }
  es.addEventListener('ready', () => {
    stopPolling();
    set({ status: 'live' });
    // 连上（含断线重连）后补拉一次，防止断线期间漏掉
    void refresh();
  });
  es.addEventListener('changed', () => void refresh());
  es.onerror = () => {
    // CONNECTING：浏览器会自己重连；CLOSED：彻底放弃，退回轮询
    if (es && es.readyState === EventSource.CLOSED) {
      es = null;
      startPolling();
    } else if (state.status === 'live') set({ status: 'connecting' });
  };
}

function onVisible() {
  if (document.visibilityState === 'visible') void refresh();
}

function start() {
  void refresh();
  connect();
  safetyTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void refresh();
  }, SAFETY_MS);
  document.addEventListener('visibilitychange', onVisible);
}

function stop() {
  es?.close();
  es = null;
  stopPolling();
  if (safetyTimer) clearInterval(safetyTimer);
  safetyTimer = null;
  document.removeEventListener('visibilitychange', onVisible);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useChangelog(): ChangelogState & { refresh: () => Promise<void> } {
  useEffect(() => {
    users += 1;
    if (users === 1) start();
    return () => {
      users -= 1;
      if (users === 0) stop();
    };
  }, []);
  const s = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  return { ...s, refresh };
}

/** 测试用：重置单例 */
export function __resetChangelog(): void {
  stop();
  users = 0;
  state = { entries: null, status: 'connecting', error: null, fresh: new Set() };
}
