/**
 * 学术检索漏斗卡与回复引用（feat/scholar-search）。
 *
 * 1. paper_search 在线程 / 个人会话里发一条 kind = 'widget' 的消息，
 *    meta = { widget: 'scholar_funnel', agentSessionId, funnel: ScholarFunnel }。
 *    前端把它渲染成「检索到 N → 去重 M → 纳入 K → 已在文献库 J」的卡片，J 按文献库实时对照。
 * 2. agent 回复里的引用：`[citekey, p.4 ¶2]`（文献库段落）和 `[[简称]](目标)`
 *    （目标为 #ppr_… / #fil_… / #msg_… / #doc_… / #thr_… 或 http(s) 网址），
 *    前端渲染成带编号的引用标记，悬停 / 点开看来源摘要，再跳到原处。
 */

export const SCHOLAR_FUNNEL_WIDGET = 'scholar_funnel';

export type ScholarSourceName = 'openalex' | 'crossref' | 'arxiv' | 'europepmc';

export interface ScholarFunnelPaper {
  title: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  doi: string | null;
  arxiv: string | null;
  /** 没有 DOI / arXiv 号时的源站页面 */
  url: string | null;
  /** 开放获取全文（PDF）链接 */
  oaPdf: string | null;
  citations: number | null;
  abstract: string | null;
  /** 检索时已在文献库（agent 可见范围）里的论文 id；前端会再按当前文献库实时对照 */
  libraryPaperId: string | null;
}

export interface ScholarFunnel {
  queries: string[];
  sources: Partial<
    Record<ScholarSourceName, { ok: true; count: number } | { ok: false; error: string }>
  >;
  filters: {
    yearFrom: number | null;
    yearTo: number | null;
    sort: 'relevance' | 'citations' | 'recent';
  };
  /** 各源原始返回条数之和 */
  retrieved: number;
  /** 按 DOI / arXiv 号 / 归一化标题去重后 */
  unique: number;
  /** 纳入（返回给 agent、显示在卡上）的篇数 */
  included: number;
  /** 检索时已在文献库的篇数 */
  inLibrary: number;
  papers: ScholarFunnelPaper[];
  searchedAt: string;
}

export interface ScholarFunnelMeta {
  widget: typeof SCHOLAR_FUNNEL_WIDGET;
  agentSessionId?: string;
  funnel: ScholarFunnel;
}

/** 从消息 meta 里取漏斗数据；格式不对返回 null（旧客户端 / 被改坏的数据） */
export function readScholarFunnel(meta: Record<string, unknown> | undefined): ScholarFunnel | null {
  if (!meta || meta.widget !== SCHOLAR_FUNNEL_WIDGET) return null;
  const f = meta.funnel as ScholarFunnel | undefined;
  if (!f || !Array.isArray(f.papers) || !Array.isArray(f.queries)) return null;
  return f;
}

/** 论文的规范对照键（小写 DOI、arXiv 号），用于判断「已在文献库」 */
export function scholarPaperKeys(p: {
  doi: string | null;
  arxiv?: string | null;
  arxivId?: string | null;
}): string[] {
  const keys: string[] = [];
  if (p.doi) keys.push(`doi:${p.doi.toLowerCase()}`);
  const ax = p.arxiv ?? p.arxivId;
  if (ax) keys.push(`arxiv:${ax.replace(/v\d+$/u, '')}`);
  const m = p.doi ? /^10\.48550\/arxiv\.(.+)$/iu.exec(p.doi) : null;
  if (m) keys.push(`arxiv:${m[1]!.replace(/v\d+$/u, '')}`);
  return keys;
}
