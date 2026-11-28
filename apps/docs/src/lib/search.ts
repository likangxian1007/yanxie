import type { SearchEntry } from '../../content-plugin';
import { escapeHtml } from './highlight';

export type { SearchEntry };

export interface SearchHit {
  entry: SearchEntry;
  score: number;
  /** 已转义并带 <mark class="hit"> 的摘录 */
  snippet: string;
}

export function terms(q: string): string[] {
  return q
    .toLowerCase()
    .split(/\s+/u)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function count(hay: string, needle: string): number {
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1 && n < 50) {
    n += 1;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
}

export function highlightTerms(text: string, ts: string[]): string {
  if (!ts.length) return escapeHtml(text);
  const lower = text.toLowerCase();
  const marks: [number, number][] = [];
  for (const t of ts) {
    let i = lower.indexOf(t);
    while (i !== -1) {
      marks.push([i, i + t.length]);
      i = lower.indexOf(t, i + t.length);
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  let out = '';
  let pos = 0;
  for (const [s, e] of marks) {
    if (s < pos) continue;
    out +=
      escapeHtml(text.slice(pos, s)) + `<mark class="hit">${escapeHtml(text.slice(s, e))}</mark>`;
    pos = e;
  }
  return out + escapeHtml(text.slice(pos));
}

export function snippetOf(text: string, ts: string[], radius = 60): string {
  const flat = text.replace(/\s+/gu, ' ').trim();
  const lower = flat.toLowerCase();
  let at = -1;
  for (const t of ts) {
    const i = lower.indexOf(t);
    if (i !== -1 && (at === -1 || i < at)) at = i;
  }
  if (at === -1)
    return highlightTerms(flat.slice(0, radius * 2), ts) + (flat.length > radius * 2 ? '…' : '');
  const start = Math.max(0, at - radius);
  const end = Math.min(flat.length, at + radius * 1.6);
  return (
    (start > 0 ? '…' : '') +
    highlightTerms(flat.slice(start, end), ts) +
    (end < flat.length ? '…' : '')
  );
}

/**
 * 打分：每个词都要出现在页标题 / 小节标题 / 正文之一；
 * 页标题命中 12 分，小节标题 7 分，正文每次 1 分（最多 6），整页的第一段（页首）再加 1。
 */
export function search(entries: SearchEntry[], q: string, limit = 40): SearchHit[] {
  const ts = terms(q);
  if (!ts.length) return [];
  const hits: SearchHit[] = [];
  for (const e of entries) {
    const title = e.pageTitle.toLowerCase();
    const heading = (e.heading ?? '').toLowerCase();
    const text = e.text.toLowerCase();
    let score = 0;
    let ok = true;
    for (const t of ts) {
      const s =
        (title.includes(t) ? 12 : 0) + (heading.includes(t) ? 7 : 0) + Math.min(6, count(text, t));
      if (s === 0) {
        ok = false;
        break;
      }
      score += s;
    }
    if (!ok) continue;
    if (!e.headingId) score += 1;
    hits.push({ entry: e, score, snippet: snippetOf(e.text, ts) });
  }
  hits.sort((a, b) => b.score - a.score);
  // 同一页最多 3 条，避免一页刷屏
  const perPage = new Map<string, number>();
  const out: SearchHit[] = [];
  for (const h of hits) {
    const k = `${h.entry.section}/${h.entry.slug}`;
    const n = perPage.get(k) ?? 0;
    if (n >= 3) continue;
    perPage.set(k, n + 1);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}
