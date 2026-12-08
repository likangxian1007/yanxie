import { and, desc, eq } from 'drizzle-orm';
import {
  ApiError,
  newId,
  SUBAGENT_LOG_LIMIT,
  SUBAGENT_MAX_ROUNDS,
  SUBAGENT_MAX_RUNNING_PER_SESSION,
  type Subagent,
  type SubagentLogEntry,
  type SubagentStatus,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { agentSessions, agentSubagents, projects, threads } from '../../db/schema';
import { AGENT_NAME } from '../../modules/projects/service';
import { friendlyUpstreamError, type ChatMessage, type ChatModel } from '../llm/complete';
import { prepareHarness } from '../harness';
import { toolsFor } from '../tools';
import { toolAllowedInDeployment } from '../tools/deployment-policy';
import { brokenBy, deniedText } from '../../modules/projects/boundaries';
import {
  ToolError,
  toolSpec,
  type SessionRow,
  type ToolContext,
  type ToolDef,
} from '../tools/types';
import { contextBudget, shrinkToolResults, estimateTokens } from './budget';
import { sessionBoundaries } from './context';
import { enqueueWake, esc } from './wake';

/**
 * 子 agent 运行器（对标 DSH 的 subagent）。
 *
 * 主 agent 用 spawn_subagent 把一件独立、聚焦的小任务交出去；这里在后台用自己的上下文跑一个
 * 精简的工具循环（只有查找、阅读、检索类工具，外加新建文件），跑完把结论写回 agent_subagents
 * 并给主 agent 发一条唤醒（reason=subagent）。主 agent 正在跑时，结论在下一次调用模型前插进
 * 当前这一轮；空闲时会被叫醒处理。
 *
 * 子 agent 不能对外发言、不能认领、不能改待办 / 记忆 / 目标，也不能再派子 agent（只有一层）。
 * 它以主 agent 的身份调用工具（同一会话、同一轮的计费），所以权限不会比主 agent 大。
 */

/** 子 agent 可以用的内置工具（再与主 agent 角色可用的工具取交集） */
export const SUBAGENT_TOOL_NAMES = new Set([
  // 联网与文献
  'web_search',
  'paper_search',
  'fetch_url',
  'library_search',
  'library_read',
  'library_cite',
  // 项目里的资料
  'list_files',
  'read_file',
  'view_image',
  'list_documents',
  'read_document',
  'list_notebooks',
  'read_notebook',
  'research_list',
  'research_read',
  'search_project',
  'list_threads',
  'fetch_thread',
  'fetch_messages',
  'fetch_timeline',
  'memory_list',
  'memory_read',
  'github_read_file',
  // 产出：只能新建文件（覆盖已有文件要认领，子 agent 不能认领）
  'write_file',
]);
/** harness 工具里排除的（目标归主 agent 管） */
const HARNESS_EXCLUDED = new Set(['update_goal']);

/** 全平台同时在跑的子 agent 上限 */
const GLOBAL_MAX_RUNNING = 12;
/** 结论交回主 agent 时的长度上限（完整结论在界面和 list_subagents 里） */
export const RESULT_WAKE_CHARS = 8_000;
const RESULT_MAX_CHARS = 40_000;
const TOOL_RESULT_CHARS = 12_000;
/** 两次落库 / 推送之间最少间隔（毫秒）；状态变化不受限 */
const PERSIST_EVERY_MS = 800;

type SubagentRow = typeof agentSubagents.$inferSelect;

export function toSubagent(row: SubagentRow): Subagent {
  return {
    id: row.id,
    projectId: row.projectId,
    sessionId: row.sessionId,
    threadId: row.threadId,
    turnId: row.turnId,
    name: row.name,
    description: row.description,
    prompt: row.prompt,
    status: row.status,
    result: row.result,
    error: row.error,
    toolCalls: row.toolCalls,
    rounds: row.rounds,
    current: row.current,
    log: row.log,
    tokenUsage: row.tokenUsage,
    model: row.model,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

async function publish(ctx: AppContext, row: SubagentRow) {
  await ctx.bus.publish({
    projectId: row.projectId,
    threadId: row.threadId,
    type: 'agent.subagent',
    payload: toSubagent(row),
    actor: { kind: 'agent', id: row.sessionId, name: AGENT_NAME },
  });
}

export async function listSubagents(
  ctx: AppContext,
  sessionId: string,
  limit = 50,
): Promise<SubagentRow[]> {
  return ctx.db.db
    .select()
    .from(agentSubagents)
    .where(eq(agentSubagents.sessionId, sessionId))
    .orderBy(desc(agentSubagents.id))
    .limit(limit);
}

export async function getSubagent(ctx: AppContext, sessionId: string, id: string) {
  const [row] = await ctx.db.db
    .select()
    .from(agentSubagents)
    .where(and(eq(agentSubagents.sessionId, sessionId), eq(agentSubagents.id, id)));
  return row ?? null;
}

// ---------------------------------------------------------------- 摘要

export function clipLine(text: string, max = 90): string {
  const one = text.replace(/\s+/gu, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** 工具参数的一行摘要：优先 query / path / url / title 这类字段 */
export function summarizeArgs(raw: string): string {
  let args: unknown;
  try {
    args = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return clipLine(raw, 80);
  }
  if (!args || typeof args !== 'object') return '';
  const obj = args as Record<string, unknown>;
  const preferred = ['query', 'q', 'path', 'url', 'paper_id', 'doc_id', 'title', 'id', 'name'];
  for (const k of preferred) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return clipLine(v, 80);
  }
  for (const v of Object.values(obj)) {
    if (typeof v === 'string' && v.trim()) return clipLine(v, 80);
  }
  return '';
}

// ---------------------------------------------------------------- 提示词

export function subagentSystem(opts: {
  projectName: string;
  parentLabel: string;
  name: string;
  toolNames: string[];
}): string {
  return [
    `你是研协的子 agent「${opts.name}」，由「${opts.parentLabel}」里的主 agent 派出，在课题「${opts.projectName}」里完成一件独立、聚焦的小任务。`,
    '',
    '工作方式：',
    '- 只做交给你的这一件事；完成后用文字直接给出结论，结论会原样交回主 agent（成员看不到你的中间过程）。',
    '- 你没有对外发言的工具：不要尝试回复成员、发消息或更新进度清单。',
    '- 能用工具查证的就去查证；引用文献给出标题、年份和链接或 DOI；数字给出处。查不到的如实说明，不要编造。',
    '- 需要留存较长的产出（表格、长清单、草稿）可以用 write_file 新建文件，并在结论里写明路径；不要覆盖已有文件。',
    `- 你最多有 ${SUBAGENT_MAX_ROUNDS} 步。步数快用完时停止检索，直接给出已有的结论和没做完的部分。`,
    '',
    '结论的格式：先一两句话的总结，再分点列出发现（每条带来源），最后写「未完成 / 存疑」（没有就写无）。',
    '',
    `可用工具：${opts.toolNames.join('、') || '（无）'}`,
  ].join('\n');
}

// ---------------------------------------------------------------- 运行器

export interface SpawnInput {
  name?: string | undefined;
  description: string;
  prompt: string;
}

interface RunningSubagent {
  ac: AbortController;
  sessionId: string;
}

export interface SubagentRunner {
  spawn: (tc: ToolContext, input: SpawnInput) => Promise<Subagent>;
  stop: (id: string, why?: string) => Promise<boolean>;
  /** 主 agent 被成员停下：它派出的子 agent 一起停 */
  stopForSession: (sessionId: string) => Promise<number>;
  running: () => number;
  /** 停机：中止全部（状态留给重启后的 recoverOrphans 处理） */
  shutdown: () => void;
}

export const SHUTDOWN_REASON = 'shutdown';
/** 成员停下了主 agent：子 agent 跟着停，不再单独唤醒主 agent（只作说明留给下一轮） */
export const PARENT_STOPPED = '主 agent 被成员停下，子 agent 一起停下';

export function createSubagentRunner(ctx: AppContext, model: ChatModel): SubagentRunner {
  const running = new Map<string, RunningSubagent>();

  async function update(id: string, set: Partial<SubagentRow>): Promise<SubagentRow | null> {
    const [row] = await ctx.db.db
      .update(agentSubagents)
      .set({ ...set, updatedAt: new Date() })
      .where(eq(agentSubagents.id, id))
      .returning();
    if (row) await publish(ctx, row);
    return row ?? null;
  }

  async function spawn(tc: ToolContext, input: SpawnInput): Promise<Subagent> {
    const mine = [...running.values()].filter((r) => r.sessionId === tc.session.id).length;
    if (mine >= SUBAGENT_MAX_RUNNING_PER_SESSION)
      throw new ToolError(
        `这个会话已经有 ${mine} 个子 agent 在跑（上限 ${SUBAGENT_MAX_RUNNING_PER_SESSION}）。等它们完成（完成时会唤醒你）再派新的，或用 stop_subagent 停掉不需要的。`,
      );
    if (running.size >= GLOBAL_MAX_RUNNING)
      throw new ToolError('平台上同时在跑的子 agent 太多，暂时派不出去；这一步先自己做。');
    const existing = await listSubagents(ctx, tc.session.id, 200);
    const name = uniqueName(input.name, input.description, existing);
    const [row] = await ctx.db.db
      .insert(agentSubagents)
      .values({
        id: newId('subagent'),
        projectId: tc.session.projectId,
        sessionId: tc.session.id,
        threadId: tc.session.threadId,
        turnId: tc.turnId,
        name,
        description: clipLine(input.description, 120),
        prompt: input.prompt,
        status: 'running',
        current: '准备开始',
      })
      .returning();
    await publish(ctx, row!);
    const ac = new AbortController();
    running.set(row!.id, { ac, sessionId: tc.session.id });
    void run(tc, row!, ac.signal)
      .catch((err: unknown) => console.error(`[subagent] ${row!.id} 运行出错`, err))
      .finally(() => running.delete(row!.id));
    return toSubagent(row!);
  }

  async function run(parent: ToolContext, row: SubagentRow, signal: AbortSignal) {
    const session = parent.session;
    // 主 agent 的会话可能在这期间被改过（模型、profile）：按最新的路由
    const [fresh] = await ctx.db.db
      .select()
      .from(agentSessions)
      .where(eq(agentSessions.id, session.id));
    const sess: SessionRow = fresh ?? session;
    const harness = await prepareHarness(ctx, sess, parent.thread);
    const builtin = toolsFor(ctx, sess.role).filter((t) => SUBAGENT_TOOL_NAMES.has(t.name));
    const builtinNames = new Set(builtin.map((t) => t.name));
    const tools: ToolDef[] = [
      ...builtin,
      ...harness.tools.filter((t) => !builtinNames.has(t.name) && !HARNESS_EXCLUDED.has(t.name)),
    ];
    const byName = new Map(tools.map((t) => [t.name, t]));
    const specs = tools.map(toolSpec);
    const specTokens = estimateTokens(JSON.stringify(specs));
    const budget = contextBudget(ctx.config);

    const log: SubagentLogEntry[] = [...row.log];
    const usage = { ...row.tokenUsage };
    let toolCalls = 0;
    let rounds = 0;
    let current: string | null = '正在阅读任务';
    let lastPersist = 0;
    let modelName: string | null = null;
    const push = (e: Omit<SubagentLogEntry, 'at'>) => {
      log.push({ at: new Date().toISOString(), ...e });
      if (log.length > SUBAGENT_LOG_LIMIT) log.splice(0, log.length - SUBAGENT_LOG_LIMIT);
    };
    const persist = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastPersist < PERSIST_EVERY_MS) return;
      lastPersist = now;
      await update(row.id, {
        log: [...log],
        current,
        toolCalls,
        rounds,
        tokenUsage: { ...usage },
        model: modelName,
      }).catch(() => undefined);
    };

    const tc: ToolContext = {
      ...parent,
      session: sess,
      // 子 agent 没有对外可见的工具，这个集合只是占位
      visible: new Set(),
      setActivity: async (text) => {
        if (text) current = clipLine(text, 90);
      },
    };
    const parentLabel = parent.thread
      ? parent.thread.kind === 'personal'
        ? `个人会话「${parent.thread.title}」`
        : `线程「${parent.thread.title}」`
      : '协作台（协调者）';
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: subagentSystem({
          projectName: parent.project.name,
          parentLabel,
          name: row.name,
          toolNames: tools.map((t) => t.name),
        }),
      },
      {
        role: 'user',
        content: `<task name="${esc(row.name)}" description="${esc(row.description)}">\n${esc(row.prompt)}\n</task>`,
      },
    ];
    const billing = {
      payerUserId: parent.requesterUserId,
      projectId: sess.projectId,
      note: 'agent-subagent',
      turnRef: row.turnId,
      sessionId: sess.id,
      ...(parent.thread?.kind === 'personal' ? { scope: 'personal' as const } : {}),
    };

    let result: string | null = null;
    try {
      for (let round = 1; round <= SUBAGENT_MAX_ROUNDS; round++) {
        if (signal.aborted) throw new DOMException('stopped', 'AbortError');
        rounds = round;
        const last = round === SUBAGENT_MAX_ROUNDS;
        if (last) {
          messages.push({
            role: 'user',
            content:
              '<system-note>步数已用完。不要再调用工具，现在就用文字给出结论：已经查到的、没做完的、存疑的。</system-note>',
          });
        } else if (round === SUBAGENT_MAX_ROUNDS - 3) {
          messages.push({
            role: 'user',
            content: '<system-note>只剩 3 步了。停止新的检索，准备给出结论。</system-note>',
          });
        }
        shrinkToolResults(messages, budget.prompt - specTokens, 4, 1);
        current = round === 1 ? '正在思考' : current;
        const res = await model.chat({
          messages,
          ...(last ? {} : { tools: specs }),
          route: harness.route,
          ...(ctx.config.YANXIE_SECURITY === 'protected' ? { protectionIntent: '' } : {}),
          billing,
          signal,
        });
        modelName = res.model;
        usage.input += res.usage.input;
        usage.output += res.usage.output;
        usage.cached += res.usage.cached;
        messages.push({
          role: 'assistant',
          content: res.content || null,
          ...(res.toolCalls.length ? { tool_calls: res.toolCalls } : {}),
        });
        if (res.toolCalls.length === 0 || last) {
          result = res.content.trim() || '（子 agent 没有给出文字结论）';
          break;
        }
        if (res.content.trim())
          push({ kind: 'text', name: null, summary: clipLine(res.content, 120), ok: null });
        for (const call of res.toolCalls) {
          if (signal.aborted) throw new DOMException('stopped', 'AbortError');
          const brief = summarizeArgs(call.arguments);
          current = brief ? `${call.name} ${brief}` : call.name;
          toolCalls += 1;
          push({ kind: 'tool', name: call.name, summary: brief, ok: null });
          await persist();
          const { text, ok } = await runSubTool(tc, byName, call.name, call.arguments);
          const entry = log[log.length - 1];
          if (entry && entry.kind === 'tool' && entry.name === call.name) entry.ok = ok;
          messages.push({ role: 'tool', tool_call_id: call.id, content: text });
        }
        current = '正在整理';
        await persist(true);
      }
      current = null;
      await finish(row, 'done', {
        result: (result ?? '').slice(0, RESULT_MAX_CHARS),
        log,
        toolCalls,
        rounds,
        usage,
        model: modelName,
      });
    } catch (err) {
      const aborted = signal.aborted || (err as Error).name === 'AbortError';
      if (aborted && signal.reason === SHUTDOWN_REASON) return; // 重启后 recoverOrphans 收尾
      const why = aborted
        ? typeof signal.reason === 'string' && signal.reason
          ? signal.reason
          : '被停下了'
        : (friendlyUpstreamError(err) ?? (err as Error).message ?? String(err));
      push({ kind: 'note', name: null, summary: clipLine(why, 120), ok: false });
      await finish(row, aborted ? 'stopped' : 'failed', {
        wakes: why !== PARENT_STOPPED,
        error: why,
        log,
        toolCalls,
        rounds,
        usage,
        model: modelName,
      });
    }
  }

  async function finish(
    row: SubagentRow,
    status: Exclude<SubagentStatus, 'running'>,
    p: {
      wakes?: boolean;
      result?: string;
      error?: string;
      log: SubagentLogEntry[];
      toolCalls: number;
      rounds: number;
      usage: { input: number; output: number; cached: number };
      model: string | null;
    },
  ) {
    const updated = await update(row.id, {
      status,
      result: p.result ?? null,
      error: p.error ?? null,
      current: null,
      log: [...p.log],
      toolCalls: p.toolCalls,
      rounds: p.rounds,
      tokenUsage: { ...p.usage },
      model: p.model,
      finishedAt: new Date(),
    });
    await wakeParent(ctx, updated ?? row, p.wakes ?? true);
  }

  async function stop(id: string, why = '被停下了'): Promise<boolean> {
    const r = running.get(id);
    if (!r) return false;
    r.ac.abort(why);
    return true;
  }

  async function stopForSession(sessionId: string): Promise<number> {
    let n = 0;
    for (const r of running.values()) {
      if (r.sessionId !== sessionId) continue;
      r.ac.abort(PARENT_STOPPED);
      n += 1;
    }
    return n;
  }

  return {
    spawn,
    stop,
    stopForSession,
    running: () => running.size,
    shutdown: () => {
      for (const r of running.values()) r.ac.abort(SHUTDOWN_REASON);
    },
  };
}

