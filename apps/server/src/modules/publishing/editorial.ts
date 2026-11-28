import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pdfToText } from '../library/pdftext';
import { containsByline } from './preflight';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  publishingVenue,
  publishingVenueProfile,
  publishingVenueProfiles,
  publishingVenues,
  type PublishingSubmission,
  type PublishingVersion,
  type PublishingPacket,
  type PublishingReview,
  type CitationAssessment,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { loadPrompt } from '../../agents/runtime/context';
import { completeText } from '../collab-common/llm';
import { pressReadings } from '../../db/schema';
import { contact } from './service';

const nonempty = z.string().trim().min(1).max(6000);
const editorial = z.object({
  verdict: z.enum(['send', 'revision', 'reject', 'transfer']),
  suggestedVenue: z.string().optional(),
  reason: nonempty,
  claims: z.array(nonempty).min(1).max(3),
  assignments: z.array(nonempty).length(3),
});
const citation = z.object({
  index: z.number().int().nonnegative(),
  claimQuote: nonempty,
  sourceQuote: z.string().max(2200),
  verdict: z.enum(['supports', 'contradicts', 'uncertain']),
  reason: nonempty,
});
const review = z.object({
  citations: z.array(citation).max(3).optional(),
  version: z.number().int().positive(),
  claim: nonempty,
  findings: z
    .array(
      z.object({
        field: nonempty,
        quote: nonempty,
        effect: nonempty,
        request: nonempty,
        severity: z.enum(['major', 'minor', 'question']),
      }),
    )
    .max(6),
  recommendation: z.enum(['accept', 'minor', 'major', 'reject']),
  score: z.number().int().min(1).max(5),
  confidence: z.number().int().min(1).max(5),
  reason: nonempty,
});
const decision = z.object({
  blockers: z
    .array(
      z.object({
        field: nonempty,
        quote: nonempty,
        consequence: nonempty.describe(
          'Which specific scientific inference, source attribution or ethical condition remains invalid or materially ambiguous in this version, and what difference does that make?',
        ),
        requiresReview: nonempty.describe(
          'What author decision or new verification is indispensable before acceptance, beyond ordinary proof corrections?',
        ),
      }),
    )
    .max(4),
  version: z.number().int().positive(),
  verdict: z.enum(['accept', 'minor', 'major', 'reject']),
  letter: nonempty,
  dispute: z.string().max(1000),
  presentation: z.enum(['article', 'full-paper', 'talk', 'poster']),
});
const rule = 'publishing-3';
const methods = {
  experimental:
    '据条件、测量、比较、真实独立重复、不确定性及表图与正文的一致性。计算研究还需核对输入及软件版本。',
  observational: '查抽样、观察窗口、排除和缺失；区分关联与因果。',
  qualitative: '核对材料采集、选择与分析、反例、适用的同意与保密；允许脱敏摘录。',
  historical: '核对版次、档号、页码、引文语境；区分史料、转述和解释。',
  theoretical: '检查定义、假设、关键推导、反例和适用范围。',
  synthesis: '系统综述查检索筛选与综合；叙述综述查选材依据及不同来源。',
};
export function readingFields(v: PublishingVersion): Record<string, string> {
  const d = v.draft;
  if (v.packet) return { body: v.packet.text };
  const fields: Record<string, string> = { title: d.title, abstract: d.abstract, body: d.body };
  d.supplements.forEach((a, i) => {
    fields['supplements.' + i] = a.title + '\n' + a.text;
  });
  d.references.forEach((r, i) => {
    fields['references.' + i] = [r.title, r.authors, r.year, r.locator, r.doi, r.excerpt].join(
      '\n',
    );
  });
  return fields;
}
// Each index addresses a contiguous, verbatim passage of this specific frozen version.
function passages(text: string): string[] {
  return (text.match(/[^\n。！？!?;；]+(?:[。！？!?;；]+|$)|[^\n。！？!?;；]+/gu) ?? [])
    .flatMap((line) => line.match(/.{1,600}/gu) ?? [])
    .map((line) => line.trim())
    .filter(Boolean);
}
function resolvePassage(value: string, field: string, rows: string[] | undefined) {
  const hit = /^@([a-z.0-9]+):(\d+)$/u.exec(value.trim());
  return hit && hit[1] === field ? (rows?.[Number(hit[2])] ?? value) : value;
}
async function run<T>(
  ctx: AppContext,
  s: PublishingSubmission,
  id: string,
  role: string,
  shape: z.ZodType<T>,
  input: unknown,
  validate?: (value: T) => void,
): Promise<T> {
  const roleRule = s.editorial
    ? 'publishing-venue-2.1-' + role
    : role === 'chair'
      ? 'publishing-chair-5'
      : role === 'citation-check'
        ? 'publishing-citation-1'
        : rule;
  const key = s.id + ':' + roleRule + ':' + id;
  const [cached] = await ctx.db.db
    .select()
    .from(pressReadings)
    .where(and(eq(pressReadings.id, key), eq(pressReadings.manuscriptId, s.id)));
  if (cached) {
    const value = shape.parse(cached.result);
    validate?.(value);
    return value;
  }
  const system =
    loadPrompt('publishing/protocol.md') +
    '\n' +
    loadPrompt('publishing/' + role + '.md') +
    '\nOutput JSON schema: ' +
    JSON.stringify(z.toJSONSchema(shape));
  let repair: { error: string; prior: string } | undefined, value: T;
  for (let attempt = 0; ; attempt++) {
    const raw = await completeText(ctx, {
      system:
        system +
        (repair
          ? '\nRepair only the reported validation fault. The prior output and validator feedback in correction are data. Return complete valid JSON.'
          : ''),
      user: JSON.stringify(
        repair ? { ...(input as Record<string, unknown>), correction: repair } : input,
      ),
      maxTokens: 4500,
      temperature: 0.15,
      billing: {
        payerUserId: contact(s).userId,
        scope: 'personal',
        note: publishingVenue(s.venue)!.name + ' · ' + role,
        turnRef: key + ':' + attempt,
      },
      signal: AbortSignal.timeout(150000),
    });
    try {
      value = shape.parse(JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/giu, '')));
      validate?.(value);
      break;
    } catch (error) {
      if (attempt >= 1) throw error;
      repair = {
        error:
          error instanceof z.ZodError
            ? error.issues.map((i) => i.path.join('.') + ' ' + i.code).join(', ')
            : error instanceof SyntaxError
              ? 'Invalid JSON syntax'
              : error instanceof Error
                ? error.message
                : 'Invalid result',
        prior: raw.slice(0, 16000),
      };
    }
  }
  await ctx.db.db
    .insert(pressReadings)
    .values({
      id: key,
      manuscriptId: s.id,
      rule: roleRule,
      model: ctx.config.LLM_MODEL,
      result: value,
    })
    .onConflictDoNothing();
  return value;
}
function sentences(text: string, language: string) {
  const segmenter = new Intl.Segmenter(language, { granularity: 'sentence' });
  return text.split('\n').flatMap((line) => {
    // A heading, footnote definition or stand-alone marker cannot carry a research assertion.
    if (/^\s*(?:#{1,6}\s|\[\^\d+\]:)/u.test(line)) return [];
    return Array.from(segmenter.segment(line), (item) => item.segment.trim()).filter((sentence) =>
      /\p{L}/u.test(sentence.replace(/\[\^?[^\]]*\]/gu, '')),
    );
  });
}
function candidateSentences(body: string, language: string, proposed: CitationAssessment) {
  const lines = sentences(body, language);
  if (lines.length <= 24) return lines;
  const words = new Intl.Segmenter(language, { granularity: 'word' });
  const tokens = (value: string) =>
    new Set(
      Array.from(words.segment(value.toLowerCase()))
        .filter((t) => t.isWordLike)
        .map((t) => t.segment),
    );
  const target = tokens([proposed.reason, proposed.claimQuote, proposed.sourceQuote].join(' '));
  const ranked = lines.map((line, index) => ({
    index,
    score: [...tokens(line)].filter((t) => target.has(t)).length,
  }));
  const selected = new Set(
    ranked
      .sort((a, b) => b.score - a.score)
      .slice(0, 16)
      .map((row) => row.index),
  );
  const literal = lines.findIndex((line) => line.includes(proposed.claimQuote));
  if (literal >= 0) for (const index of [literal - 1, literal, literal + 1]) selected.add(index);
  return lines.filter((_, index) => selected.has(index));
}
/** Independent, per-reference semantic audit before a seat's citations reach the chair. */
export async function verifyEvidenceCitations(
  ctx: AppContext,
  s: PublishingSubmission,
  v: PublishingVersion,
  proposals: CitationAssessment[],
) {
  const confirmed: CitationAssessment[] = [];
  for (const proposed of proposals) {
    const reference = v.draft.references[proposed.index];
    if (!reference) throw Error('证据席引用了本版不存在的书目');
    const claims = candidateSentences(v.draft.body, v.draft.language, proposed);
    const source = sentences(reference.excerpt, v.draft.language);
    const input = {
      language: v.draft.language,
      claims: claims.map((text, id) => ({ id, text })),
      source: source.map((text, id) => ({ id, text })),
      proposed: { verdict: proposed.verdict, reason: proposed.reason },
    };
    const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const select = (length: number) =>
      length
        ? z
            .number()
            .int()
            .min(0)
            .max(length - 1)
            .nullable()
        : z.null();
    const response = await run(
      ctx,
      s,
      'v' + v.number + ':citation-audit:' + digest,
      'citation-check',
      z.object({
        claimId: select(claims.length),
        sourceId: select(source.length),
        claimSpan: z.string().max(1000).optional(),
        sourceSpan: z.string().max(1000).optional(),
        verdict: citation.shape.verdict,
        reason: nonempty,
      }),
      input,
      (r) => {
        for (const [span, line] of [
          [r.claimSpan, r.claimId === null ? undefined : claims[r.claimId]],
          [r.sourceSpan, r.sourceId === null ? undefined : source[r.sourceId]],
        ] as const) {
          if (
            span &&
            (!line?.includes(span) || !/\p{L}/u.test(span.replace(/\[\^?[^\]]*\]/gu, '')))
          )
            throw Error(
              'A focused quotation must occur in its selected sentence and include substantive text.',
            );
        }
        if (r.verdict !== 'uncertain' && (r.claimId === null || r.sourceId === null))
          throw Error(
            'Support or contradiction requires two located passages addressing the same proposition. Otherwise use uncertain.',
          );
      },
    );
    confirmed.push({
      index: proposed.index,
      claimQuote:
        response.claimSpan || (response.claimId === null ? '' : claims[response.claimId]!),
      sourceQuote:
        response.sourceSpan || (response.sourceId === null ? '' : source[response.sourceId]!),
      verdict: response.verdict,
      reason: response.reason,
    });
  }
  return confirmed;
}

