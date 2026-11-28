/**
 * 本地演示：起一个临时 PGlite 实例，注册演示账号和项目，在线程里真实调用一次 paper_search
 * （直连 OpenAlex / Crossref / arXiv / Europe PMC），再发一条带引用的 agent 回复，方便截图。
 * 用法：DATABASE_URL= PORT=8799 tsx scripts/scholar-demo.ts
 * 只用于本地开发；不读取 .env 里的密钥，不连生产库。
 */
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import { migrationsFolder } from '../src/db/migrate';
import { agentSessions, papers, projects, threads } from '../src/db/schema';
import { createProjectThread } from '../src/modules/threads/service';
import { createMessage } from '../src/modules/timeline/service';
import { writeProjectFile } from '../src/modules/files/service';
import { webTools } from '../src/agents/tools/web';
import type { ToolContext } from '../src/agents/tools/types';

const config = loadConfig();
const db = await createDb(config.DATABASE_URL);
await db.migrate(migrationsFolder());
const app = await buildApp({ config: { ...config, AGENT_WEB: true }, db, version: 'demo' });
await app.listen({ port: config.PORT, host: '127.0.0.1' });

const email = 'demo@thinkloft.io';
const password = 'demo-password-123';
let res = await app.inject({
  method: 'POST',
  url: '/api/v1/auth/register',
  payload: { email, password, name: '林知远' },
});
if (res.statusCode >= 400)
  res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
const cookie = String(res.headers['set-cookie']).split(';')[0]!;
const body0 = res.json() as { id: string; name: string } & { user?: { id: string; name: string } };
const user = body0.user ?? body0;
const proj = await app.inject({
  method: 'POST',
  url: '/api/v1/projects',
  headers: { cookie },
  payload: { name: '图对比学习综述' },
});
const project = proj.json() as { id: string };
const ctx = app.ctx;
const ownerRef = { kind: 'user' as const, id: user.id, name: user.name };

// 文献库里先放一篇（真实论文：Vaswani et al. 2017，arXiv 1706.03762），用于演示「已入库」与段落引用
const imp = await app.inject({
  method: 'POST',
  url: `/api/v1/projects/${project.id}/library/papers`,
  headers: { cookie },
  payload: { arxiv: '1706.03762' },
});
const transformer = (imp.json() as { paper: { id: string; citekey: string } }).paper;
// GraphCL（arXiv 2010.13902）也先放进文献库，演示漏斗里的「已入库」
await app.inject({
  method: 'POST',
  url: `/api/v1/projects/${project.id}/library/papers`,
  headers: { cookie },
  payload: { arxiv: '2010.13902' },
});

const root = await createMessage(ctx, {
  projectId: project.id,
  threadId: null,
  author: ownerRef,
  body: '帮我找一下图对比学习（graph contrastive learning）2019 年以来的代表论文，顺便和 Transformer 的注意力机制对照一下。',
});
const { thread, sessionId } = await createProjectThread(ctx, {
  projectId: project.id,
  rootMessageId: root.id,
  title: '图对比学习文献检索',
  workingForUserId: user.id,
  actor: ownerRef,
});
const [threadRow] = await db.db.select().from(threads).where(eq(threads.id, thread.id));
const [sessionRow] = await db.db
  .select()
  .from(agentSessions)
  .where(eq(agentSessions.id, sessionId));
const [projectRow] = await db.db.select().from(projects).where(eq(projects.id, project.id));
const tc: ToolContext = {
  ctx,
  session: sessionRow!,
  project: projectRow!,
  thread: threadRow!,
  turnId: 'turn_demo',
  actor: { kind: 'agent', id: sessionId, name: '研协' },
  requesterUserId: user.id,
  visible: new Set(),
  setActivity: async () => {},
};
const tool = webTools.find((t) => t.name === 'paper_search')!;
const out = (await tool.run(
  tc,
  tool.schema.parse({
    query: ['graph contrastive learning', 'contrastive self-supervised learning on graphs'],
    max_results: 8,
    year_from: 2019,
  }),
)) as {
  funnel: unknown;
  results: { title: string; cite: string; in_library?: unknown }[];
  sources_status: unknown;
};
console.log(JSON.stringify(out.funnel), JSON.stringify(out.sources_status));
for (const r of out.results) console.log(r.cite, '|', r.title);

const { file } = await writeProjectFile(
  ctx,
  ownerRef,
  project.id,
  'notes/gcl-benchmarks.csv',
  'model,dataset,acc\nGraphCL,PROTEINS,74.4\n',
  'text/csv',
);
const fileId = file.id;

// 等文献库把两篇解析完（citekey 会在拿到元数据后改成正式的），再取最新的 citekey
for (let i = 0; i < 90; i++) {
  const [row] = await db.db.select().from(papers).where(eq(papers.id, transformer.id));
  if (row?.status === 'ready' || row?.status === 'failed') {
    transformer.citekey = row.citekey;
    break;
  }
  await new Promise((r) => setTimeout(r, 2000));
}
const notTransformer = out.results.filter((r) => !r.in_library).slice(0, 2);
const body = [
  '检索结果在上面的漏斗卡里，挑几篇和你的问题最相关的说一下：',
  '',
  `1. **图对比学习的起点**：${notTransformer[0]?.cite ?? ''} 用数据增强构造正负样本，在图分类上接近有监督基线；${notTransformer[1]?.cite ?? ''} 把增强方式扩展到自适应。`,
  `2. **和 Transformer 的对照**：Transformer 完全用自注意力替代循环结构 [${transformer.citekey}, p.2 ¶1]，多头注意力的定义见 [${transformer.citekey}, p.4 ¶2]。图对比学习里的读出层也常用注意力池化。`,
  fileId
    ? `3. 你之前上传的基准表 [[gcl-benchmarks.csv]](#${fileId}) 里 GraphCL 在 PROTEINS 上是 74.4，和论文报告一致。`
    : '',
  `4. 这个方向的讨论起点是 [[${user.name}的消息]](#${root.id})。`,
  '',
  '值得精读的我建议先加入文献库再看全文。',
]
  .filter(Boolean)
  .join('\n');
await createMessage(ctx, {
  projectId: project.id,
  threadId: thread.id,
  author: { kind: 'agent', id: sessionId, name: '研协' },
  body,
  meta: { agentSessionId: sessionId },
});
console.log(`READY http://localhost:5173/p/${project.id}/workspace/${thread.id}`);
console.log(`LOGIN ${email} / ${password}`);
