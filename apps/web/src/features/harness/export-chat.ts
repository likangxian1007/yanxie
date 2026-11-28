import type { Message, Page } from '@srh/shared';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';

/** 最多导出这么多条，避免超长会话把浏览器拖死 */
export const EXPORT_MAX = 2000;

function stamp(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 消息 → Markdown：每条一个小标题（作者 · 时间），正文原样；系统消息写成引用 */
export function chatMarkdown(
  title: string,
  messages: readonly Message[],
  now = new Date(),
): string {
  const lines = [
    `# ${title}`,
    '',
    tr('导出于 {at}，共 {n} 条消息', { at: stamp(now.toISOString()), n: messages.length }),
    '',
  ];
  for (const m of messages) {
    if (m.author.kind === 'system') {
      lines.push(`> ${m.body.replace(/\n/gu, '\n> ')}`, '');
      continue;
    }
    lines.push(
      `## ${m.author.name} · ${stamp(m.createdAt)}`,
      '',
      m.body.trim() || tr('（无正文）'),
      '',
    );
  }
  return lines.join('\n');
}

/** 文件名里不能有的字符换成 - */
export function exportFileName(title: string, now = new Date()): string {
  const safe =
    title
      .replace(/[\\/:*?"<>|\s]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 60) || 'chat';
  const d = now.toISOString().slice(0, 10);
  return `${safe}-${d}.md`;
}

/** 按时间正序拉完一个对话的全部消息（协调者：时间线；线程：线程消息） */
export async function fetchAllMessages(
  projectId: string,
  threadId: string | null,
): Promise<Message[]> {
  const path = threadId
    ? `/projects/${projectId}/threads/${threadId}/messages`
    : `/projects/${projectId}/timeline`;
  const out: Message[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<Message> = await api.get<Page<Message>>(path, {
      query: { order: 'asc', limit: 100, ...(cursor ? { cursor } : {}) },
    });
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && out.length < EXPORT_MAX);
  return out.slice(0, EXPORT_MAX);
}

/** 生成并下载 Markdown 文件 */
export function downloadMarkdown(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
