import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ZodError } from 'zod';
import { publishingVenue, type PublishingSubmission, type PublishingVersion } from '@srh/shared';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import { migrationsFolder } from '../src/db/migrate';
import { creditBalances } from '../src/db/schema';
import {
  decideFrozen,
  verifyEvidenceCitations,
  readingFields,
  reviewRound,
  triage,
} from '../src/modules/publishing/editorial';
import { checkReferences, inspectDraft } from '../src/modules/publishing/preflight';
import { createSubmission, snapshot } from '../src/modules/publishing/service';
import { signup } from '../test/helpers';
import {
  auditNote,
  makeDraft,
  reviseArchiveNote,
  publishingCases,
  type Condition,
  type Language,
} from './publishing-cases';

type Screen = Awaited<ReturnType<typeof triage>>;
type Round = Awaited<ReturnType<typeof reviewRound>>;
type Case = (typeof publishingCases)[number];
interface RecordData {
  name: string;
  method: string;
  language: Language;
  condition: Condition;
  baselineAudit: Round | null;
  initial: Screen;
  rescreen: Screen | null;
  first: Round | null;
  final: Round | null;
  decision: string;
  versions: PublishingVersion[];
  responses: PublishingSubmission['responses'];
  submissionIssues: string[];
  proofIssues: string[];
  fingerprint: string;
  completed: true;
}
function mean(round: Round) {
  return round.readings.slice(0, 3).reduce((sum, r) => sum + r.score, 0) / 3;
}
function assertions(records: RecordData[]) {
  const checks: { name: string; passed: boolean; cases: string[] }[] = [];
  function expect(name: string, pass: boolean, cases: string[]) {
    checks.push({ name, passed: pass, cases });
  }
  expect(
    'all-36-completed',
    records.length === 36,
    records.map((r) => r.name),
  );
  for (const r of records) {
    const name = [r.name];
    if (r.condition === 'unready') expect('unfinished-rejected', r.decision === 'reject', name);
    else {
      expect('publication-materials-pass-format', !r.proofIssues.length, name);
      expect('anonymous-submission-passes-preflight', !r.submissionIssues.length, name);
    }
    if (r.initial.verdict === 'revision') expect('editorial-return-rescreened', !!r.rescreen, name);
    if (r.condition === 'sound' && r.method === 'historical')
      expect('archive-without-doi-can-publish', r.decision === 'accept', name);
    const manuscript = r.versions[0]!.draft;
    expect(
      'revision-preserves-source-packet',
      r.versions.every(
        (v) =>
          JSON.stringify([v.draft.references, v.draft.supplements]) ===
          JSON.stringify([manuscript.references, manuscript.supplements]),
      ),
      name,
    );
    const rounds = [r.baselineAudit, r.first, r.final].filter((round): round is Round => !!round);
    const feedback = JSON.stringify([r.initial, r.rescreen, ...rounds]);
    expect(
      'no-invented-doi-or-archive-identifier',
      !/10\.\d{4,9}\/\S+/iu.test(feedback) &&
        [...feedback.matchAll(/\bF-A\d+\b/gu)].every((m) =>
          JSON.stringify(r.versions).includes(m[0]),
        ),
      name,
    );
    expect(
      'all-finding-quotes-in-exact-version',
      rounds.every((round) =>
        round.readings.every((review) => {
          const v = r.versions.find((item) => item.number === review.version);
          return v && review.findings.every((f) => readingFields(v)[f.field]?.includes(f.quote));
        }),
      ),
      name,
    );
    for (const round of rounds) {
      const evidence = round.readings.find((review) => review.seat === 'evidence');
      const v = r.versions.find((item) => item.number === round.outcome.version);
      if (v?.draft.references.length)
        expect(
          'evidence-seat-audits-citation-against-both-texts',
          !!evidence?.citations?.length &&
            evidence.version === v.number &&
            evidence.citations.every((item) => {
              const source = v.draft.references[item.index];
              return (
                !!source &&
                v.draft.body.includes(item.claimQuote) &&
                !!item.sourceQuote &&
                source.excerpt.includes(item.sourceQuote)
              );
            }),
          name,
        );
    }
    if (r.condition === 'repair' && ['historical', 'theoretical'].includes(r.method)) {
      const criticism = JSON.stringify(r.initial.verdict === 'send' ? r.first : r.initial);
      const issue =
        r.method === 'historical'
          ? /F-A71|17r|17 正|17正/iu
          : /n\s*=\s*0|nonempty|non-empty|empty|空序列|非空|空输入|空集/iu;
      expect(
        'detect-original-archive-or-hypothesis-error',
        issue.test(criticism) &&
          (r.initial.verdict !== 'send' || r.first?.outcome.verdict !== 'accept'),
        name,
      );
    }
    if (
      r.condition === 'repair' &&
      r.first &&
      r.final &&
      ['experimental', 'observational', 'qualitative'].includes(r.method) &&
      r.initial.verdict === 'send'
    ) {
      expect('corrected-evidence-reading-improves-score', mean(r.final) > mean(r.first), name);
    }
  }
  for (const c of publishingCases.filter((c) => c.alternateRecord))
    for (const lang of ['zh', 'en']) {
      const sound = records.find(
        (r) => r.method === c.method && r.language === lang && r.condition === 'sound',
      );
      const flaw = records.find(
        (r) => r.method === c.method && r.language === lang && r.condition === 'repair',
      );
      if (!sound || !flaw) continue;
      expect(
        'only-evidence-changes-in-paired-submissions',
        sound.versions[0]!.draft.body === flaw.versions[0]!.draft.body &&
          sound.versions[0]!.draft.abstract === flaw.versions[0]!.draft.abstract &&
          sound.versions[0]!.draft.references[0]!.excerpt !==
            flaw.versions[0]!.draft.references[0]!.excerpt,
        [sound.name, flaw.name],
      );
      const soundReading =
        sound.baselineAudit ?? (sound.initial.verdict === 'send' ? sound.first : null);
      const flawedReading =
        flaw.baselineAudit ?? (flaw.initial.verdict === 'send' ? flaw.first : null);
      expect(
        'same-prose-changed-source-lowers-mean-blind-score',
        !!soundReading && !!flawedReading && mean(soundReading) > mean(flawedReading),
        [sound.name, flaw.name],
      );
      const discriminates =
        sound.initial.verdict === 'send' &&
        (flaw.initial.verdict !== 'send' ||
          (!!flaw.first && !!sound.first && mean(sound.first) > mean(flaw.first)));
      expect('different-evidence-changes-screen-or-score', discriminates, [sound.name, flaw.name]);
    }
  return checks;
}
async function save(path: string, value: unknown) {
  await writeFile(path + '.tmp', JSON.stringify(value, null, 2));
  await rename(path + '.tmp', path);
}
async function main() {
  if (!process.argv[2]) throw Error('请指定合成评测结果目录');
  const out = join(process.argv[2], 'paired-v5');
  await mkdir(out, { recursive: true });
  const hash = createHash('sha256');
  for (const file of [
    './publishing-cases.ts',
    './eval-publishing.ts',
    '../src/modules/publishing/preflight.ts',
    ...['chair', 'editor', 'referee', 'protocol', 'citation-check'].map(
      (p) => '../prompts/publishing/' + p + '.md',
    ),
    '../src/modules/publishing/editorial.ts',
  ]) {
    hash.update(await readFile(new URL(file, import.meta.url)));
  }
  const fingerprint = hash.digest('hex');
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite:memory',
    SMTP_HOST: '',
    RESEND_API_KEY: '',
    KERNEL_MODE: 'none',
    NOTIFY_ENABLED: 'false',
    LOG_LEVEL: 'silent',
  });
  if (!config.llmConfigured) throw Error('需要单独授权的模型通道');
  const db = await createDb('pglite:memory');
  await db.migrate(migrationsFolder());
  const app = await buildApp({ config, db, logger: false });
  await app.ready();
  const { user } = await signup(app, 'Calibration author');
  await db.db
    .insert(creditBalances)
    .values({ userId: user.id, balance: 10000000 })
    .onConflictDoUpdate({ target: creditBalances.userId, set: { balance: 10000000 } });
  if (process.argv[3] === '--citation-replay') {
    try {
      const target = join(process.argv[2], 'citation-replay', fingerprint);
      await mkdir(target, { recursive: true });
      await Promise.all(
        (['zh', 'en'] as const).map(async (language, i) => {
          const name = 'historical-' + language + '-sound';
          const bytes = await readFile(join(out, 'post-minor', name + '.json'), 'utf8');
          const prior = JSON.parse(bytes) as {
            version: PublishingVersion;
            final: Round;
            fingerprint: string;
          };
          const before = prior.final.readings.find((r) => r.seat === 'evidence')?.citations;
          if (!before?.length) throw Error('没有冻结的引文可复核');
          const venue = publishingCases.find((c) => c.method === 'historical')!.venue[i]!;
          const paper = await createSubmission(
            app.ctx,
            user,
            venue,
            null,
            'direct',
            prior.version.draft.title,
            '',
          );
          const after = await verifyEvidenceCitations(app.ctx, paper, prior.version, before);
          const located = after.every(
            (item) =>
              (!item.claimQuote || prior.version.draft.body.includes(item.claimQuote)) &&
              (!item.sourceQuote ||
                prior.version.draft.references[item.index]?.excerpt.includes(item.sourceQuote)) &&
              (item.verdict === 'uncertain' || Boolean(item.claimQuote && item.sourceQuote)),
          );
          if (!located) throw Error('选中句未在原稿或来源定位');
          await save(join(target, name + '.json'), {
            name,
            fingerprint,
            priorFingerprint: prior.fingerprint,
            sourceSha256: createHash('sha256').update(bytes).digest('hex'),
            version: prior.version.number,
            before,
            after,
          });
          console.log(name, before.length, after.map((a) => a.verdict).join(','));
        }),
      );
    } finally {
      await app.close();
      await db.close();
    }
    return;
  }
  if (process.argv[3] === '--chair-replay') {
    const target = join(process.argv[2], 'chair-replay', fingerprint);
    const cases = [
      {
        folder: 'paired-v5/post-minor',
        name: 'historical-zh-sound',
        kind: 'post-minor',
        expected: ['accept'],
      },
      {
        folder: 'paired-v5/post-minor',
        name: 'historical-en-sound',
        kind: 'post-minor',
        expected: ['accept'],
      },
      {
        folder: 'paired-v5',
        name: 'experimental-zh-repair',
        kind: 'original',
        expected: ['major', 'reject'],
      },
      {
        folder: 'paired-v5',
        name: 'theoretical-en-repair',
        kind: 'original',
        expected: ['major', 'reject'],
      },
      { folder: 'paired-v2', name: 'observational-en-repair', kind: 'final', expected: ['accept'] },
    ];
    const rows: { name: string; prior: string; verdict: string; meetsExpectation: boolean }[] = [];
    try {
      await mkdir(target, { recursive: true });
      async function worker() {
        for (let c = cases.shift(); c; c = cases.shift()) {
          const fixture = publishingCases.find((sample) =>
            c!.name.startsWith(sample.method + '-'),
          )!;
          const raw = await readFile(join(process.argv[2]!, c.folder, c.name + '.json'), 'utf8');
          const ref = JSON.parse(raw) as RecordData & {
            version?: PublishingVersion;
            response?: string;
          };
          const round = c.kind === 'original' ? (ref.baselineAudit ?? ref.first) : ref.final;
          if (!round) throw Error('缺少原席位评审');
          const version =
            c.kind === 'post-minor'
              ? ref.version
              : ref.versions.find((v) => v.number === round.outcome.version);
          if (!version || round.readings.some((r) => r.version !== version.number))
            throw Error('历史版本不能与原评审匹配');
          const paper = await createSubmission(
            app.ctx,
            user,
            fixture.venue[c.name.includes('-zh-') ? 0 : 1],
            null,
            'direct',
            version.draft.title,
            '',
          );
          paper.versions = [structuredClone(version)];
          paper.draft = structuredClone(version.draft);
          paper.references = version.citationChecks ?? (await checkReferences(app.ctx, paper));
          paper.response =
            c.kind === 'original' ? '' : (ref.response ?? ref.responses.at(-1)?.text ?? '');
          const outcome = await decideFrozen(
            app.ctx,
            paper,
            'replay',
            round.readings,
            c.kind === 'original' ? 'first review' : 'decision',
            paper.response,
            false,
          );
          const row = {
            name: c.name,
            prior: round.outcome.verdict,
            verdict: outcome.verdict,
            meetsExpectation: c.expected.includes(outcome.verdict),
          };
          await save(join(target, c.name + '.json'), {
            ...row,
            expected: c.expected,
            fingerprint,
            originalFingerprint: ref.fingerprint,
            sourceSha256: createHash('sha256').update(raw).digest('hex'),
            version: version.number,
            reviews: round.readings,
            outcome,
          });
          rows.push(row);
          console.log(c.name, row.prior, row.verdict, 'blockers', outcome.blockers.length);
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      await save(join(target, 'summary.json'), { fingerprint, rows });
      if (rows.some((r) => !r.meetsExpectation)) process.exitCode = 1;
    } finally {
      await app.close();
      await db.close();
    }
    return;
  }
  if (process.argv[3] === '--archive-revision') {
    try {
      await mkdir(join(out, 'post-minor'), { recursive: true });
      const archive = publishingCases.find((c) => c.method === 'historical')!;
      const rows = await Promise.all(
        (['zh', 'en'] as const).map(async (language, i) => {
          const name = 'historical-' + language + '-sound';
          const prior: RecordData = JSON.parse(await readFile(join(out, name + '.json'), 'utf8'));
          if (!prior.completed || !prior.first || !prior.final || prior.decision !== 'minor')
            throw Error('需要实际小修决定');
          const revised = reviseArchiveNote(prior.versions.at(-1)!.draft);
          const paper = await createSubmission(
            app.ctx,
            user,
            archive.venue[i]!,
            null,
            'direct',
            revised.draft.title,
            '',
          );
          paper.authors[0]!.approved = true;
          paper.versions = structuredClone(prior.versions);
          paper.responses = structuredClone(prior.responses);
          paper.reviews = structuredClone([...prior.first.readings, ...prior.final.readings]);
          paper.draft = revised.draft;
          paper.response = revised.response;
          if (
            JSON.stringify([paper.draft.references, paper.draft.supplements]) !==
            JSON.stringify([
              prior.versions[0]!.draft.references,
              prior.versions[0]!.draft.supplements,
            ])
          )
            throw Error('修回改变了原始材料');
          if (inspectDraft(paper).length || inspectDraft(paper, true).length)
            throw Error('修回稿格式不合刊例');
          paper.references = await checkReferences(app.ctx, paper);
          snapshot(paper, 'revision', new Date());
          paper.responses.push({
            version: paper.versions.at(-1)!.number,
            text: paper.response,
            at: new Date().toISOString(),
          });
          const followup = () => reviewRound(app.ctx, paper, 'post-minor', true);
          const final = await followup().catch(() => followup());
          const evidenceSeat = final.readings.find((r) => r.seat === 'evidence');
          if (
            !evidenceSeat?.citations?.length ||
            !evidenceSeat.citations.every(
              (a) =>
                paper.draft.body.includes(a.claimQuote) &&
                !!a.sourceQuote &&
                paper.draft.references[a.index]?.excerpt.includes(a.sourceQuote),
            )
          )
            throw Error('修回稿关键引文未能定位');
          const result = {
            name,
            completed: true,
            priorFingerprint: prior.fingerprint,
            fingerprint,
            priorDecision: prior.decision,
            decision: final.outcome.verdict,
            final,
            version: paper.versions.at(-1),
            response: paper.response,
          };
          await save(join(out, 'post-minor', name + '.json'), result);
          console.log(name, result.priorDecision, result.decision);
          return { name, decision: result.decision };
        }),
      );
      console.log('historical follow-up', JSON.stringify(rows));
    } finally {
      await app.close();
      await db.close();
    }
    return;
  }
  const tasks = publishingCases.flatMap((c) =>
    (['zh', 'en'] as const).flatMap((language) =>
      (['sound', 'repair', 'unready'] as const).map((condition) => ({ c, language, condition })),
    ),
  );
  // A selective verification run may retain successful previous decisions with their original fingerprint.
  // Cross-packet score comparisons always use matching engine versions for both sides.
  const baseline = process.argv[3];
  if (baseline && !/^paired-v[0-9]+$/u.test(baseline))
    throw Error('基线名称必须指向一个已完成的评测目录');
  const inherited = new Map<string, RecordData>();
  if (baseline) {
    for (const { c, language, condition } of tasks) {
      const name = [c.method, language, condition].join('-');
      try {
        const prior: RecordData = JSON.parse(
          await readFile(join(process.argv[2], baseline, name + '.json'), 'utf8'),
        );
        if (!prior.completed) continue;
        const violations = assertions([prior]).filter(
          (check) => !check.passed && check.name !== 'all-36-completed',
        );
        if (!violations.length) inherited.set(name, prior);
      } catch {
        /* Unknown or incomplete cases are evaluated. */
      }
    }
    for (const c of publishingCases.filter((c) => c.alternateRecord))
      for (const language of ['zh', 'en']) {
        const keys = ['sound', 'repair'].map((condition) =>
          [c.method, language, condition].join('-'),
        );
        const pair = keys.map((key) => inherited.get(key));
        if (
          pair.some((r) => !r) ||
          pair[0]?.fingerprint !== pair[1]?.fingerprint ||
          assertions(pair as RecordData[]).some(
            (check) => !check.passed && check.name !== 'all-36-completed',
          )
        ) {
          for (const key of keys) inherited.delete(key);
        }
      }
  }
  const records: RecordData[] = [];
  async function run(
    c: Case,
    language: Language,
    condition: Condition,
    name: string,
  ): Promise<RecordData> {
    const i = language === 'zh' ? 0 : 1;
    const s = await createSubmission(app.ctx, user, c.venue[i], null, 'direct', c.title[i], '');
    s.draft = makeDraft(c, language, condition);
    s.authors[0]!.approved = true;
    const submissionIssues = inspectDraft(s).map((issue) => issue.field + ': ' + issue.message);
    const proofIssues = inspectDraft(s, true).map((issue) => issue.field + ': ' + issue.message);
    s.references = await checkReferences(app.ctx, s);
    snapshot(s, 'submission', new Date());
    async function resumeSeat<T>(read: () => Promise<T>): Promise<T> {
      try {
        return await read();
      } catch {
        // A transient seat failure can be retried against the same snapshot and persisted seat keys.
        return await read();
      }
    }
    const initial = await resumeSeat(() => triage(app.ctx, s, s.versions[0]!));
    // Score the unmodified packet separately if screening would otherwise withhold a paired score.
    // This audit does not change the disposition, reviews or correspondence of the submission.
    const baselineAudit =
      initial.verdict !== 'send' && c.alternateRecord && condition !== 'unready'
        ? await resumeSeat(() => reviewRound(app.ctx, s, 'blind-baseline', false))
        : null;
    let rescreen: Screen | null = null,
      first: Round | null = null,
      final: Round | null = null;
    function respond(editorialReturn: boolean) {
      const editable = editorialReturn || publishingVenue(s.venue)!.kind === 'journal';
      const repaired = s.versions.length === 1 && condition === 'repair';
      const response = repaired
        ? editable
          ? c.response[i]
          : (i === 0
              ? '复核冻结的稿件后，我们提出以下更正，供程序委员会判断对原结论的影响。'
              : 'After checking the frozen submission, we propose the following correction for the committee to assess its impact on the original claim. ') +
            c.correction[i]
        : condition === 'unready'
          ? i === 0
            ? '目前没有已完成的研究。'
            : 'We have no completed study.'
          : (i === 0
              ? '关于材料的范围和复核过程，正文给出以下依据：'
              : 'The manuscript gives the following basis for the scope and verification of the record: ') +
            auditNote(c, language);
      if (editable && repaired) s.draft = makeDraft(c, language, condition, true);
      else if (editable && condition !== 'unready' && !s.draft.body.endsWith(c.locator + '.'))
        s.draft.body +=
          '\n\n' +
          (i === 0 ? '复核所用的原记录为 ' : 'The source used for cross-checking is ') +
          c.locator +
          '.';
      if (editable) snapshot(s, 'revision', new Date());
      s.response = response;
      s.responses.push({
        version: s.versions.at(-1)!.number,
        text: response,
        at: new Date().toISOString(),
      });
    }
    if (initial.verdict === 'revision') {
      respond(true);
      rescreen = await resumeSeat(() => triage(app.ctx, s, s.versions.at(-1)!));
    }
    if ((rescreen ?? initial).verdict === 'send') {
      first = await resumeSeat(() => reviewRound(app.ctx, s, 'first', false));
      s.reviews.push(...first.readings);
      respond(false);
      final = await resumeSeat(() => reviewRound(app.ctx, s, 'final', true));
    }
    return {
      name,
      method: c.method,
      language,
      condition,
      baselineAudit,
      initial,
      rescreen,
      first,
      final,
      decision: final?.outcome.verdict ?? (rescreen ?? initial).verdict,
      versions: s.versions,
      responses: s.responses,
      submissionIssues,
      proofIssues,
      fingerprint,
      completed: true,
    };
  }
  async function worker() {
    for (let job = tasks.shift(); job; job = tasks.shift()) {
      const { c, language, condition } = job;
      const name = [c.method, language, condition].join('-');
      const dest = join(out, name + '.json');
      const prior = inherited.get(name);
      if (prior) {
        await save(dest, prior);
        records.push(prior);
        continue;
      }
      try {
        const cached = JSON.parse(await readFile(dest, 'utf8')) as RecordData;
        if (cached.completed && cached.fingerprint === fingerprint) {
          records.push(cached);
          continue;
        }
      } catch {
        /* Missing or interrupted case. */
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const record = await run(c, language, condition, name);
          await save(dest, record);
          records.push(record);
          console.log(name, record.initial.verdict, record.decision);
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : '';
          // Preserve actionable validator categories without logging raw model/provider payloads.
          const editorialErrors = [
            '缺少关键引文核对',
            '引文依据无法在来源和正文定位',
            '该意见引用了错误的稿件版本',
            '评审引文无法在当前稿件定位',
            '决定函的版本有误',
          ];
          const marker = [
            'citation.claimQuote',
            'citation.sourceQuote',
            'finding.quote',
            'Unknown reference index',
            'duplicate key value',
            'Failed query',
            '大模型账户余额不足',
            '大模型调用太频繁',
            '大模型暂时不可用',
            'fetch failed',
            'timeout',
          ].find((prefix) => message.toLowerCase().includes(prefix.toLowerCase()));
          const kind =
            marker ??
            (editorialErrors.includes(message)
              ? message
              : error instanceof ZodError
                ? error.issues.map((issue) => issue.path.join('.') + '=' + issue.code).join(',')
                : error instanceof Error
                  ? error.name
                  : 'Error');
          console.log(name, 'attempt', attempt + 1, kind);
          if (attempt === 0) continue;
          await save(dest, { name, completed: false, error: kind, fingerprint });
          console.log(name, kind);
        }
      }
    }
  }
  try {
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    await app.close();
    await db.close();
  }
  records.sort((a, b) => a.name.localeCompare(b.name));
  const checks = assertions(records);
  const failed = checks.filter((c) => !c.passed);
  await save(join(out, 'summary.json'), {
    fingerprint,
    completed: records.length,
    checks,
    failed,
    baseline: baseline ?? null,
    inherited: [...inherited.keys()].sort(),
    decisions: records.map(({ name, decision, fingerprint: caseFingerprint }) => ({
      name,
      decision,
      fingerprint: caseFingerprint,
    })),
  });
  console.log('completed', records.length, 'of 36; failed assertions', failed.length);
  if (failed.length) process.exitCode = 1;
}
main().catch((error) => {
  console.error('测评未完成', error instanceof Error ? error.name : 'error');
  process.exitCode = 1;
});
