import { observeProcessor, type ProcessorObservation } from '../../agents/llm/protected';
import { withProtectionScope, type ProtectionScope } from '../../agents/llm/protection-context';
import type { AppContext } from '../../context';
import {
  assertCanSpend,
  chargeUsage,
  type BillingContext,
  type ProviderRef,
  type UsageInput,
} from './service';

const TRUSTED_PROVIDER: ProviderRef = { id: 'trusted-cloud', source: 'env' };

export function completionUsage(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}) {
  const upstream = usage as typeof usage & { cost?: number; prompt_cache_hit_tokens?: number };
  return {
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    cachedInputTokens:
      upstream?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? 0,
    costUsd: upstream?.cost ?? null,
  };
}

export function modelUsage(
  ctx: AppContext,
  billing: BillingContext | undefined,
  provider: ProviderRef | null,
  protection: ProtectionScope = { projectId: billing?.projectId ?? null },
) {
  const protectedMode = ctx.config.YANXIE_SECURITY === 'protected';
  let billingError: unknown;
  const observation: ProcessorObservation = {
    async beforeTrustedCloud() {
      if (!billing) return;
      try {
        await assertCanSpend(ctx, TRUSTED_PROVIDER, billing);
      } catch (err) {
        billingError = err;
        throw err;
      }
    },
  };

  return {
    get route() {
      return observation.route;
    },
    async authorize() {
      if (billing && !protectedMode) await assertCanSpend(ctx, provider, billing);
    },
    async request<T>(run: () => PromiseLike<T>): Promise<T> {
      if (!protectedMode) return run();
      try {
        return await withProtectionScope(ctx, protection, () => observeProcessor(observation, run));
      } catch (err) {
        throw billingError ?? err;
      }
    },
    async charge(usage: Omit<UsageInput, 'provider'>): Promise<number> {
      if (!billing) return 0;
      if (!protectedMode) return chargeUsage(ctx, billing, { ...usage, provider });
      if (observation.route?.processor !== 'trusted-cloud') return 0;
      return chargeUsage(ctx, billing, {
        ...usage,
        provider: TRUSTED_PROVIDER,
        model: observation.route.model,
      });
    },
  };
}