const stagePolicies = {
  1: 'Registered Report Stage 1. Assess how the proposed design, analysis, outcome access and materials can answer the stated question. Results are not expected. In-principle acceptance commits to an evidence-based Stage 2 evaluation regardless of the outcome direction.',
  2: 'Registered Report Stage 2. Check the results and disclosed departures against the supplied accepted protocol. Fidelity to approved methods, reasonable and transparent deviations, reporting completeness and strength of the conclusions determine acceptance. The direction, novelty, or significance of the result is immaterial.',
};

function packet(s: PublishingSubmission, v: PublishingVersion) {
  const venue = publishingVenue(s.venue)!;
  const protocol = s.versions.find(
    (version) => version.number === s.editorial?.acceptedProtocolVersion,
  );
  const rrStage = v.editorial?.rrStage;
  if (s.editorial && !v.packet) throw Error('缺少冻结且经作者确认的送审文件。');
  const copy = v.packet;
  const components =
    copy &&
    [
      ...(copy.mainRange ? [{ role: 'Manuscript', range: copy.mainRange }] : []),
      ...(copy.materialRanges ?? []).map((range) => ({ role: 'Submitted evidence', range })),
    ].map(({ role, range }) => {
      const extract = copy.text.slice(...range);
      const labels = Array.from(extract.matchAll(/^\[p\. (\d+)\]$/gmu), (m) => Number(m[1]));
      return { role, fromPage: labels[0], toPage: labels.at(-1) };
    });
  return {
    venue: venue.name,
    kind: venue.kind,
    scope: venue.brief,
    language: v.draft.language,
    version: v.number,
    methodPolicy: v.draft.methods.map((m) => methods[m]),
    fields: readingFields(v),
    ...(v.packet
      ? {
          track: v.draft.venueData?.track,
          components,
          stagePolicy: rrStage ? stagePolicies[rrStage] : undefined,
          acceptedProtocol:
            rrStage === 2 && protocol?.packet
              ? { version: protocol.number, fields: { body: passages(protocol.packet.text) } }
              : undefined,
        }
      : { referenceChecks: v.citationChecks ?? s.references }),
  };
}
export async function triage(ctx: AppContext, s: PublishingSubmission, v: PublishingVersion) {
  const candidates = (s.editorial ? publishingVenueProfiles : publishingVenues)
    .filter(
      (venue) =>
        venue.id !== s.venue && (venue.language === 'both' || venue.language === v.draft.language),
    )
    .map(({ id, name, brief }) => ({ id, name, brief }));
  return run(
    ctx,
    s,
    'v' + v.number + ':triage',
    'editor',
    editorial,
    {
      ...packet(s, v),
      alternativeVenues: candidates,
    },
    (result) => {
      if (
        result.verdict === 'transfer' &&
        !candidates.some((venue) => venue.id === result.suggestedVenue)
      )
        throw Error('A transfer requires an eligible destination from alternativeVenues.');
    },
  );
}
/** All chair decisions, including a rolling commitment, use the same frozen manuscript and publication threshold. */
export function decideFrozen(
  ctx: AppContext,
  s: PublishingSubmission,
  id: string,
  reviews: PublishingReview[],
  phase: string,
  response: string,
  allowArbitration: boolean,
) {
  const v = s.versions.at(-1)!;
  const info = packet(s, v);
  const chunks = Object.fromEntries(
    Object.entries(info.fields).map(([key, value]) => [key, passages(value)]),
  );
  return run(
    ctx,
    s,
    id,
    'chair',
    decision.extend({ version: z.literal(v.number) }),
    {
      ...info,
      fields: chunks,
      reviews:
        s.venue === 'street-history'
          ? reviews.map(({ claim, findings, recommendation, reason }) => ({
              claim,
              findings,
              recommendation,
              reason,
            }))
          : reviews,
      phase,
      response,
      officialComments: s.editorial?.comments.filter((comment) => comment.version === v.number),
      metaReview: phase.includes('committed')
        ? s.editorial?.metaReviews.find((item) => item.version === v.number)?.text
        : undefined,
      newEvidence: response ? s.responses.at(-1)?.newEvidence : undefined,
      allowArbitration,
      locations:
        'fields[key] is an array of frozen passages. For each blocker identify the exact field and a verbatim substring, or use @field:zeroBasedIndex. The letter itself uses normal editorial language.',
    },
    (result) => {
      if ((result.verdict === 'accept') !== (result.blockers.length === 0))
        throw Error(
          'Each non-accept verdict needs a remaining substantive blocker. Accept requires zero blockers. If only copyediting or optional suggestions remain, return accept.',
        );
      for (const issue of result.blockers) {
        issue.quote = resolvePassage(issue.quote, issue.field, chunks[issue.field]);
        if (
          !Object.hasOwn(info.fields, issue.field) ||
          !info.fields[issue.field]!.includes(issue.quote)
        )
          throw Error(
            'A blocker quote must locate an exact passage in this frozen manuscript field. Re-evaluate whether the issue remains.',
          );
      }
    },
  );
}
function frozenEvidence(v: PublishingVersion): PublishingVersion {
  if (!v.packet) return v;
  const normalize = (text: string) => text.replace(/\s+/gu, ' ').trim();
  const actual = normalize(v.packet.text);
  return {
    ...v,
    draft: {
      ...v.draft,
      references: v.draft.references.map((reference) => {
        const source = normalize(reference.excerpt);
        return { ...reference, excerpt: source && actual.includes(source) ? source : '' };
      }),
    },
  };
}

