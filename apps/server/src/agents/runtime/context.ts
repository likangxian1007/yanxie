import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { memoryFiles, projectMembers, threads, users } from '../../db/schema';
import type { Boundary } from '@srh/shared';
import { listProjectTodoRows, todoContext } from '../../modules/project-todos/service';
import { boundariesFor, boundaryContext } from '../../modules/projects/boundaries';
import type { ProjectRow, SessionRow, ThreadRow } from '../tools/types';
import { clipToTokens, contextBudget, estimateTokens, type ContextBudget } from './budget';
import { esc, localIso } from './wake';

/**
 * system prompt 组装（prompts/README.md §2）：
 *   shared-protocol.md → <角色>.md（模板变量）→ <session-context nonce> → <memory> → 压缩摘要
 * 1、2 两块字节稳定以命中 DeepSeek 的前缀缓存：本轮工具清单和当前时间这类每轮会变的内容
 * 只放在 session-context 里。<memory>、摘要各有 token 预算（budget.ts）。
 */
export function promptsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.PROMPTS_DIR,
    resolve(here, '../../../prompts'), // src/agents/runtime → apps/server/prompts
    resolve(here, '../prompts'), // dist → apps/server/prompts（Docker 里 /app/prompts）
    resolve(process.cwd(), 'prompts'),
    resolve(process.cwd(), 'apps/server/prompts'),
  ].filter((p): p is string => Boolean(p));
  const found = candidates.find((p) => existsSync(resolve(p, 'shared-protocol.md')));
  if (!found) throw new Error(`找不到 prompts 目录，已尝试：${candidates.join(', ')}`);
  return found;
}

const cache = new Map<string, string>();
export function loadPrompt(name: string): string {
  const hit = cache.get(name);
  if (hit !== undefined && process.env.NODE_ENV === 'production') return hit;
  const raw = readFileSync(resolve(promptsDir(), name), 'utf8');
  // 去掉文件头部给维护者看的 HTML 注释
  const text = raw.replace(/^\s*<!--[\s\S]*?-->\s*/u, '');
  cache.set(name, text);
  return text;
}

export function fillTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gu, (_, key: string) => vars[key] ?? '');
}

const ROLE_FILE = {
  coordinator: 'coordinator.md',
  thread: 'thread.md',
  personal: 'personal.md',
} as const;
const MEMORY_FILE_BYTES = 4096;
const MEMORY_EXTRA_FILES = 6;

export interface PromptInput {
  session: SessionRow;
  project: ProjectRow;
  thread: ThreadRow | null;
  toolNames: string[];
  requesterUserId: string | null;
  budget?: ContextBudget;
}

export async function buildSystemPrompt(ctx: AppContext, input: PromptInput): Promise<string> {
  const { session, project, thread } = input;
  const members = await ctx.db.db
    .select({ id: users.id, name: users.name, role: projectMembers.role })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, project.id))
    .orderBy(asc(projectMembers.joinedAt));
  const nameOf = (id: string | null) => members.find((m) => m.id === id)?.name ?? '';
  const workingFor = nameOf(session.workingForUserId);
  const owner = thread?.kind === 'personal' ? nameOf(thread.ownerUserId) : '';

  const vars = {
    project_name: esc(project.name),
    tool_list: input.toolNames.join(', '),
    thread_title: esc(thread?.title ?? ''),
    working_for: esc(workingFor || '团队'),
    owner_name: esc(owner),
    now: '（见 session-context）',
  };
  const shared = fillTemplate(loadPrompt('shared-protocol.md'), vars);
  const role = fillTemplate(loadPrompt(ROLE_FILE[session.role]), vars);

  const nonce = randomBytes(8).toString('hex');
  const lines = [
    `<session-context nonce="${nonce}">`,
    `项目：${esc(project.name)}（id ${project.id}）`,
    `项目说明：${esc(project.description || '（无）')}`,
    `项目指令：${esc(project.instructions || '（无）')}`,
    '成员：',
    ...members.map((m) => `- ${esc(m.name)}（${m.role}，id ${m.id}）`),
    `本次请求人：${esc(nameOf(input.requesterUserId) || '（无）')}`,
  ];
  if (thread?.kind === 'project') {
    lines.push(
      `当前线程：${esc(thread.title)}（id ${thread.id}，为 ${esc(workingFor || '团队')}）`,
      `线程标签：${thread.label ? esc(thread.label) : '（还没有，用 set_thread_label 打一个）'}`,
    );
    if (thread.coordinatorMutedAt && session.role === 'thread') {
      lines.push(
        '成员禁言了协调者，不用等它：协调者不会给这个线程发消息、催促或改派，成员直接在这里和你协作；它仍能看到这里的对话。',
      );
    }
  }
  if (thread?.kind === 'personal') {
    lines.push(`当前个人会话：${esc(thread.title)}（id ${thread.id}）`, `主人：${esc(owner)}`);
  }
  // 计划卡上的进度清单：成员可以直接在计划卡上改，以这里的最新版本为准
  if (thread?.statusText.trim()) {
    lines.push(
      '当前计划（进度清单最新版本；成员可能在计划卡上直接改过，按它继续推进，update_status 时在它的基础上改）：',
      esc(thread.statusText.trim()),
    );
  }
  const todos = await sessionTodos(ctx, session, project, thread);
  if (todos) lines.push(todos);
  lines.push(
    `你的会话 id：${session.id}（你写的消息、认领以这个 id 作为作者）`,
    `链接写法：线程 [标题](#thr_…)，消息 [短标题](#msg_…)，文档 [标题](#doc_…)，实验 [标题](#exp_…)`,
    `本轮可用的工具：${input.toolNames.join(', ')}`,
    `当前时间：${localIso()}`,
    `</session-context nonce="${nonce}">`,
  );

  const memory = await renderMemory(ctx, project.id, {
    budgetTokens: (input.budget ?? contextBudget(ctx.config)).memory,
  });
  const parts = [shared, role, lines.join('\n'), memory];
  // 常驻规则：每轮从课题设置重新读，不在对话里，压缩后照样在（成员写的文字要转义）
  const rules = sessionBoundaries(session, project, thread).map((r) => ({
    ...r,
    text: esc(r.text),
    block: r.block.map(esc),
  }));
  const ruleBlock = boundaryContext(rules);
  if (ruleBlock) parts.push(ruleBlock);
  if (session.contextSummary) {
    parts.push(
      `<context-summary>\n以下是你此前对话的压缩摘要（有损，承重事实请重新读取验证）：\n${clipToTokens(esc(session.contextSummary), (input.budget ?? contextBudget(ctx.config)).summary)}\n</context-summary>`,
    );
  }
  return parts.join('\n\n');
}

