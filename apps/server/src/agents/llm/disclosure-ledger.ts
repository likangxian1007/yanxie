import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { advisorDisclosures } from '../../db/schema';
import {
  compatibleProjection,
  disclosedDetails,
  projectionKey,
  type PublicProjection,
} from './public-projection';

type DisclosureReservation =
  | { kind: 'new'; key: string; projection: PublicProjection }
  | { kind: 'previous'; key: string; advice: string | null }
  | { kind: 'unavailable' };

export function reserveDisclosure(
  db: Db,
  projectId: string,
  provider: string,
  candidates: readonly PublicProjection[],
): Promise<DisclosureReservation> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify(['advisor', projectId, provider])}, 0))`,
    );
    const rows = await tx
      .select({ concept: advisorDisclosures.concept, advice: advisorDisclosures.advice })
      .from(advisorDisclosures)
      .where(
        and(eq(advisorDisclosures.projectId, projectId), eq(advisorDisclosures.provider, provider)),
      );
    const previous = new Map(rows.map((row) => [row.concept, row.advice]));
    const disclosed = disclosedDetails(previous.keys());
    for (const projection of candidates) {
      const key = projectionKey(projection);
      if (previous.has(key)) return { kind: 'previous', key, advice: previous.get(key) ?? null };
      if (!projection.conditions.length && previous.has(projection.concept))
        return { kind: 'previous', key, advice: previous.get(projection.concept) ?? null };
      if (!compatibleProjection(projection, disclosed)) continue;
      await tx.insert(advisorDisclosures).values({ projectId, provider, concept: key });
      return { kind: 'new', key, projection };
    }
    return { kind: 'unavailable' };
  });
}

export async function saveAdvice(
  db: Db,
  projectId: string,
  provider: string,
  concept: string,
  advice: string,
) {
  await db
    .update(advisorDisclosures)
    .set({ advice })
    .where(
      and(
        eq(advisorDisclosures.projectId, projectId),
        eq(advisorDisclosures.provider, provider),
        eq(advisorDisclosures.concept, concept),
      ),
    );
}
