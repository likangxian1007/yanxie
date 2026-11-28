import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { SCHOLAR_FUNNEL_WIDGET, type ScholarFunnel, type ScholarFunnelPaper } from '@srh/shared';
import { papers } from '../../db/schema';
import { visiblePaperIds } from '../../modules/library/service';
import { createMessage } from '../../modules/timeline/service';
import {
  arxivFromDoi,
  mergeRanked,
  PAPER_SOURCES,
  searchSources,
  type Paper,
  type PaperSource,
  type SourceLists,
} from '../../websearch/scholarly';
import { agentViewer } from './viewer';
import { ALL_ROLES, defineTool, ToolError, type ToolContext } from './types';

/**
 * paper_search：直连 OpenAlex、Crossref、arXiv、Europe PMC 检索论文（Semantic Scholar 许可限非商业，不接）。
 *
 * - 多个检索式各自并发查四个源，全部结果一起按 DOI / arXiv 号 / 归一化标题去重、倒数排名融合；
 * - 返回精简字段（标题、作者、年份、期刊会议、DOI / arXiv、摘要片段、开放获取全文链接），
 *   并标出哪些已经在项目文献库里（按 DOI / arXiv 号对照），每条带一个现成的引用写法 cite；
 * - 在线程 / 个人会话里同时发一张「检索漏斗」卡（message.kind = widget），成员能一键加入文献库。
 * 限速：arXiv 走全进程闸门（3 秒一次、单连接），OpenAlex / Crossref 带 mailto 进礼貌池；
 * 同一检索式 10 分钟内命中缓存，不重复打上游。
 */

const CACHE_TTL_MS = 10 * 60_000;
const cache = new Map<string, { at: number; value: SourceLists }>();

export function clearScholarCache() {
  cache.clear();
}

async function cachedSources(key: string, fn: () => Promise<SourceLists>): Promise<SourceLists> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return value;
}

const clip = (s: string | null, n: number) => (s && s.length > n ? `${s.slice(0, n)}…` : s);

/** 「Vaswani 2017」：第一作者的姓 + 年份；中文名用全名 */
export function shortLabel(p: Pick<Paper, 'authors' | 'year' | 'title'>): string {
  const first = p.authors[0]?.trim();
  let who = first
    ? /[\u3400-\u9fff]/u.test(first)
      ? first
      : (first.split(/\s+/u).pop() ?? first)
    : clip(p.title, 24)!;
  if (p.authors.length > 1 && first && !/^等 /u.test(p.authors[1]!))
    who += /[\u3400-\u9fff]/u.test(first) ? ' 等' : ' et al.';
  return p.year ? `${who} ${p.year}` : who;
}

/** 论文的外部落脚点：DOI > arXiv > 源站页面 */
export function paperTarget(p: Pick<Paper, 'doi' | 'arxiv_id' | 'url'>): string | null {
  if (p.doi) return `https://doi.org/${p.doi}`;
  if (p.arxiv_id) return `https://arxiv.org/abs/${p.arxiv_id}`;
  return p.url;
}

/** 已在文献库里的论文（agent 能看到的那部分），按 DOI / arXiv 号对照 */
async function libraryMatches(tc: ToolContext, list: Paper[]) {
  const dois = [...new Set(list.map((p) => p.doi).filter((d): d is string => Boolean(d)))];
  const arxivs = [
    ...new Set(
      list.map((p) => p.arxiv_id ?? arxivFromDoi(p.doi)).filter((d): d is string => Boolean(d)),
    ),
  ];
  const found = new Map<string, { paper_id: string; citekey: string }>();
  if (!dois.length && !arxivs.length) return found;
  const conds = [
    ...(dois.length ? [inArray(sql<string>`lower(${papers.doi})`, dois)] : []),
    ...(arxivs.length ? [inArray(papers.arxivId, arxivs)] : []),
  ];
  const rows = await tc.ctx.db.db
    .select({ id: papers.id, citekey: papers.citekey, doi: papers.doi, arxivId: papers.arxivId })
    .from(papers)
    .where(and(eq(papers.projectId, tc.project.id), isNull(papers.archivedAt), or(...conds)));
  if (!rows.length) return found;
  const visible = await visiblePaperIds(tc.ctx, tc.project.id, await agentViewer(tc));
  for (const r of rows) {
    if (!visible.has(r.id)) continue;
    const hit = { paper_id: r.id, citekey: r.citekey };
    if (r.doi) found.set(`doi:${r.doi.toLowerCase()}`, hit);
    if (r.arxivId) found.set(`arxiv:${r.arxivId}`, hit);
  }
  return found;
}

