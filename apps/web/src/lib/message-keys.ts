/**
 * 乐观消息（tmp_…）被服务端的正式消息替换后，列表仍用原来的 key 渲染同一个组件：
 * 不重新挂载，就不会把入场动画再播一遍，也不会在「发送中 → 已发出」时闪一下。
 */
const keys = new Map<string, string>();
const MAX = 200;

export function linkTemporaryMessage(realId: string, temporaryId: string) {
  if (realId === temporaryId || keys.has(realId)) return;
  keys.set(realId, temporaryId);
  if (keys.size > MAX) keys.delete(keys.keys().next().value!);
}

export function messageRenderKey(id: string): string {
  return keys.get(id) ?? id;
}