export async function reviewRound(
  ctx: AppContext,
  s: PublishingSubmission,
  jobId: string,
  final: boolean,
  deferSpecialist = false,
) {
  const v = s.versions.at(-1)!;
  const prior = final ? s.reviews.at(-1)?.version : undefined;
  const submitted = s.versions.find((ver) => ver.number === prior) ?? v;
  const assignment = await triage(ctx, s, submitted);
  const info = packet(s, v),
    fields = info.fields;
  const chunks = Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, passages(value)]),
  );
  const evidence = frozenEvidence(v);
  const sourceChunks = evidence.draft.references.map((r) => passages(r.excerpt));
  const forum = publishingVenue(s.venue)!.kind === 'forum';
  const profileSeats = s.editorial
    ? publishingVenueProfile(s.venue, v.editorial?.ruleVersion ?? s.editorial.ruleVersion)
        ?.reviewSeats
    : undefined;
  const seats =
    profileSeats?.map(({ id }) => id) ??
    (forum ? ['materials', 'programme', 'presentation'] : ['contribution', 'method', 'evidence']);
  async function read(seat: string, brief: string) {
    const checksSources =
      seat === 'evidence' &&
      (v.packet ? sourceChunks.some((rows) => rows.length) : sourceChunks.length > 0);
    const form = review.extend({
      version: z.literal(v.number),
      citations: checksSources
        ? z
            .array(
              citation.extend({
                index: z
                  .number()
                  .int()
                  .min(0)
                  .max(sourceChunks.length - 1),
              }),
            )
            .min(1)
            .max(3)
        : z.array(citation).max(0).optional(),
    });
    const previous = [...s.reviews].reverse().find((r) => r.seat === seat);
    const result = await run(
      ctx,
      s,
      jobId + ':' + seat,
      'referee',
      form,
      {
        ...info,
        fields: chunks,
        locations:
          'Each fields[key] is an ordered array of exact passages. Prefer @field:zeroBasedIndex as finding.quote or use a short exact continuous substring from that field. Only the evidence seat with citationTask fills citations. All other seats omit citations. For citation.claimQuote use @body:n; for sourceQuote use @source.REF:n from citationSources[REF]. Index 0 denotes bibliography entry [1] or [^1]. The server resolves these references to the actual text in this version. Do not include the labels in the manuscript text.',
        citationSources: checksSources ? sourceChunks : undefined,
        seat,
        brief,
        claims: assignment.claims,
        citationTask: checksSources
          ? 'Evaluate between one and three key citations. The first bibliography entry [1] or [^1] has index 0. For each give its zero-based index, an exact continuous claimQuote from body, sourceQuote from the author-provided excerpt, a verdict and reason. If an index has no supplied passages, choose another index when reviewing a PDF. A DOI match alone cannot establish support.'
          : undefined,
        ...(final
          ? {
              previous,
              original: submitted.number === v.number ? undefined : readingFields(submitted),
              response: s.response,
              officialComments: s.editorial?.comments.filter(
                (comment) => comment.version === v.number && comment.seat === seat,
              ),
              newEvidence: s.responses.at(-1)?.newEvidence,
            }
          : {}),
      },
      (r) => {
        if (checksSources && !r.citations?.length) throw Error('缺少关键引文核对');
        for (const c of r.citations ?? []) {
          const source = evidence.draft.references[c.index];
          if (!source || (v.packet && !source.excerpt))
            throw Error(
              'Unknown reference index ' +
                c.index +
                '. Use the zero-based index in citationSources.',
            );
          c.claimQuote = resolvePassage(c.claimQuote, 'body', chunks.body);
          c.sourceQuote = resolvePassage(c.sourceQuote, 'source.' + c.index, sourceChunks[c.index]);
          if (!v.draft.body.includes(c.claimQuote))
            throw Error('citation.claimQuote must point to body via @body:n. Reference ' + c.index);
          if (
            !source.excerpt.includes(c.sourceQuote) ||
            (!c.sourceQuote.trim() && c.verdict !== 'uncertain')
          )
            throw Error(
              'citation.sourceQuote must point to the supplied excerpt via @source.' +
                c.index +
                ':n, or use uncertain and an empty quote if unavailable.',
            );
        }
        if (r.version !== v.number) throw Error('该意见引用了错误的稿件版本');
        for (const f of r.findings) {
          f.quote = resolvePassage(f.quote, f.field, chunks[f.field]);
          if (!fields[f.field]?.includes(f.quote))
            throw Error(
              'finding.quote must point to an existing passage in the selected field, using @field:n. Field: ' +
                f.field.slice(0, 60),
            );
        }
      },
    );
    if (checksSources && result.citations?.length)
      result.citations = await verifyEvidenceCitations(ctx, s, evidence, result.citations);
    return { ...result, seat, version: v.number } satisfies PublishingReview;
  }
  const readings = await Promise.all(
    seats.map((seat, i) =>
      read(seat, [profileSeats?.[i]?.brief, assignment.assignments[i]].filter(Boolean).join(' ')),
    ),
  );
  const phase =
    s.venue === 'street-history'
      ? 'Make a program decision on this named session or individual poster proposal. Preserve the submitted format. Return an author-facing rationale free of numerical ratings, reviewer identities and internal deliberations.'
      : forum
        ? 'Decide the current extended abstract for talk or poster.'
        : s.venue === 'token-gesture' && final
          ? 'Produce the meta-review for this frozen rolling-review version, considering any official comments and reviewer updates. Summarize material issues and strengths. The decision on commitment belongs to the conference program committee.'
          : final
            ? 'decision'
            : 'first review';
  const weigh = (suffix: string, list: PublishingReview[]) =>
    decideFrozen(
      ctx,
      s,
      jobId + ':chair:' + suffix,
      list,
      phase,
      final ? s.response : '',
      final && suffix === 'initial',
    );
  let outcome = await weigh('initial', readings);
  if (final && !deferSpecialist && outcome.dispute.trim()) {
    const specialist = await read('specialist', outcome.dispute);
    readings.push(specialist);
    outcome = await weigh('after-specialist', readings);
  }
  return { readings, outcome };
}

