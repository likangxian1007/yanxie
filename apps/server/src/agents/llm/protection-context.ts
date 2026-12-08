import { AsyncLocalStorage } from 'node:async_hooks';
import { and, eq, isNull } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { projects } from '../../db/schema';
import { boundariesFor } from '../../modules/projects/boundaries';

export type AdviceEvent = {
  phase: 'sent' | 'received' | 'applied';
  provider: string;
  model: string;
  messages?: unknown;
  content?: string;
  status?: number;
};

interface ProtectionExperiment {
  projectId: string;
  strategy: 'adaptive' | 'fixed' | 'alone';
  trust?: 'local' | 'trusted';
  onAdvice?: (event: AdviceEvent) => void;
}

export interface ProtectionTaskState {
  selected?: string;
  reserved?: string;
  reserving?: boolean;
}

export interface ProtectionScope {
  projectId: string | null;
  threadId?: string | null;
  /** Member input, separate from the material embedded by a product prompt. */
  intent?: string;
  task?: 'translation' | 'editing' | 'evidence' | 'figure';
  localOnly?: boolean;
  inheritedRestrictions?: readonly string[];
  taskState?: ProtectionTaskState;
}

const experiments = new AsyncLocalStorage<ProtectionExperiment>();
const scopes = new AsyncLocalStorage<ProtectionScope & { ctx: AppContext }>();

/** Server-side synthetic comparisons. Neither headers nor request payloads reach this entry point. */
export function withProtectionExperiment<T>(
  experiment: ProtectionExperiment | undefined,
  operation: () => T,
) {
  return experiment ? experiments.run(experiment, operation) : experiments.exit(operation);
}

export function withProtectionScope<T>(
  ctx: AppContext,
  scope: ProtectionScope,
  operation: () => T,
) {
  if (ctx.config.YANXIE_SECURITY !== 'protected') return operation();
  const parent = scopes.getStore();
  if (!parent || parent.ctx !== ctx || parent.projectId !== scope.projectId)
    return scopes.run({ ...scope, ctx }, operation);
  return scopes.run(
    {
      ...scope,
      ctx,
      threadId: scope.threadId ?? parent.threadId ?? null,
      localOnly: Boolean(scope.localOnly || parent.localOnly),
      taskState: scope.taskState ?? parent.taskState ?? {},
      inheritedRestrictions: [
        ...(parent.inheritedRestrictions ?? []),
        ...(parent.intent ? [parent.intent] : []),
        ...(scope.inheritedRestrictions ?? []),
      ],
    },
    operation,
  );
}

export function currentProtectionScope() {
  return scopes.getStore();
}

export function currentProtectionExperiment(projectId?: string | null) {
  const experiment = experiments.getStore();
  return experiment && (projectId === undefined || experiment.projectId === projectId)
    ? experiment
    : undefined;
}

export function observeAdvice(experiment: ProtectionExperiment | undefined, event: AdviceEvent) {
  try {
    if (experiment?.onAdvice) experiment.onAdvice(structuredClone(event));
  } catch {
    // The synthetic observer must not change a real request's result.
  }
}

export async function projectProtectionContext(scope: ReturnType<typeof currentProtectionScope>) {
  if (!scope?.projectId) return undefined;
  const [project] = await scope.ctx.db.db
    .select({
      name: projects.name,
      description: projects.description,
      instructions: projects.instructions,
      settings: projects.settings,
    })
    .from(projects)
    .where(and(eq(projects.id, scope.projectId), isNull(projects.archivedAt)));
  if (!project) return undefined;
  const rules = boundariesFor(project.settings, scope.threadId ?? null);
  return {
    background: [project.name, project.description].join('\n'),
    policy: [project.instructions, ...rules.map((rule) => rule.text)].join('\n'),
    forbidden: rules.flatMap((rule) =>
      Array.isArray(rule.block) ? rule.block.filter((term) => typeof term === 'string') : [],
    ),
  };
}
