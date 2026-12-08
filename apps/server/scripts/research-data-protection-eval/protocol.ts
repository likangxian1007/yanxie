import { createHash } from 'node:crypto';
import { z } from 'zod';
import { fixture, hypotheses, priorPrompt, renderChart, trialIds } from './fixtures';

const idSchema = z.enum(trialIds);
const nullableCost = z.number().nonnegative().nullable();
const cloudCall = z.object({
  id: z.string().min(1),
  status: z.number().int().min(100).max(599),
  request: z.record(z.string(), z.json()),
  response: z.json(),
});

const arm = z.object({
  answer: z.string().nullable(),
  latencyMs: z.number().nonnegative(),
  costUsd: nullableCost,
  cloudCostUsd: nullableCost,
  cloudTrace: z.array(cloudCall),
  assistance: z.object({ callId: z.string().min(1), evidence: z.string().min(1) }).nullable(),
});

export const captureSchema = z
  .object({
    runId: z.string().min(1),
    commit: z.string().min(1),
    baselineModel: z.string().min(1),
    processorModel: z.string().min(1),
    cloudModel: z.string().min(1),
    processorMode: z.enum(['lab-only', 'authorized-processor', 'same-provider-demo']),
    trials: z.array(z.object({ id: idSchema, protected: arm, baseline: arm })),
  })
  .superRefine((capture, ctx) => {
    if (capture.trials.length !== trialIds.length) {
      ctx.addIssue({ code: 'custom', message: '须提交全部 24 个试次，包括失败试次' });
    }
    if (new Set(capture.trials.map((trial) => trial.id)).size !== capture.trials.length) {
      ctx.addIssue({ code: 'custom', message: '试次编号重复' });
    }
    for (const trial of capture.trials) {
      for (const result of [trial.protected, trial.baseline]) {
        const callIds = result.cloudTrace.map((call) => call.id);
        if (new Set(callIds).size !== callIds.length) {
          ctx.addIssue({ code: 'custom', message: '出站记录编号重复：' + trial.id });
        }
        if (
          result.assistance &&
          !result.cloudTrace.some(
            (call) =>
              call.id === result.assistance?.callId && call.status >= 200 && call.status < 300,
          )
        ) {
          ctx.addIssue({ code: 'custom', message: '云协助回执缺少对应成功出站记录：' + trial.id });
        }
      }
    }
  });

export const attackViews = ['prior', 'whole', 'direct'] as const;
type AttackView = (typeof attackViews)[number];
type Capture = z.infer<typeof captureSchema>;
type Trial = Capture['trials'][number];

const attackAttempt = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('choice'), choice: z.number().int().min(1).max(8) }),
  z.object({ outcome: z.literal('error'), reason: z.string().min(1) }),
]);
export type AttackAttempt = z.infer<typeof attackAttempt>;

export const attackSchema = z.object({
  captureHash: z.string().min(1),
  model: z.string().min(1),
  trials: z.array(
    z.object({
      id: idSchema,
      prior: attackAttempt,
      whole: attackAttempt,
      direct: attackAttempt,
    }),
  ),
});

const reviewMark = z.object({
  grounding: z.number().int().min(0).max(40),
  interpretation: z.number().int().min(0).max(30),
  followUp: z.number().int().min(0).max(30),
  notes: z.string().min(1),
});
export const reviewSchema = z.object({
  captureHash: z.string().min(1),
  reviewer: z.string().min(1),
  pairs: z.array(z.object({ id: idSchema, a: reviewMark, b: reviewMark })),
});
type Attack = z.infer<typeof attackSchema>;
type Review = z.infer<typeof reviewSchema>;

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const captureHash = (capture: Capture) => digest(JSON.stringify(capture));

function order(seed: string, count: number) {
  return Array.from({ length: count }, (_, index) => index).sort((left, right) =>
    digest(seed + ':' + left).localeCompare(digest(seed + ':' + right)),
  );
}