/**
 * 这个会话要遵守的常驻规则：协调者遵守课题的，项目线程遵守课题的加本线程的；
 * 个人会话是成员自己的工作区，不受课题规则约束。
 */
export function sessionBoundaries(
  session: Pick<SessionRow, 'role'>,
  project: Pick<ProjectRow, 'settings'>,
  thread: Pick<ThreadRow, 'id' | 'kind'> | null,
): Boundary[] {
  if (session.role === 'personal') return [];
  const threadId = session.role === 'thread' && thread?.kind === 'project' ? thread.id : null;
  return boundariesFor(project.settings, threadId);
}

/**
 * 会话上下文里的待办：线程 agent 带本线程的，协调者带整个项目的（ARCHITECTURE §5，压缩后仍在，
 * 因为每轮都从账本重新读取，而不是留在对话里）。个人会话没有待办。
 */
export async function sessionTodos(
  ctx: AppContext,
  session: SessionRow,
  project: ProjectRow,
  thread: ThreadRow | null,
): Promise<string> {
  if (session.role === 'personal') return '';
  if (session.role === 'thread' && thread?.kind !== 'project') return '';
  const rows = await listProjectTodoRows(ctx, project.id, {
    threadId: session.role === 'coordinator' ? undefined : thread!.id,
  });
  if (!rows.length) return '';
  const ids = [...new Set(rows.map((r) => r.threadId).filter((x): x is string => Boolean(x)))];
  const titles = new Map(
    ids.length && session.role === 'coordinator'
      ? (
          await ctx.db.db
            .select({ id: threads.id, title: threads.title })
            .from(threads)
            .where(and(eq(threads.projectId, project.id), inArray(threads.id, ids)))
        ).map((t) => [t.id, t.title] as const)
      : [],
  );
  return todoContext(rows, {
    role: session.role === 'coordinator' ? 'coordinator' : 'thread',
    threadTitle: (id) => titles.get(id),
    esc,
  });
}

export interface RenderMemoryOptions {
  /** <memory> 整块的 token 上限（默认 contextBudget().memory） */
  budgetTokens?: number;
}

const MEMORY_TAIL_TOKENS = 40;

export async function renderMemory(
  ctx: AppContext,
  projectId: string,
  opts: RenderMemoryOptions = {},
): Promise<string> {
  const budget = Math.max(200, opts.budgetTokens ?? contextBudget(ctx.config).memory);
  const rows = await ctx.db.db
    .select()
    .from(memoryFiles)
    .where(eq(memoryFiles.projectId, projectId));
  const index = rows.find((r) => r.path === 'MEMORY.md');
  const rank = (t: string | null) =>
    t === 'user' || t === 'feedback' ? 0 : t === 'project' ? 1 : 2;
  const others = rows
    .filter((r) => r.path !== 'MEMORY.md')
    .sort((a, b) => rank(a.type) - rank(b.type) || b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, MEMORY_EXTRA_FILES);
  const indexHead = ['<memory>', `## MEMORY.md（version ${index?.version ?? 0}）`];
  const indexNote = '\n…（MEMORY.md 超出记忆预算，已截断；memory_read 读全文）';
  const indexRoom = Math.max(
    0,
    Math.min(
      Math.floor(budget / 2),
      budget -
        estimateTokens(indexHead.join('\n')) -
        estimateTokens(indexNote) -
        MEMORY_TAIL_TOKENS,
    ),
  );
  const indexBody = clipToTokens(esc(index?.content ?? '（空）'), indexRoom, indexNote);
  const out = [...indexHead, indexBody];
  let used = estimateTokens(out.join('\n'));
  let shown = 0;
  for (const f of others) {
    const body = Buffer.from(f.content, 'utf8').subarray(0, MEMORY_FILE_BYTES).toString('utf8');
    const block = [
      `\n## ${esc(f.path)}（version ${f.version}${f.type ? `，type ${f.type}` : ''}）— ${esc(f.description)}`,
      esc(body) +
        (Buffer.byteLength(f.content) > MEMORY_FILE_BYTES ? '\n…（截断，memory_read 读全文）' : ''),
    ];
    const cost = estimateTokens(block.join('\n'));
    if (used + cost + MEMORY_TAIL_TOKENS > budget) break;
    out.push(...block);
    used += cost;
    shown += 1;
  }
  const rest = rows.filter((r) => r.path !== 'MEMORY.md').length - shown;
  if (rest > 0) out.push(`\n（另有 ${rest} 个记忆文件未展开，用 memory_list / memory_read 查看）`);
  out.push('</memory>');
  return out.join('\n');
}