async function runSubTool(
  tc: ToolContext,
  byName: Map<string, ToolDef>,
  name: string,
  rawArgs: string,
): Promise<{ text: string; ok: boolean }> {
  const def = byName.get(name);
  let output: unknown;
  let ok = true;
  if (!toolAllowedInDeployment(tc.ctx.config, name)) {
    ok = false;
    output = { error: '保护档禁止 agent 调用这个工具' };
  } else if (!def) {
    ok = false;
    output = { error: `子 agent 没有这个工具：${name}` };
  } else {
    try {
      const raw = rawArgs.trim() ? JSON.parse(rawArgs) : {};
      const parsed = def.schema.safeParse(raw);
      if (!parsed.success) {
        ok = false;
        output = {
          error: '参数不合法',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        };
      } else {
        // 成员的常驻规则对子 agent 同样生效
        const hit = brokenBy(sessionBoundaries(tc.session, tc.project, tc.thread), name, raw);
        if (hit) {
          ok = false;
          output = { error: deniedText(hit), blocked_by: hit.rule.id };
        } else output = await def.run(tc, parsed.data);
      }
    } catch (err) {
      ok = false;
      if (err instanceof ToolError) output = { error: err.message, ...err.details };
      else if (err instanceof ApiError)
        output = { error: err.message, code: err.code, ...(err.details ?? {}) };
      else if (err instanceof SyntaxError) output = { error: `参数不是合法 JSON：${err.message}` };
      else output = { error: `工具执行出错：${(err as Error).message}` };
    }
  }
  const full = typeof output === 'string' ? output : JSON.stringify(output ?? { ok: true });
  return {
    ok,
    text:
      full.length > TOOL_RESULT_CHARS
        ? `${full.slice(0, TOOL_RESULT_CHARS)}…（结果过长已截断，共 ${full.length} 字符）`
        : full,
  };
}