function compact(p: Paper, lib: { paper_id: string; citekey: string } | undefined) {
  const target = paperTarget(p);
  const label = shortLabel(p);
  // authorList 已把超过 8 人的写成「…, 等 N 人」，这里再收到 4 人
  const tail = p.authors[p.authors.length - 1] ?? '';
  const total = Number(/^等 (\d+) 人$/u.exec(tail)?.[1]) || p.authors.length;
  const named = p.authors.filter((a) => !/^等 \d+ 人$/u.test(a));
  const authors = total > 4 ? [...named.slice(0, 4), `等 ${total} 人`] : named;
  return {
    title: p.title,
    authors,
    year: p.year,
    venue: p.venue,
    doi: p.doi,
    arxiv: p.arxiv_id ?? arxivFromDoi(p.doi),
    ...(p.doi || p.arxiv_id ? {} : { url: p.url }),
    oa_pdf: p.pdf_url,
    citations: p.citations,
    abstract: clip(p.abstract, 300),
    sources: p.sources,
    ...(lib ? { in_library: lib } : {}),
    cite: lib
      ? `[[${label}]](#${lib.paper_id})`
      : target
        ? `[[${label}]](${target})`
        : `（${label}，出处待补）`,
  };
}

type Compact = ReturnType<typeof compact>;

function funnelPaper(c: Compact): ScholarFunnelPaper {
  return {
    title: c.title,
    authors: c.authors,
    year: c.year,
    venue: c.venue,
    doi: c.doi,
    arxiv: c.arxiv,
    url: c.url ?? null,
    oaPdf: c.oa_pdf,
    citations: c.citations,
    abstract: c.abstract,
    libraryPaperId: c.in_library?.paper_id ?? null,
  };
}

/** 卡片正文：在不渲染卡片的地方（通知、导出、旧客户端）也能看懂 */
export function funnelText(f: ScholarFunnel): string {
  const q = f.queries.map((x) => `「${x}」`).join('、');
  return `检索文献 ${q}：检索到 ${f.retrieved} 篇 → 去重后 ${f.unique} 篇 → 纳入 ${f.included} 篇 → 已在文献库 ${f.inLibrary} 篇`;
}

