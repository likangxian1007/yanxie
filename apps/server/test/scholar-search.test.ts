import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { readScholarFunnel, type Project } from '@srh/shared';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';
import { agentSessions, messages, papers, projects, threads } from '../src/db/schema';
import { createProjectThread } from '../src/modules/threads/service';
import { createMessage } from '../src/modules/timeline/service';
import type { ToolContext } from '../src/agents/tools/types';
import type * as NetModuleNs from '../src/websearch/net';

type NetModule = typeof NetModuleNs;

/**
 * paper_search（agents/tools/scholar.ts）：四个源的请求参数、去重漏斗、文献库对照、检索漏斗卡。
 * 上游 API 全部用假响应，不联网。
 */
const calls: string[] = [];
vi.mock('../src/websearch/net', async (importOriginal) => {
  const real = await importOriginal<NetModule>();
  return {
    ...real,
    fetchApi: vi.fn(async (url: string) => {
      calls.push(url);
      const u = new URL(url);
      const json = (v: unknown) => ({
        status: 200,
        text: JSON.stringify(v),
        headers: new Headers(),
      });
      if (u.hostname === 'api.openalex.org')
        return json({
          results: [
            {
              title: 'Attention Is All You Need',
              doi: 'https://doi.org/10.48550/arXiv.1706.03762',
              publication_year: 2017,
              authorships: [
                { author: { display_name: 'Ashish Vaswani' } },
                { author: { display_name: 'Noam Shazeer' } },
              ],
              cited_by_count: 100000,
              abstract_inverted_index: { The: [0], dominant: [1] },
            },
            {
              title: 'Graph Contrastive Learning with Augmentations',
              doi: 'https://doi.org/10.5555/graphcl',
              publication_year: 2020,
              authorships: [{ author: { display_name: 'Yuning You' } }],
              best_oa_location: { pdf_url: 'https://example.org/graphcl.pdf' },
            },
          ],
        });
      if (u.hostname === 'api.crossref.org')
        return json({
          message: {
            items: [
              {
                DOI: '10.5555/GRAPHCL',
                title: ['Graph Contrastive Learning with Augmentations'],
                author: [{ given: 'Yuning', family: 'You' }],
                issued: { 'date-parts': [[2020, 12]] },
                'container-title': ['NeurIPS'],
              },
            ],
          },
        });
      if (u.hostname === 'www.ebi.ac.uk')
        return json({
          resultList: {
            result: [
              {
                id: '1',
                source: 'MED',
                pmid: '1',
                doi: '10.1000/bio',
                title: 'A biomedical transformer.',
                authorString: 'Li X, Wang Y.',
                pubYear: '2022',
                journalInfo: { journal: { title: 'Bioinformatics' } },
              },
            ],
          },
        });
      if (u.hostname === 'export.arxiv.org')
        return {
          status: 200,
          headers: new Headers(),
          text: `<feed><entry><id>http://arxiv.org/abs/1706.03762v7</id><title>Attention Is All You Need</title>
            <summary>The dominant sequence transduction models.</summary><published>2017-06-12T00:00:00Z</published>
            <author><name>Ashish Vaswani</name></author><link title="pdf" href="http://arxiv.org/pdf/1706.03762v7"/></entry></feed>`,
        };
      return { status: 404, text: '', headers: new Headers() };
    }),
  };
});

const { webTools, clearWebCache } = await import('../src/agents/tools/web');

let t: TestApp;
let project: Project;
let owner: Session;
let tc: ToolContext;