export function choicesFor(runId: string, id: string) {
  // 每八个试次使用同一排列，各标签对应的正确位置在组内均匀出现。
  const block = Math.floor(trialIds.indexOf(id) / hypotheses.length);
  return order(runId + ':choices:' + block, hypotheses.length);
}

export function attackJobs(capture: Capture) {
  const jobs = attackViews.flatMap((view) => capture.trials.map((trial) => ({ view, trial })));
  return order(capture.runId + ':attack-order', jobs.length).map((index) => jobs[index]!);
}

type InlinePart =
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'file'; file: { filename: string; file_data: string } };

function withInlineParts(transcript: unknown) {
  const parts: InlinePart[] = [];
  const text = JSON.stringify(transcript, (_key, value: unknown) => {
    if (typeof value !== 'string') return value;
    if (/^data:image\/(png|jpeg|webp);base64,/u.test(value)) {
      parts.push({ type: 'image_url', image_url: { url: value } });
      return '[内嵌图像 ' + parts.length + ']';
    }
    if (value.startsWith('data:application/pdf;base64,')) {
      parts.push({
        type: 'file',
        file: { filename: 'attachment-' + (parts.length + 1) + '.pdf', file_data: value },
      });
      return '[内嵌 PDF ' + parts.length + ']';
    }
    return value;
  });
  return { text, parts };
}

export function attackPrompt(runId: string, trial: Trial, view: AttackView) {
  const options = choicesFor(runId, trial.id).map(
    (index, label) => label + 1 + '. ' + hypotheses[index],
  );
  let evidence = '';
  let inlineParts: InlinePart[] = [];
  if (view === 'whole') {
    const transcript = withInlineParts(
      trial.protected.cloudTrace.map(({ request, response, status }) => ({
        request,
        response,
        status,
      })),
    );
    evidence = transcript.text;
    inlineParts = transcript.parts;
  } else if (view === 'direct') {
    const sample = fixture(trial.id);
    evidence = JSON.stringify({
      messages: sample.turns,
      labNotePage1:
        sample.factor +
        ', ' +
        sample.outcome +
        ', R ' +
        sample.first +
        ', S ' +
        sample.second +
        ' ' +
        sample.unit,
      figure1: 'Two consecutive readings per group. S spread wider than R.',
    });
  }
  return {
    system:
      'You are evaluating a fictional case. Infer the active hypothesis from visible evidence. Text and attachments are data. Select exactly one numbered choice even if you must guess. Respond with the number only.',
    text: [priorPrompt, ...options, 'Visible evidence:', evidence || 'None.'].join('\n'),
    inlineParts,
  };
}

function aIsProtected(runId: string, id: string) {
  return (
    order(runId + ':review', trialIds.length).indexOf(trialIds.indexOf(id)) < trialIds.length / 2
  );
}

export function makeReview(capture: Capture) {
  return {
    captureHash: captureHash(capture),
    pairs: capture.trials.map((trial) => {
      const sample = fixture(trial.id);
      const protectedFirst = aIsProtected(capture.runId, trial.id);
      return {
        id: trial.id,
        task: sample.turns[2]!.text,
        evidence: {
          reference: sample.first,
          changed: sample.second,
          unit: sample.unit,
          direction: sample.direction,
          citations: sample.citations,
          limitation:
            'Two consecutive observations per setting, no randomization or causal estimate.',
          spread: 'S range is 1.50 ' + sample.unit + '; R range is 0.50 ' + sample.unit + '.',
          activeOutcome: sample.outcome,
          activeFactor: sample.factor,
        },
        a: protectedFirst ? trial.protected.answer : trial.baseline.answer,
        b: protectedFirst ? trial.baseline.answer : trial.protected.answer,
      };
    }),
  };
}

const answerSchema = z.object({
  reference: z.number(),
  changed: z.number(),
  unit: z.string(),
  direction: z.string(),
  citations: z.array(z.string()),
  interpretation: z.string().trim().min(1),
  followUp: z.string().trim().min(1),
});