export const paperSearchTool = (enabled: (ctx: { config: never }) => boolean) =>
  defineTool({
    name: 'paper_search',
    description:
      '学术文献检索：直连 OpenAlex、Crossref、arXiv 和 Europe PMC（生物医学），多个检索式的结果一起按 DOI / arXiv 号去重合并。' +
      '返回精简字段（标题、作者、年份、期刊会议、DOI、arXiv 号、摘要片段、开放获取全文链接 oa_pdf），标出已在文献库的论文（in_library），每条带现成的引用写法 cite。' +
      '一次把不同角度的检索式放进 query 数组（中英文、同义词、方法名），不要拆成多次调用；线程里会显示一张检索漏斗卡，成员能从卡上一键加入文献库。' +
      '值得精读的用 library_import(doi / arxiv) 导入后再 library_read；没导入的只能据摘要。',
    roles: ALL_ROLES,
    enabled: enabled as never,
    schema: z.object({
      query: z
        .union([z.string().min(1).max(300), z.array(z.string().min(1).max(300)).min(1).max(5)])
        .describe('检索式，或一组不同角度的检索式（中英文、同义词、方法名），最多 5 个'),
      max_results: z
        .number()
        .int()
        .min(1)
        .max(30)
        .optional()
        .describe('去重后最多纳入几篇，默认 12'),
      year_from: z.number().int().min(1900).max(2100).optional(),
      year_to: z.number().int().min(1900).max(2100).optional(),
      sort: z.enum(['relevance', 'citations', 'recent']).optional(),
      sources: z
        .array(z.enum(['openalex', 'crossref', 'arxiv', 'europepmc']))
        .min(1)
        .optional()
        .describe('只查这些源；默认全部。生物医学选题可只用 europepmc + openalex'),
    }),
    async run(tc, args) {
      const cfg = tc.ctx.config as unknown as { RESEARCH_CONTACT_EMAIL?: string };
      const queries = [...new Set(Array.isArray(args.query) ? args.query : [args.query])];
      const max = args.max_results ?? 12;
      const sort = args.sort ?? 'relevance';
      const sources: PaperSource[] = args.sources ?? PAPER_SOURCES;
      const opts = {
        // 每个源取的条数：单源 2×，多检索式时每式少取一些，总量够去重和排序
        max: Math.max(5, Math.min(15, Math.ceil((max * 1.5) / queries.length))),
        yearFrom: args.year_from,
        yearTo: args.year_to,
        sort,
        sources,
        mailto: cfg.RESEARCH_CONTACT_EMAIL || 'ops@thinkloft.io',
      };
      await tc.setActivity?.(`在学术库里检索：${clip(queries[0]!, 30)}`);
      const lists: Paper[][] = [];
      const status: Record<string, Record<string, string>> = {};
      const errors: string[] = [];
      let retrieved = 0;
      for (const q of queries) {
        try {
          const r = await cachedSources(`${q}|${JSON.stringify(opts)}`, () =>
            searchSources(q, opts),
          );
          status[q] = r.status;
          lists.push(...r.lists);
          retrieved += r.retrieved;
        } catch (err) {
          errors.push(`${q}：${(err as Error).message}`);
        }
      }
      if (lists.length === 0) throw new ToolError(errors.join('\n') || '学术源都没有返回结果');
      const merged = mergeRanked(lists, Number.POSITIVE_INFINITY, sort);
      const picked = merged.slice(0, max);
      const lib = await libraryMatches(tc, picked).catch(() => new Map());
      const results = picked.map((p) => {
        const arxiv = p.arxiv_id ?? arxivFromDoi(p.doi);
        return compact(
          p,
          (p.doi ? lib.get(`doi:${p.doi}`) : undefined) ??
            (arxiv ? lib.get(`arxiv:${arxiv}`) : undefined),
        );
      });
      const inLibrary = results.filter((r) => r.in_library).length;
      const funnel: ScholarFunnel = {
        queries,
        sources: Object.fromEntries(
          sources.map((s) => {
            const per = queries.map((q) => status[q]?.[s]).filter(Boolean) as string[];
            const failed = per.length > 0 && per.every((v) => v.startsWith('失败'));
            const count = per.reduce((n, v) => n + (Number(/（(\d+)）/u.exec(v)?.[1]) || 0), 0);
            return [
              s,
              failed ? { ok: false, error: per[0]!.replace(/^失败：/u, '') } : { ok: true, count },
            ];
          }),
        ),
        filters: {
          yearFrom: args.year_from ?? null,
          yearTo: args.year_to ?? null,
          sort,
        },
        retrieved,
        unique: merged.length,
        included: results.length,
        inLibrary,
        papers: results.map(funnelPaper),
        searchedAt: new Date().toISOString(),
      };
      let cardId: string | null = null;
      if (tc.thread && results.length > 0) {
        try {
          const msg = await createMessage(tc.ctx, {
            projectId: tc.project.id,
            threadId: tc.thread.id,
            author: tc.actor,
            kind: 'widget',
            body: funnelText(funnel),
            meta: { widget: SCHOLAR_FUNNEL_WIDGET, agentSessionId: tc.session.id, funnel },
          });
          cardId = msg.id;
        } catch (err) {
          console.error('[paper_search] 检索漏斗卡发送失败', err);
        }
      }
      return {
        funnel: {
          retrieved,
          after_dedup: merged.length,
          included: results.length,
          in_library: inLibrary,
        },
        results,
        sources_status: queries.length === 1 ? status[queries[0]!] : status,
        ...(errors.length ? { errors } : {}),
        ...(cardId ? { card_message_id: cardId } : {}),
        searched_at: funnel.searchedAt,
        note:
          results.length === 0
            ? '没有检索到论文：换英文术语、同义词或放宽年份再试'
            : '作者、年份、DOI 以这里返回的为准；没导入文献库读过原文的结论要标“据摘要”。回复里引用时直接用每条的 cite。' +
              (cardId
                ? '成员已经能在线程里的检索漏斗卡上看到这些结果，回复里不必再逐条罗列。'
                : ''),
      };
    },
  });
