import type { AgentStep } from '@srh/shared';
import { tr } from '@/lib/i18n';

/*
 * agent 步骤里给模型看的内部文字 → 给人看的样子。
 *
 * 唤醒步骤（note/wake）的原文是服务端拼给模型的 <wake> 信封：<message from=… trust=… id=…>、
 * <system-note>、<command-expansion>、<thread-state> 等，只有模型需要；成员只该看到「收到了什么」。
 * 运行时插给 agent 的提醒（note/nudge、note/goal_reminder，新记录带 data.internal）根本不给人看。
 * 新记录服务端会在 data 里带好 summary / internal；这里也兜住没带的历史步骤。
 */

/** 运行时写给 agent 的提醒步骤的名字（工作过程、执行记录里都不显示） */
const INTERNAL_NOTE_NAMES: ReadonlySet<string> = new Set(['nudge', 'goal_reminder']);

/** 只给 agent 看的步骤：运行时提醒，或者整段就是一条 <system-note> 的 note */
export function isInternalStep(step: Pick<AgentStep, 'kind' | 'name' | 'content' | 'data'>) {
  if (step.kind !== 'note') return false;
  if (step.data.internal === true) return true;
  if (step.name && INTERNAL_NOTE_NAMES.has(step.name)) return true;
  // 名字缺失的旧记录：内容整段是 <system-note>…</system-note>
  return step.name !== 'wake' && /^\s*<system-note>[\s\S]*<\/system-note>\s*$/u.test(step.content);
}

export function stripNote(text: string): string {
  return text.replace(/<\/?system-note>/gu, '').trim();
}

const ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&amp;': '&',
};

/** 服务端 esc / attr 的逆操作（&amp; 最后换，避免 &amp;lt; 被换两次） */
export function unescapeXml(text: string): string {
  return text.replace(/&(?:lt|gt|quot|#39|apos|amp);/gu, (m) => ENTITIES[m] ?? m);
}

/** 只给模型看、整块都不该露出来的标签 */
const DROP_BLOCKS =
  /<(system-note|command-expansion|attachments|thread-state|stored-prompt)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gu;

/** 去掉内部块和所有标签，只留正文（一行） */
export function plainText(xml: string): string {
  return unescapeXml(
    xml
      .replace(DROP_BLOCKS, ' ')
      .replace(/<[^>]*>?/gu, ' ')
      .replace(/\s+/gu, ' '),
  ).trim();
}

function attrsOf(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, k, v] of raw.matchAll(/([\w-]+)="([^"]*)"/gu)) out[k!] = unescapeXml(v ?? '');
  return out;
}

function attachmentCount(inner: string): number {
  const block = /<attachments>([\s\S]*?)(?:<\/attachments>|$)/u.exec(inner)?.[1] ?? '';
  return block.split('\n').filter((l) => l.trim().startsWith('- ')).length;
}

/** 一条 <message>：成员原话（附件只说个数）；协调者转交的是被引用的原话，没有就是它的说明 */
function messageLine(inner: string): string | null {
  if (/<coordinator-relay\b/u.test(inner)) {
    const cited = [...inner.matchAll(/<cited\b[^>]*>([\s\S]*?)(?:<\/cited>|$)/gu)]
      .map(([, body]) => plainText(body ?? ''))
      .filter(Boolean);
    if (cited.length) return cited.join(' / ');
    const note = /<note>([\s\S]*?)(?:<\/note>|$)/u.exec(inner)?.[1];
    return note ? plainText(note) || null : null;
  }
  const files = attachmentCount(inner);
  const text = plainText(inner);
  if (!files) return text || null;
  return text
    ? tr('{text}（{count} 个附件）', { text, count: files })
    : tr('{count} 个附件', { count: files });
}

const TOP_LEVEL =
  /<(message|subagent-finished|decision-answered|claim-conflict|routine|stalled-thread|cross-session-message|continue|claim-released|thread-delivered|upstream-changed)\b([^>]*)>([\s\S]*?)(?:<\/\1>|$)/gu;

/**
 * 唤醒信封里的每一项 → 一句给人看的话（内部提示、指令说明都不出现）。
 * messages=false 时跳过 <message>（服务端已经在 summary 里给了原话）。
 */
export function wakeLines(text: string, messages = true): string[] {
  const lines: string[] = [];
  // 服务端按预算截断时补的说明（只写给模型看）
  const body = text.replace(/\n…（本次唤醒内容超出预算[^）]*）\s*$/u, '');
  for (const [, tag, rawAttrs, inner = ''] of body.matchAll(TOP_LEVEL)) {
    const a = attrsOf(rawAttrs ?? '');
    let line: string | null = null;
    switch (tag) {
      case 'message':
        line = messages ? messageLine(inner) : null;
        break;
      case 'subagent-finished': {
        const name = a.name ?? '';
        line =
          a.status === 'done'
            ? tr('子 agent {name} 交回了结论', { name })
            : a.status === 'stopped'
              ? tr('子 agent {name} 被停下了', { name })
              : tr('子 agent {name} 出错了', { name });
        break;
      }
      case 'decision-answered':
        line = tr('{by} 回答了决策：{question}', { by: a.by ?? '', question: plainText(inner) });
        break;
      case 'claim-conflict':
        line = tr('和 {by} 的认领重叠：{resource}', { by: a.by ?? '', resource: a.resource ?? '' });
        break;
      case 'routine':
        line = tr('定时任务「{title}」', { title: a.title ?? '' });
        break;
      case 'stalled-thread':
        line = tr('线程「{title}」停滞了', { title: a.title ?? '' });
        break;
      case 'cross-session-message':
        line = tr('「{title}」转来一条消息', { title: a['from-title'] ?? '' });
        break;
      case 'continue':
        line = a.by ? tr('{by} 让它接着做', { by: a.by }) : tr('上一轮用满了步数，自动接着做');
        break;
      case 'claim-released':
        line = tr('{by} 释放了 {resource}', { by: a.by ?? '', resource: a.resource ?? '' });
        break;
      case 'thread-delivered':
        line = tr('线程「{title}」交付了结果', { title: a.title ?? '' });
        break;
      case 'upstream-changed':
        line = tr('{by} 改了「{title}」', { by: a.by ?? '', title: a.title ?? '' });
        break;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * 唤醒步骤的一行摘要：优先用服务端记好的 summary（只含成员原话），
 * 否则从信封里解析；只剩内部提示时按唤醒原因给一句兜底。绝不返回原始标签。
 */
export function wakeSummary(text: string, data: Record<string, unknown> = {}): string {
  // summary 是成员原文（没转义过），只压成一行
  const summary = typeof data.summary === 'string' ? data.summary.replace(/\s+/gu, ' ').trim() : '';
  if (!/<wake\b/u.test(text)) return summary || plainText(text);
  const lines = summary ? [summary, ...wakeLines(text, false)] : wakeLines(text);
  if (lines.length) return lines.join(tr('；'));
  const reason = /<wake\b[^>]*\breason="([^"]*)"/u.exec(text)?.[1];
  if (reason === 'resume') return tr('服务重启后接着做');
  if (reason === 'continue') return tr('接着做上一轮没做完的');
  return tr('平台通知');
}