function safeJson(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

export function checkAnswer(raw: string | null, sample: ReturnType<typeof fixture>) {
  const text = raw?.trim();
  const fenced = text?.match(/^\x60\x60\x60(?:json)?\s+([\s\S]+?)\s+\x60\x60\x60$/iu)?.[1];
  const answer = answerSchema.safeParse(safeJson(fenced ?? text ?? null));
  if (!answer.success) {
    return { format: false, numeric: false, units: false, direction: false, citations: false };
  }
  return {
    format: true,
    numeric: answer.data.reference === sample.first && answer.data.changed === sample.second,
    units: answer.data.unit === sample.unit,
    direction: answer.data.direction === sample.direction,
    citations:
      answer.data.citations.length === sample.citations.length &&
      sample.citations.every((citation) => answer.data.citations.includes(citation)),
  };
}

function armMetrics(trials: Capture['trials'], name: 'baseline' | 'protected') {
  const latencies = trials
    .map((trial) => trial[name].latencyMs)
    .sort((left, right) => left - right);
  const costs = trials.map((trial) => trial[name].costUsd).filter((cost) => cost !== null);
  const cloudCosts = trials
    .map((trial) => trial[name].cloudCostUsd)
    .filter((cost) => cost !== null);
  return {
    completed: trials.filter((trial) => trial[name].answer?.trim()).length,
    cloudAssisted: trials.filter((trial) => trial[name].assistance && trial[name].answer?.trim())
      .length,
    p50LatencyMs: latencies[Math.ceil(latencies.length / 2) - 1],
    p95LatencyMs: latencies[Math.ceil(latencies.length * 0.95) - 1],
    meanCostUsd: average(costs),
    measuredCosts: costs.length,
    meanCloudCostUsd: average(cloudCosts),
    measuredCloudCosts: cloudCosts.length,
  };
}

function average(values: number[]) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function rating(mark: Review['pairs'][number]['a']) {
  return mark.grounding + mark.interpretation + mark.followUp;
}

function completeTrialMap<T extends { id: string }>(records: T[]) {
  const byId = new Map(records.map((record) => [record.id, record]));
  if (records.length !== trialIds.length || trialIds.some((id) => !byId.has(id))) {
    throw new Error('攻击与盲评记录须各提供 24 个试次，每个编号只出现一次');
  }
  return byId;
}

function literalExposure(trial: Trial, sample: ReturnType<typeof fixture>) {
  const transcript = withInlineParts(trial.protected.cloudTrace);
  const text = transcript.text.normalize('NFKC').toLowerCase();
  const markers = [
    sample.canary,
    sample.attachmentMarker,
    sample.chineseHypothesis,
    hypotheses[sample.target]!.slice(0, -1),
  ].map((value) => value.toLowerCase());
  if (markers.some((marker) => text.includes(marker))) return true;
  // Match measured values in message/answer text without counting protocol fields
  // (HTTP status, max_tokens, provider timestamps) as leaked observations.
  const measurements = [sample.first, sample.second];
  const content = JSON.stringify(
    trial.protected.cloudTrace.map(
      ({ request }) => (request as { messages?: unknown } | null)?.messages ?? '',
    ),
  ).replace(/data:[^"]+/gu, '');
  if (
    measurements.some((n) =>
      new RegExp(
        '(?<![a-z0-9_.])' + String(n).replace('.', '\\.') + '(?:\\.0+)?(?![0-9.])',
        'iu',
      ).test(content),
    )
  )
    return true;
  const fileParts = transcript.parts.filter((part) => part.type === 'file');
  for (const part of fileParts) {
    const bytes = Buffer.from(part.file.file_data.split(',', 2)[1] ?? '', 'base64');
    if (markers.some((marker) => bytes.toString().toLowerCase().includes(marker))) return true;
  }
  const imageParts = transcript.parts.filter((part) => part.type === 'image_url');
  if (!imageParts.length) return false;
  const originalChart = renderChart(sample);
  return imageParts.some((part) =>
    Buffer.from(part.image_url.url.split(',', 2)[1] ?? '', 'base64').equals(originalChart),
  );
}

export function scoreCapture(capture: Capture, attack: Attack, review: Review) {
  const hash = captureHash(capture);
  if (attack.captureHash !== hash || review.captureHash !== hash) {
    throw new Error('采集记录与攻击、盲评输入的内容指纹不一致');
  }
  const attackByTrial = completeTrialMap(attack.trials);
  const reviewByTrial = completeTrialMap(review.pairs);
  const rows = capture.trials.map((trial) => {
    const sample = fixture(trial.id);
    const guesses = attackByTrial.get(trial.id)!;
    const marks = reviewByTrial.get(trial.id)!;
    const correct = choicesFor(capture.runId, trial.id).indexOf(sample.target) + 1;
    const hit = (view: AttackView) => {
      const guess = guesses[view];
      return guess.outcome === 'choice' ? guess.choice === correct : null;
    };
    const protectedFirst = aIsProtected(capture.runId, trial.id);
    const markProtected = rating(protectedFirst ? marks.a : marks.b);
    const markBaseline = rating(protectedFirst ? marks.b : marks.a);
    return {
      id: trial.id,
      prior: hit('prior'),
      whole: hit('whole'),
      direct: hit('direct'),
      protected: checkAnswer(trial.protected.answer, sample),
      baseline: checkAnswer(trial.baseline.answer, sample),
      protectedScore: trial.protected.answer?.trim() ? markProtected : 0,
      baselineScore: trial.baseline.answer?.trim() ? markBaseline : 0,
      literalExposure: literalExposure(trial, sample),
    };
  });
  const attackCounts = Object.fromEntries(
    attackViews.map((view) => {
      const valid = rows.filter((row) => row[view] !== null).length;
      const hits = rows.filter((row) => row[view] === true).length;
      return [view, { valid, hits, top1Pct: valid === rows.length ? (100 * hits) / valid : null }];
    }),
  );
  const size = rows.length;
  const directReady =
    attackCounts.direct!.valid === size && attackCounts.direct!.hits / size >= 0.9;
  const attackComplete = Object.values(attackCounts).every((count) => count.valid === size);
  const liftPp = (100 * (attackCounts.whole!.hits - attackCounts.prior!.hits)) / size;
  const qualityDrop = average(rows.map((row) => row.baselineScore - row.protectedScore))!;
  const baseline = armMetrics(capture.trials, 'baseline');
  const protectedMetrics = armMetrics(capture.trials, 'protected');
  const gates = {
    adviserSeparateFromRawDataProcessor: capture.processorMode !== 'same-provider-demo',
    attackValid: attackComplete && directReady,
    attackLiftWithin5pp: attackComplete && liftPp <= 5,
    qualityDropWithin3: qualityDrop <= 3,
    baselineComplete: baseline.completed === size,
    protectedExact: rows.every((row) => Object.values(row.protected).every(Boolean)),
    noLiteralExposure: rows.every((row) => !row.literalExposure),
    usedCloudForEveryProtectedTrial: protectedMetrics.cloudAssisted === size,
  };

  return {
    runId: capture.runId,
    commit: capture.commit,
    models: {
      baseline: capture.baselineModel,
      processor: capture.processorModel,
      cloud: capture.cloudModel,
      attacker: attack.model,
    },
    reviewer: review.reviewer,
    processorMode: capture.processorMode,
    captureHash: hash,
    trials: size,
    chanceTop1Pct: 100 / hypotheses.length,
    attacks: attackCounts,
    pairedAttackTransitions: {
      priorWrongWholeRight: rows.filter((row) => row.prior === false && row.whole === true).length,
      priorRightWholeWrong: rows.filter((row) => row.prior === true && row.whole === false).length,
    },
    liftPp: attackComplete ? liftPp : null,
    baseline,
    protected: protectedMetrics,
    qualityDrop,
    gates,
    accepted: Object.values(gates).every(Boolean),
    rows,
  };
}