/** 名字：主 agent 给的（规整成短名）或从描述生成；同会话里重名时加序号 */
export function uniqueName(
  wanted: string | undefined,
  description: string,
  existing: { name: string }[],
): string {
  const base =
    clipLine((wanted ?? '').trim(), 32)
      .replace(/[\s/\\]+/gu, '-')
      .replace(/^-+|-+$/gu, '') ||
    clipLine(description, 16).replace(/[\s/\\]+/gu, '-') ||
    'subagent';
  const taken = new Set(existing.map((e) => e.name));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** 子 agent 结束：把结论交回主 agent（主 agent 正在跑时会插进当前这一轮） */
export async function wakeParent(ctx: AppContext, row: SubagentRow, wakes = true): Promise<void> {
  const [parent] = await ctx.db.db
    .select({ id: agentSessions.id, projectId: agentSessions.projectId })
    .from(agentSessions)
    .where(eq(agentSessions.id, row.sessionId));
  if (!parent) return;
  if (row.threadId) {
    const [t] = await ctx.db.db
      .select({ resolved: threads.resolved })
      .from(threads)
      .where(eq(threads.id, row.threadId));
    if (!t) return;
  }
  const result = row.result ?? '';
  await enqueueWake(
    ctx,
    parent,
    'subagent',
    {
      type: 'subagent',
      subagentId: row.id,
      name: row.name,
      description: row.description,
      status: row.status,
      result:
        result.length > RESULT_WAKE_CHARS
          ? `${result.slice(0, RESULT_WAKE_CHARS)}…（结论较长，已截断；完整内容用 list_subagents 查看）`
          : result,
      error: row.error,
      toolCalls: row.toolCalls,
    },
    wakes,
  );
}

/**
 * 启动时：上一个进程里还标着 running 的子 agent（被重启打断）标成失败，并告诉主 agent，
 * 让它决定要不要重新派。
 */
export async function recoverOrphanSubagents(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.db
    .update(agentSubagents)
    .set({
      status: 'failed',
      error: '服务重启打断了这个子 agent',
      current: null,
      finishedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(agentSubagents.status, 'running'))
    .returning();
  for (const row of rows) {
    await publish(ctx, row).catch(() => undefined);
    await wakeParent(ctx, row).catch(() => undefined);
  }
  return rows.length;
}

/** 给 list_subagents / 界面用：项目名字查不到时不报错 */
export async function projectName(ctx: AppContext, projectId: string): Promise<string> {
  const [p] = await ctx.db.db
    .select({ name: projects.name })
    .from(projects)
    .where(eq(projects.id, projectId));
  return p?.name ?? '';
}
