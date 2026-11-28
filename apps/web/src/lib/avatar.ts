import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { avatarImageUrl, type ProjectMember, type User } from '@srh/shared';
import { BASE } from './base-path';

/**
 * 头像取值（User.avatarUrl：`preset:` / `upload:` / null）→ <img src>。
 * 预置头像是 Web 静态资源 avatars/<id>.svg，上传头像走 /api/v1/avatars/<文件>。
 */
export function avatarSrc(ref: string | null | undefined): string | null {
  return avatarImageUrl(ref, `${BASE}/`, `${BASE}/api/v1`);
}

/**
 * userId → 头像取值的全局索引，从成员列表与 /auth/me 的查询缓存自动收集。
 * 很多地方（在线成员、消息、@ 菜单、分享面板）只拿得到 userId + 名字 + 颜色，
 * <Avatar userId> 从这里补上头像，不用每处都去找成员列表。
 */
const refs = new Map<string, string | null>();
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

export function rememberAvatars(
  list: readonly Pick<User, 'id' | 'avatarUrl'>[] | null | undefined,
): void {
  let changed = false;
  for (const u of list ?? []) {
    if (!u?.id || u.avatarUrl === undefined) continue;
    if (refs.get(u.id) !== u.avatarUrl) {
      refs.set(u.id, u.avatarUrl);
      changed = true;
    }
  }
  if (changed) emit();
}

export function avatarRefOf(userId: string | null | undefined): string | null | undefined {
  return userId ? refs.get(userId) : undefined;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useAvatarRef(userId: string | null | undefined): string | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => avatarRefOf(userId),
    () => avatarRefOf(userId),
  );
}

function isMemberList(data: unknown): data is ProjectMember[] {
  return Array.isArray(data) && data.every((m) => m && typeof m === 'object' && 'user' in m);
}

/** 监听查询缓存：成员列表（['p', pid, 'members']）和当前用户（['me']）一更新就收进索引 */
export function collectAvatarsFrom(qc: QueryClient): () => void {
  const scan = (key: readonly unknown[], data: unknown) => {
    if (key[0] === 'me' && key.length === 1) {
      const user = (data as { user?: User } | undefined)?.user;
      if (user) rememberAvatars([user]);
    } else if (key[0] === 'p' && key[2] === 'members' && key.length === 3 && isMemberList(data)) {
      rememberAvatars(data.map((m) => m.user));
    }
  };
  for (const q of qc.getQueryCache().getAll()) scan(q.queryKey, q.state.data);
  return qc.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' || event.type === 'added') {
      scan(event.query.queryKey, event.query.state.data);
    }
  });
}