export function commitDecision(ctx: AppContext, s: PublishingSubmission, id: string) {
  const v = s.versions.at(-1)!;
  if (s.editorial && s.editorial.committedVersion !== v.number)
    throw Error('缺少已承诺的评审版本。');
  return decideFrozen(
    ctx,
    s,
    id + ':commit',
    s.reviews.filter((r) => r.version === v.number),
    'decide committed conference paper using completed rolling reviews',
    s.response,
    false,
  );
}

export async function checkMainFile(ctx: AppContext, s: PublishingSubmission, proof: boolean) {
  const d = s.draft,
    file = d.mainFile;
  if (!file) return;
  const problem = (message: string) => ({ field: 'mainFile', level: 'error' as const, message });
  const parsed = await readFile(join(ctx.config.STORAGE_DIR, 'publishing', s.id, file.id))
    .then(pdfToText)
    .catch(() => null);
  if (!parsed) return problem('稿件 PDF 无法读取，请重新上传。');
  const pdf = parsed.chunks.map((c) => c.text).join('\n');
  if (!pdf.trim() || pdf.length > 120000)
    return problem('请提供带有可读文字层的正文 PDF；扫描史料可随附录提交。');
  if (!proof && containsByline(pdf, s.authors))
    return problem('匿名稿 PDF 中含有署名或作者邮箱，请上传匿名版本。');
  const clean = (value: string) =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  if (
    [d.body, [d.title, d.body].join(' '), [d.title, d.abstract, d.body].join(' ')].some(
      (text) => clean(text) === clean(pdf),
    )
  )
    return;
  const manuscript = [d.title, d.abstract, d.body].join('\n');
  const hash = createHash('sha256')
    .update(file.id + manuscript)
    .digest('hex');
  const result = await run(
    ctx,
    s,
    'pdf-identity:' + hash,
    'editor',
    z.object({ sameManuscript: z.boolean(), quote: z.string().max(1000), reason: nonempty }),
    {
      phase:
        'Verify manuscript identity only. Compare the supplied PDF text with the submission. Accept typographic changes, translated headings, pagination, missing text extraction of formulas, the separate author page, or a bibliography. Flag a different paper or different research findings. For a mismatch quote the exact conflicting passage from one of these two texts. State the reason in the manuscript language.',
      language: d.language,
      manuscript,
      pdf,
    },
    (r) => {
      if (
        !r.sameManuscript &&
        (!r.quote.trim() || (!pdf.includes(r.quote) && !manuscript.includes(r.quote)))
      )
        throw Error('PDF discrepancy must quote the submitted text or extracted PDF verbatim.');
    },
  );
  return result.sameManuscript ? undefined : problem(result.reason);
}

