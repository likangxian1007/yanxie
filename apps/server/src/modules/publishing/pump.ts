import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, gt, isNull, lte, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import {
  publishingVenue,
  publishingVenueBatch,
  type PublishingReview,
  type PublishingSubmission,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { manuscripts, pressInvites, pressJobs } from '../../db/schema';
import { mailProvider, sendMail } from '../../mail';
import { DAY, enqueue, letter, mutate, publicationOffice, schedule } from './service';
import { reviewRound, triage, commitDecision } from './editorial';

const escape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
type Job = typeof pressJobs.$inferSelect;

function updateRollingReviews(s: PublishingSubmission, readings: PublishingReview[], now: Date) {
  for (const reading of readings) {
    const index = s.reviews.findIndex(
      (r) => r.version === reading.version && r.seat === reading.seat,
    );
    if (index < 0) {
      s.reviews.push(reading);
      continue;
    }
    const previous = s.reviews[index]!;
    if (JSON.stringify(previous) === JSON.stringify(reading)) continue;
    s.editorial!.reviewUpdates.push({
      version: reading.version,
      seat: reading.seat,
      previous,
      reason: reading.reason,
      createdAt: now.toISOString(),
    });
    s.reviews[index] = reading;
  }
}

async function processJob(ctx: AppContext, job: Job, log: FastifyBaseLogger, now: Date) {
  const db = ctx.db.db;
  const [row] = await db.select().from(manuscripts).where(eq(manuscripts.id, job.manuscriptId));
  if (!row) return;
  const s = row.state,
    venue = publishingVenue(s.venue)!;
  if (job.kind === 'mail') {
    if (job.payload.path && !s.pendingAuthors?.some((a) => a.email === job.payload.to && !a.userId))
      return;
    if (job.payload.path) {
      const hash = createHash('sha256').update(job.payload.path.split('/').at(-1)!).digest('hex');
      const [valid] = await db
        .select({ digest: pressInvites.digest })
        .from(pressInvites)
        .where(
          and(
            eq(pressInvites.digest, hash),
            eq(pressInvites.manuscriptId, s.id),
            gt(pressInvites.expiresAt, now),
          ),
        );
      if (!valid) return;
    }
    const url =
      ctx.config.PUBLIC_URL.replace(/\/+$/u, '') +
      (job.payload.path ??
        (s.editorial
          ? '/submit/' + s.venue + '/manuscripts/' + s.id
          : '/publishing/submissions/' + s.id));
    if (mailProvider(ctx.config) === 'log') throw Error('未配置发信服务');
    const header = [venue.name, s.manuscriptNumber].filter(Boolean).join(' · ');
    const signature = job.payload.signature ?? publicationOffice(s);
    const text = [header, job.payload.body, signature, url].join('\n\n');
    const res = await sendMail(
      ctx.config,
      {
        to: job.payload.to!,
        subject: '[' + header + '] ' + job.payload.subject,
        text,
        html:
          '<article><h2>' +
          escape(venue.name) +
          '</h2><p>' +
          escape(s.manuscriptNumber ?? '') +
          '</p><p>' +
          escape(job.payload.body ?? '').replaceAll('\n', '<br>') +
          '</p><p>' +
          escape(signature) +
          '</p><a href="' +
          escape(url) +
          '">' +
          escape(url) +
          '</a></article>',
      },
      log,
    );
    if (!res.ok) throw Error('邮件提供方暂未接受');
    return;
  }
  if (
    s.stage !== job.payload.stage ||
    s.dueAt !== job.dueAt.toISOString() ||
    String(s.versions.at(-1)?.number) !== job.payload.version
  )
    return;
  const v = s.versions.at(-1)!;
  const batch = publishingVenueBatch(s.venue, s.editorial?.batchId);
  const token = s.venue === 'token-gesture';
  const street = s.venue === 'street-history';
  const screening = job.kind === 'screen' ? await triage(ctx, s, v) : null;
  const evaluated =
    job.kind === 'screen'
      ? null
      : job.payload.commit
        ? { readings: [], outcome: await commitDecision(ctx, s, job.id) }
        : await reviewRound(
            ctx,
            s,
            job.payload.arbitration ?? job.id,
            job.kind === 'decide' || street,
            job.kind === 'decide' && !job.payload.arbitration,
          );
  await mutate(db, s.id, null, null, async (current, tx) => {
    const [active] = await tx
      .select({ lease: pressJobs.lease })
      .from(pressJobs)
      .where(eq(pressJobs.id, job.id))
      .for('update');
    if (
      active?.lease !== job.lease ||
      current.stage !== s.stage ||
      current.dueAt !== s.dueAt ||
      current.versions.at(-1)?.number !== v.number
    )
      return;
    const en = v.draft.language === 'en';
    current.dueAt = null;
    if (screening) {
      if (screening.verdict === 'transfer') {
        current.stage = 'transfer_offered';
        const target = publishingVenue(screening.suggestedVenue!)!;
        await letter(
          tx,
          current,
          en ? 'Recommendation to transfer' : '编辑部转刊建议',
          screening.reason + '\n\n' + (en ? 'Suggested publication: ' : '建议改投：') + target.name,
          now,
          target.id,
        );
        return;
      }
      if (screening.verdict === 'send') {
        current.stage = 'reviewing';
        await schedule(tx, current, 'review', new Date(now.getTime() + DAY));
      } else current.stage = screening.verdict === 'revision' ? 'revision' : 'rejected';
      await letter(tx, current, en ? 'Editorial screening' : '编辑初筛结果', screening.reason, now);
      return;
    }
    if (!evaluated) return;
    if (
      job.kind === 'decide' &&
      !job.payload.commit &&
      !job.payload.arbitration &&
      evaluated.outcome.dispute.trim()
    ) {
      const due = new Date(now.getTime() + 6 * 3600000);
      current.dueAt = due.toISOString();
      await enqueue(
        tx,
        current,
        'decide',
        due,
        { stage: current.stage, version: String(v.number), arbitration: job.id },
        'specialist:' + job.id,
      );
      await letter(
        tx,
        current,
        en ? 'Specialist review requested' : '专项仲裁通知',
        evaluated.outcome.dispute +
          '\n' +
          (en ? 'Expected decision: ' : '预计决定时间：') +
          due.toISOString(),
        now,
      );
      return;
    }
    if (token && job.kind === 'decide' && !job.payload.commit) {
      updateRollingReviews(current, evaluated.readings, now);
      current.stage = 'rolling_ready';
      current.editorial!.reviewedVersion = v.number;
      current.dueAt = batch!.commitDueAt!;
      current.editorial!.metaReviews.push({
        version: v.number,
        text: evaluated.outcome.letter,
        createdAt: now.toISOString(),
      });
      await letter(tx, current, 'Meta-review and commitment', evaluated.outcome.letter, now);
      return;
    }
    if (!street) current.reviews.push(...evaluated.readings);
    let subject: string;
    let message = evaluated.outcome.letter;
    if (job.kind === 'review' && venue.kind !== 'forum') {
      current.stage = 'response';
      subject = en ? 'Reviews and invitation to respond' : '评审意见与答复邀请';
      if (token) {
        const endOfResponse = new Date(batch!.responseDueAt!).getTime();
        await schedule(
          tx,
          current,
          'decide',
          new Date(Math.max(now.getTime(), endOfResponse) + DAY),
        );
        subject = 'Reviews and official comments';
        message =
          'The reviews of version ' +
          v.number +
          ' are available. Official comments close at ' +
          batch!.responseDueAt +
          '.';
      }
    } else if (current.mode === 'rolling' && s.stage === 'reassessing' && !job.payload.commit) {
      current.stage = 'rolling_ready';
      subject = en ? 'Rolling review complete' : '滚动评审完成';
    } else {
      const outcome = evaluated.outcome;
      const stages: Record<typeof outcome.verdict, PublishingSubmission['stage']> = {
        accept: 'accepted',
        minor: 'revision',
        major: 'revision',
        reject: 'rejected',
      };
      current.stage = stages[outcome.verdict];
      subject = en
        ? {
            accept: 'Accepted',
            minor: 'Minor revision',
            major: 'Major revision',
            reject: 'Decision: decline',
          }[outcome.verdict]
        : { accept: '录用通知', minor: '小修通知', major: '大修通知', reject: '稿件决定：拒稿' }[
            outcome.verdict
          ];
      if (current.editorial && outcome.verdict === 'accept') {
        current.editorial.acceptedVersion = v.number;
        if (v.editorial?.rrStage === 1) {
          current.stage = 'in_principle';
          current.editorial.acceptedProtocolVersion = v.number;
          subject = 'In-principle acceptance of the Stage 1 protocol';
          message +=
            '\n\nSubmit the completed Registered Report under the same manuscript number. Describe any departures from this accepted protocol.';
        }
        if (batch) {
          current.dueAt = batch.finalDueAt;
          if (token) {
            current.presentation = outcome.presentation === 'poster' ? 'poster' : 'talk';
            subject = 'Accepted: camera-ready and conference program';
          } else if (street) {
            subject = en ? 'Proposal accepted: program proof' : '提案入选与议程校样';
          }
          message +=
            (en
              ? '\n\nFinal materials and proof approval are due at '
              : '\n\n终稿及校样确认截止：') + batch.finalDueAt;
        }
      }
      if (street && outcome.verdict !== 'accept') {
        current.stage = 'rejected';
        subject = en ? 'Proposal decision' : '提案评议结果';
      }
      if (!street && venue.kind === 'forum')
        current.presentation = outcome.presentation === 'talk' ? 'talk' : 'poster';
    }
    await letter(tx, current, subject, message, now);
  });
}
export async function flushPublishing(ctx: AppContext, log: FastifyBaseLogger, now = new Date()) {
  const db = ctx.db.db;
  const jobs = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pressJobs)
      .where(
        and(
          eq(pressJobs.status, 'pending'),
          lte(pressJobs.dueAt, now),
          or(isNull(pressJobs.leaseUntil), lte(pressJobs.leaseUntil, now)),
        ),
      )
      .orderBy(asc(pressJobs.dueAt))
      .limit(4)
      .for('update', { skipLocked: true });
    return Promise.all(
      rows.map(async (job) => {
        const lease = randomUUID();
        await tx
          .update(pressJobs)
          .set({ lease, leaseUntil: new Date(now.getTime() + 15 * 60000) })
          .where(eq(pressJobs.id, job.id));
        return { ...job, lease };
      }),
    );
  });
  await Promise.all(
    jobs.map(async (job) => {
      const owned = and(eq(pressJobs.id, job.id), eq(pressJobs.lease, job.lease));
      try {
        await processJob(ctx, job, log, now);
        await db
          .update(pressJobs)
          .set({
            status: 'done',
            lease: null,
            leaseUntil: null,
            ...(job.kind === 'mail' ? { payload: {} } : {}),
          })
          .where(owned);
      } catch {
        const attempts = job.attempts + 1;
        await db
          .update(pressJobs)
          .set({
            attempts,
            lease: null,
            leaseUntil: new Date(
              now.getTime() + Math.min(6 * 3600000, 60000 * 2 ** Math.min(attempts, 9)),
            ),
          })
          .where(owned);
        log.warn({ jobId: job.id, kind: job.kind, attempts }, '出版任务等待重试');
      }
    }),
  );
}
export function startPublishing(ctx: AppContext, log: FastifyBaseLogger) {
  let active: Promise<void> | null = null;
  const tick = () => {
    if (!active)
      active = flushPublishing(ctx, log)
        .catch(() => {
          log.warn('出版任务调度暂时失败');
        })
        .finally(() => {
          active = null;
        });
  };
  const timer = setInterval(tick, 15000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await active;
  };
}
