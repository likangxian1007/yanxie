import { parseCitationMarkers } from '@srh/shared';

/**
 * agent 回复里的引用 → 编号引用标记。
 *
 * 认两种写法（工具结果的 cite 字段给的就是这两种，提示词共享协议 §10 有约定）：
 * 1. `[[简称]](目标)`：目标是 #ppr_…（文献库论文）、#fil_…（项目文件）、#msg_… / #dec_…（消息）、
 *    #doc_… / #thr_… / #nb_…（站内对象），或 http(s) 网址（网页、DOI、arXiv）；
 * 2. `[citekey, p.4 ¶2]`：文献库段落（library_search / library_read 给的定位）。
 * 普通链接 `[标题](#thr_…)` 不算引用，照旧是链接。代码块里的内容不动。
 *
 * 同一个来源在一条消息里只编一个号，按第一次出现排序；正文里换成 `[n](#srh-cite-n)`，
 * 由 Markdown 的链接渲染换回引用标记。
 */

export type CitationKind = 'paper' | 'passage' | 'file' | 'message' | 'object' | 'web';

export interface Citation {
  n: number;
  kind: CitationKind;
  /** 模型写的简称（passage 为 citekey） */
  label: string;
  /** ppr_ / fil_ / msg_ / doc_ … 或网址 */
  target: string;
  /** passage：页码、段号 */
  page?: number;
  para?: number | null;
}

export const CITE_HREF_PREFIX = '#srh-cite-';

const OBJECT_ID = /^#((?:ppr|fil|msg|dec|doc|thr|nb|rpt|rrc|rsr|rwi|cp)_[0-9A-Za-z]+)(#[\w-]+)?$/u;

export function classifyTarget(raw: string): { kind: CitationKind; target: string } | null {
  const t = raw.trim();
  if (/^https?:\/\//iu.test(t)) return { kind: 'web', target: t };
  const m = OBJECT_ID.exec(t);
  if (!m) return null;
  const id = m[1]!;
  const prefix = id.slice(0, id.indexOf('_'));
  if (prefix === 'ppr') return { kind: 'paper', target: id };
  if (prefix === 'fil') return { kind: 'file', target: id };
  if (prefix === 'msg' || prefix === 'dec') return { kind: 'message', target: id };
  return { kind: 'object', target: id + (m[2] ?? '') };
}

/** `[[简称]](目标)`；简称里不能有方括号和换行 */
const LINK_CITE = /\[\[([^[\]\n]{1,120})\]\]\(\s*<?([^()\s<>]+)>?\s*\)/gu;

export interface EncodedCitations {
  markdown: string;
  citations: Citation[];
}

function encodeSegment(text: string, add: (c: Omit<Citation, 'n'>) => number): string {
  // 两种写法一起按出现位置排序，编号才和阅读顺序一致
  const found: { start: number; end: number; c: Omit<Citation, 'n'> }[] = [];
  for (const m of text.matchAll(LINK_CITE)) {
    const t = classifyTarget(m[2]!);
    if (!t) continue;
    found.push({
      start: m.index,
      end: m.index + m[0].length,
      c: { kind: t.kind, label: m[1]!.trim(), target: t.target },
    });
  }
  // [citekey, p.4 ¶2]：只认带 citekey 的（不带的是单篇问答的写法）；落在 [[…]](…) 里的跳过
  for (const m of parseCitationMarkers(text)) {
    if (!m.citekey) continue;
    if (found.some((f) => m.start < f.end && m.end > f.start)) continue;
    found.push({
      start: m.start,
      end: m.end,
      c: { kind: 'passage', label: m.citekey, target: m.citekey, page: m.page, para: m.para },
    });
  }
  if (!found.length) return text;
  found.sort((x, y) => x.start - y.start);
  let out = '';
  let last = 0;
  for (const f of found) {
    out += text.slice(last, f.start);
    const n = add(f.c);
    out += `[${n}](${CITE_HREF_PREFIX}${n})`;
    last = f.end;
  }
  return out + text.slice(last);
}

const keyOf = (c: Omit<Citation, 'n'>) =>
  c.kind === 'passage' ? `passage:${c.target}:${c.page}:${c.para ?? ''}` : `${c.kind}:${c.target}`;

export function encodeCitations(text: string): EncodedCitations {
  const citations: Citation[] = [];
  const index = new Map<string, number>();
  const add = (c: Omit<Citation, 'n'>) => {
    const key = keyOf(c);
    const hit = index.get(key);
    if (hit) return hit;
    const n = citations.length + 1;
    citations.push({ ...c, n });
    index.set(key, n);
    return n;
  };
  // 代码块（``` 围栏和行内 `…`）原样保留
  const parts = text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/u);
  const markdown = parts.map((p, i) => (i % 2 === 1 ? p : encodeSegment(p, add))).join('');
  return { markdown, citations };
}

export function citationNumber(href: string | undefined): number | null {
  if (!href?.startsWith(CITE_HREF_PREFIX)) return null;
  const n = Number(href.slice(CITE_HREF_PREFIX.length));
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** 网址的显示名：去掉 www. 的主机名 */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, '');
  } catch {
    return url;
  }
}