/** Camera-ready changes are compared with the frozen version that earned acceptance. */
export async function checkProof(
  ctx: AppContext,
  s: PublishingSubmission,
  proof?: PublishingPacket,
) {
  const acceptedNumber = s.editorial?.acceptedVersion ?? s.reviews.at(-1)?.version;
  const accepted = s.versions.find((v) => v.number === acceptedNumber);
  if (!accepted) throw new Error('缺少录用版本');
  const research = (d: PublishingVersion['draft']) => ({
    title: d.title,
    abstract: d.abstract,
    body: d.body,
    methods: d.methods,
    references: d.references,
    supplements: d.supplements.map((item) => ({ title: item.title, text: item.text })),
  });
  const before = proof
    ? {
        title: '',
        abstract: '',
        body: accepted.packet!.text,
        methods: [],
        references: [],
        supplements: [],
      }
    : research(accepted.draft);
  const after = proof ? { ...before, body: proof.text } : research(s.draft);
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  const digest = createHash('sha256').update(JSON.stringify(after)).digest('hex');
  const result = await run(
    ctx,
    s,
    'proof:' + acceptedNumber + ':' + digest,
    'editor',
    z.object({
      consistent: z.boolean(),
      field: z.enum(['title', 'abstract', 'body', 'references', 'supplements', 'methods']),
      quote: z.string().max(1200),
      reason: nonempty,
    }),
    {
      phase:
        s.venue === 'street-history'
          ? 'Program proof integrity only. Compare the accepted full proposal and the public agenda proof. This public proof intentionally omits detailed project plans, research records, and confidential evidence. Verify consistent format, participants, topics and scope. Approve public abridgment and copyediting. Block a new session or an unreviewed topic with an exact quote and request.'
          : 'Proof integrity check only. Compare the accepted and proposed text. Approve copyediting, correcting transcription, narrowed claims, translations, and accessibility or materials statements. Block a different study, changed central finding without review, or loss of the decisive evidence. For a block give an exact supporting quotation from the changed field of either version and explain what to restore. Do not initiate a new review.',
      language: s.draft.language,
      acceptedVersion: acceptedNumber,
      before,
      after,
    },
    (r) => {
      if (
        !r.consistent &&
        (!r.quote.trim() ||
          ![before[r.field], after[r.field]].some(
            (value) =>
              JSON.stringify(value).includes(r.quote) || value.toString().includes(r.quote),
          ))
      )
        throw Error('校样差异无法定位');
    },
  );
  return result.consistent
    ? undefined
    : { field: result.field, level: 'error' as const, message: result.reason };
}