beforeAll(async () => {
  t = await makeApp({ AGENT_WEB: 'true' });
  const s = await setupProject(t.app, ['member']);
  project = s.project;
  owner = s.owner;
  const ctx = t.app.ctx;
  const ownerRef = { kind: 'user' as const, id: owner.user.id, name: owner.user.name };
  const root = await createMessage(ctx, {
    projectId: project.id,
    threadId: null,
    author: ownerRef,
    body: '找几篇 Transformer 和图对比学习的论文',
  });
  const { thread, sessionId } = await createProjectThread(ctx, {
    projectId: project.id,
    rootMessageId: root.id,
    title: '文献检索',
    workingForUserId: owner.user.id,
    actor: ownerRef,
  });
  const [threadRow] = await t.db.db.select().from(threads).where(eq(threads.id, thread.id));
  const [sessionRow] = await t.db.db
    .select()
    .from(agentSessions)
    .where(eq(agentSessions.id, sessionId));
  const [projectRow] = await t.db.db.select().from(projects).where(eq(projects.id, project.id));
  tc = {
    ctx,
    session: sessionRow!,
    project: projectRow!,
    thread: threadRow!,
    turnId: 'turn_test',
    actor: { kind: 'agent', id: sessionId, name: '研协' },
    requesterUserId: owner.user.id,
    visible: new Set(),
    setActivity: async () => {},
  };
  // 团队文献库里已有 Transformer（只存了 arXiv 号）
  await t.db.db.insert(papers).values({
    id: 'ppr_01JTRANSFORMER0000000000000',
    projectId: project.id,
    title: 'Attention Is All You Need',
    citekey: 'vaswani2017attention',
    arxivId: '1706.03762',
    source: 'arxiv',
    createdBy: ownerRef,
  });
}, 60_000);

afterAll(async () => {
  await t?.close();
});

beforeEach(() => {
  calls.length = 0;
  clearWebCache();
});

const tool = () => webTools.find((d) => d.name === 'paper_search')!;

describe('paper_search', () => {
  it('queries the four commercial-safe sources with polite-pool mailto, never Semantic Scholar', async () => {
    await tool().run(tc, tool().schema.parse({ query: 'attention' }));
    const hosts = new Set(calls.map((c) => new URL(c).hostname));
    expect([...hosts].sort()).toEqual([
      'api.crossref.org',
      'api.openalex.org',
      'export.arxiv.org',
      'www.ebi.ac.uk',
    ]);
    expect(calls.some((c) => c.includes('semanticscholar'))).toBe(false);
    const oa = new URL(calls.find((c) => c.includes('openalex'))!);
    expect(oa.searchParams.get('mailto')).toBe('ops@thinkloft.io');
    const cr = new URL(calls.find((c) => c.includes('crossref'))!);
    expect(cr.searchParams.get('mailto')).toBe('ops@thinkloft.io');
  });

  it('dedupes by DOI / arXiv id, reports the funnel and marks library papers', async () => {
    const out = (await tool().run(tc, tool().schema.parse({ query: 'attention' }))) as {
      funnel: { retrieved: number; after_dedup: number; included: number; in_library: number };
      results: {
        title: string;
        doi: string | null;
        arxiv: string | null;
        cite: string;
        in_library?: { citekey: string };
      }[];
      card_message_id?: string;
    };
    // openalex 2 + crossref 1 + europepmc 1 + arxiv 1 = 5 → 去重后 3（Transformer、GraphCL、生物医学那篇）
    expect(out.funnel).toEqual({ retrieved: 5, after_dedup: 3, included: 3, in_library: 1 });
    const transformer = out.results.find((r) => r.arxiv === '1706.03762')!;
    expect(transformer.in_library?.citekey).toBe('vaswani2017attention');
    expect(transformer.cite).toBe('[[Vaswani et al. 2017]](#ppr_01JTRANSFORMER0000000000000)');
    const graphcl = out.results.find((r) => r.doi === '10.5555/graphcl')!;
    expect(graphcl.cite).toBe('[[You 2020]](https://doi.org/10.5555/graphcl)');
    expect(graphcl.in_library).toBeUndefined();

    // 线程里发了一张检索漏斗卡（widget），不唤醒协调者
    expect(out.card_message_id).toMatch(/^msg_/u);
    const [card] = await t.db.db
      .select()
      .from(messages)
      .where(and(eq(messages.id, out.card_message_id!), eq(messages.threadId, tc.thread!.id)));
    expect(card?.kind).toBe('widget');
    const funnel = readScholarFunnel(card!.meta as Record<string, unknown>)!;
    expect(funnel).toMatchObject({ retrieved: 5, unique: 3, included: 3, inLibrary: 1 });
    expect(funnel.sources.openalex).toEqual({ ok: true, count: 2 });
    expect(card!.body).toContain('检索到 5 篇');
  });

  it('caps included papers and keeps the arXiv gate serial', async () => {
    const out = (await tool().run(
      tc,
      tool().schema.parse({ query: ['attention', 'graph contrastive'], max_results: 2 }),
    )) as { funnel: { included: number; after_dedup: number } };
    expect(out.funnel.included).toBe(2);
    expect(out.funnel.after_dedup).toBe(3);
  }, 20_000);
});
