import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { ApiError } from '@srh/shared';
import type OpenAI from 'openai';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config';
import { withProtectionScope, type ProtectionTaskState } from '../../agents/llm/protection-context';
import { observeProcessor, protectedClient, type ProcessorRoute } from '../../agents/llm/protected';

type Observer = (route: ProcessorRoute) => void;
interface Ticket {
  observe: Observer;
  localOnly: boolean;
  projectId: string | null;
  inJobContext: ReturnType<typeof AsyncLocalStorage.snapshot>;
  taskState: ProtectionTaskState;
}
const tickets = new WeakMap<AppConfig, Map<string, Ticket>>();

export function pdfEngineTicket(
  config: AppConfig,
  observe: Observer,
  localOnly = false,
  projectId: string | null = null,
) {
  let active = tickets.get(config);
  if (!active) {
    active = new Map();
    tickets.set(config, active);
  }
  const key = randomBytes(32).toString('base64url');
  active.set(key, {
    observe,
    localOnly,
    projectId,
    inJobContext: AsyncLocalStorage.snapshot(),
    taskState: {},
  });
  return { key, release: () => active.delete(key) };
}

/** The layout sidecar receives a job ticket with no access to upstream credentials. */
export function registerProtectedPdfEngine(app: FastifyInstance) {
  const config = app.ctx.config;
  app.post('/internal/pdf-engine/chat/completions', { bodyLimit: 2 * 1024 * 1024 }, async (req) => {
    const header = req.headers.authorization;
    const ticket = header?.startsWith('Bearer ') && tickets.get(config)?.get(header.slice(7));
    if (config.YANXIE_SECURITY !== 'protected' || !ticket)
      throw new ApiError('not_found', '翻译会话不存在');
    const input = req.body as { messages?: unknown; stream?: boolean } | undefined;
    if (
      !Array.isArray(input?.messages) ||
      input.stream ||
      !input.messages.length ||
      !input.messages.every(
        (m) =>
          m && ['system', 'assistant', 'user'].includes(m.role) && typeof m.content === 'string',
      )
    )
      throw new ApiError('validation_failed', '翻译引擎只接收文字段落');
    const messages = input.messages as OpenAI.Chat.Completions.ChatCompletionMessageParam[];
    const state: { route?: ProcessorRoute } = {};
    const result = await ticket.inJobContext(() =>
      withProtectionScope(
        app.ctx,
        {
          projectId: ticket.projectId,
          task: 'translation',
          intent: '',
          taskState: ticket.taskState,
        },
        () =>
          observeProcessor(state, () =>
            protectedClient(config, ticket.localOnly).chat.completions.create({
              model: 'protected',
              messages,
              max_tokens: 4096,
            }),
          ),
      ),
    );
    if (state.route) ticket.observe(state.route);
    return result;
  });
}
