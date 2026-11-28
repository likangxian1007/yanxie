import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, eq, gt, sql } from 'drizzle-orm';
import {
  ApiError,
  publishingVenue,
  publishingVenueBatch,
  publishingVenueProfile,
  publishingVenueProfiles,
  publishingVenueWindow,
  publishableFileRole,
  type PublishedArticle,
  type PublishingAction,
  type PublishingAuthorInput,
  type PublishingDraft,
  type PublishingEditorial,
  type PublishingFileEntry,
  type PublishingPacket,
  type PublishingVenueData,
  type PublishingVenueProfile,
  type PublishingSubmission,
  type User,
  type CitationCheck,
} from '@srh/shared';
import type { AppContext } from '../../context';
import type { Db } from '../../db/client';
import {
  manuscripts,
  pressArticles,
  pressInvites,
  pressJobs,
  pressSequences,
} from '../../db/schema';
import { containsByline, inspectDraft } from './preflight';
import { requireReviewPacket } from './publication-files';

export const DAY = 86400000;
export const missing = () => new ApiError('not_found', '未找到这篇稿件');
export const invalid = (msg: string) => new ApiError('validation_failed', msg);
const conflict = (msg: string) => new ApiError('conflict', msg);
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export const contact = (s: PublishingSubmission) => s.authors.find((a) => a.contact)!;
export function participant(s: PublishingSubmission, userId: string) {
  return [...s.authors, ...(s.pendingAuthors ?? [])].some((a) => a.userId === userId);
}
export function requireContact(s: PublishingSubmission, id: string) {
  if (contact(s).userId !== id) throw new ApiError('forbidden', '请由本稿的投稿联系人操作');
}
export async function getSubmission(db: Db, id: string, userId: string) {
  const [row] = await db.select().from(manuscripts).where(eq(manuscripts.id, id));
  if (!row || !participant(row.state, userId)) throw missing();
  return row.state;
}
export async function mutate(
  db: Db,
  id: string,
  userId: string | null,
  base: number | null,
  fn: (s: PublishingSubmission, tx: Db) => Promise<void> | void,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(manuscripts).where(eq(manuscripts.id, id)).for('update');
    if (!row || (userId !== null && !participant(row.state, userId))) throw missing();
    const s = row.state;
    if (base !== null && base !== s.revision)
      throw new ApiError('version_conflict', '稿件已更新，请重新载入。', { revision: s.revision });
    await fn(s, tx);
    s.revision++;
    await tx.update(manuscripts).set({ state: s }).where(eq(manuscripts.id, id));
    return s;
  });
}
function initializeVenue(s: PublishingSubmission, profile: PublishingVenueProfile, track?: string) {
  const selected = track ?? profile.tracks[0]!.id;
  if (!profile.tracks.some((option) => option.id === selected))
    throw invalid('所选稿型不适用于本刊会。');
  const editorial: PublishingEditorial = {
    contract: '2',
    ruleVersion: profile.ruleVersion,
    ...(selected === 'registered-report' ? { rrStage: 1 } : {}),
    comments: [],
    reviewUpdates: [],
    metaReviews: [],
  };
  s.venue = profile.id;
  s.editorial = editorial;
  s.draft.venueData = { track: selected, anonymity: profile.anonymity[0]!.id, fields: {} };
  if (profile.language !== 'both') s.draft.language = profile.language;
  s.mode = profile.id === 'token-gesture' ? 'rolling' : 'direct';
  s.presentation =
    profile.kind === 'forum' ? 'poster' : profile.kind === 'conference' ? 'full-paper' : 'article';
  s.abstractRegistered = false;
  delete s.registeredAbstract;
  s.references = [];
}

export function adoptVenue(s: PublishingSubmission, userId: string) {
  requireContact(s, userId);
  if (s.stage !== 'draft' || s.versions.length || s.manuscriptNumber || s.editorial)
    throw conflict('只有尚未正式投稿的历史草稿可以采纳新刊会规则。');
  const profile = publishingVenueProfiles.find((candidate) => candidate.legacyId === s.venue);
  if (!profile) throw invalid('该刊会暂无新投稿规则。');
  const entries: PublishingFileEntry[] = [];
  if (s.draft.mainFile) entries.push({ role: 'main', asset: s.draft.mainFile, publish: false });
  for (const entry of s.draft.supplements) {
    if (entry.file) entries.push({ role: 'supplement', asset: entry.file, publish: entry.publish });
    delete entry.file;
  }
  delete s.draft.mainFile;
  initializeVenue(s, profile);
  s.files = { entries };
}

interface SubmissionStart {
  canonical: true;
  tx?: Db;
  intakeFingerprint?: string;
  track?: string;
  manuscriptId?: string;
  initialDraft?: Partial<
    Pick<PublishingDraft, 'abstract' | 'language'> &
      Pick<PublishingVenueData, 'fields' | 'anonymity' | 'program'>
  >;
  initialFiles?: PublishingFileEntry[];
}

export async function createSubmission(
  ctx: AppContext,
  user: User,
  venueId: string,
  projectId: string | null,
  mode: 'direct' | 'rolling',
  title: string,
  body: string,
  options?: SubmissionStart,
) {
  const venue = publishingVenue(venueId);
  const profile = publishingVenueProfile(venueId);
  if (!venue || !!profile !== !!options?.canonical) throw invalid('请从该刊会的投稿入口交入材料。');
  if (mode === 'rolling' && venue.kind !== 'conference')
    throw invalid('滚动评审仅接收全文会议稿件。');
  const id = options?.manuscriptId ?? venue.code + '-' + randomUUID();
  const s: PublishingSubmission = {
    id,
    ...(options?.intakeFingerprint ? { intakeFingerprint: options.intakeFingerprint } : {}),
    venue: venueId,
    projectId,
    mode,
    revision: 1,
    stage: 'draft',
    dueAt: null,
    abstractRegistered: false,
    draft: {
      title,
      body: body || (profile ? '' : venue.template),
      abstract: '',
      language: venue.language === 'en' ? 'en' : 'zh',
      methods: ['observational'],
      references: [],
      supplements: [],
      poster: '',
    },
    authors: [
      {
        email: user.email.toLowerCase(),
        name: user.name,
        userId: user.id,
        contact: true,
        corresponding: true,
        equalFirst: false,
        roles: [],
        affiliations: [],
        approved: false,
        proofApproved: false,
      },
    ],
    pendingAuthors: null,
    rosterApprovals: [],
    versions: [],
    reviews: [],
    letters: [],
    references: [],
    response: '',
    responses: [],
    presentation:
      venue.kind === 'conference' ? 'full-paper' : venue.kind === 'forum' ? 'poster' : 'article',
  };
  if (profile) {
    initializeVenue(s, profile, options?.track);
    const initial = options?.initialDraft;
    if (initial) {
      if (initial.language && profile.language !== 'both' && initial.language !== profile.language)
        throw invalid('请选择本刊会接受的投稿语言。');
      const venueData = s.draft.venueData!;
      saveDraft(s, {
        ...s.draft,
        abstract: initial.abstract ?? s.draft.abstract,
        language: initial.language ?? s.draft.language,
        venueData: {
          ...venueData,
          fields: initial.fields ?? venueData.fields,
          anonymity: initial.anonymity ?? venueData.anonymity,
          ...(initial.program ? { program: initial.program } : {}),
        },
      });
    }
    s.files = { entries: structuredClone(options?.initialFiles ?? []) };
  }
  await (options?.tx ?? ctx.db.db).insert(manuscripts).values({ id, projectId, state: s });
  return s;
}
export function saveDraft(s: PublishingSubmission, draft: PublishingDraft) {
  const editable = ['draft', 'revision', 'accepted', 'proof', 'in_principle'];
  if (s.stage === 'response' && publishingVenue(s.venue)!.kind === 'journal')
    editable.push('response');
  if (!editable.includes(s.stage)) throw conflict('当前阶段已锁定稿件。');
  if (s.editorial) {
    const profile = publishingVenueProfile(s.venue, s.editorial?.ruleVersion)!;
    const data = draft.venueData;
    const previous = s.draft.venueData;
    if (
      !data ||
      !profile.tracks.some((track) => track.id === data.track) ||
      !profile.anonymity.some((choice) => choice.id === data.anonymity) ||
      Object.keys(data.fields).some((key) => !profile.fields.some((field) => field.id === key)) ||
      (profile.kind !== 'forum' && data.program)
    )
      throw invalid('请选择本刊会接受的稿型、匿名方式与材料字段。');
    if (
      s.versions.length &&
      (data.track !== previous?.track || data.anonymity !== previous?.anonymity)
    )
      throw conflict('首次正式送审已锁定稿型及匿名方式。');
    if (draft.mainFile || draft.supplements.some((entry) => entry.file))
      throw invalid('请通过本刊会的文件入口更新上传材料。');
    if (isDeepStrictEqual(s.draft, draft)) return;
    if (s.files) delete s.files.packet;
    if (data.track === 'registered-report') s.editorial.rrStage ??= 1;
    else delete s.editorial.rrStage;
    if (profile.kind === 'forum') s.presentation = data.track === 'session' ? 'talk' : 'poster';
  } else if (draft.venueData) throw invalid('请先采纳新刊会规则。');
  s.draft = draft;
  s.references = [];
  if (s.stage === 'proof') s.stage = 'accepted';
  s.authors.forEach((a) => {
    a.proofApproved = false;
  });
}
export async function enqueue(
  db: Db,
  s: PublishingSubmission,
  kind: typeof pressJobs.$inferSelect.kind,
  due: Date,
  payload: Record<string, string>,
  key: string,
) {
  await db
    .insert(pressJobs)
    .values({ id: s.id + ':' + key, manuscriptId: s.id, kind, payload, dueAt: due })
    .onConflictDoNothing();
}
export async function schedule(
  db: Db,
  s: PublishingSubmission,
  kind: 'screen' | 'review' | 'decide',
  due: Date,
) {
  s.dueAt = due.toISOString();
  await enqueue(
    db,
    s,
    kind,
    due,
    { stage: s.stage, version: String(s.versions.at(-1)!.number) },
    kind + ':' + s.revision,
  );
}
export function publicationOffice(s: PublishingSubmission) {
  const venue = publishingVenue(s.venue)!;
  const en = s.draft.language === 'en';
  if (venue.kind === 'journal')
    return en ? 'Editorial Office, ' + venue.name : '《' + venue.name + '》编辑部';
  return [venue.name, s.editorial?.batchId, en ? 'Program Committee' : '程序委员会']
    .filter(Boolean)
    .join(' · ');
}

export async function letter(
  db: Db,
  s: PublishingSubmission,
  subject: string,
  body: string,
  now: Date,
  suggestedVenue?: string,
) {
  const id = randomUUID();
  const signature = publicationOffice(s);
  s.letters.push({
    id,
    signature,
    ...(suggestedVenue ? { suggestedVenue } : {}),
    subject,
    body,
    createdAt: now.toISOString(),
    version: s.versions.at(-1)?.number ?? 0,
  });
  for (const a of s.authors) {
    await enqueue(
      db,
      s,
      'mail',
      now,
      { to: a.email, subject, body, signature, letterId: id },
      'letter:' + id + ':' + a.userId,
    );
  }
}
export function snapshot(
  s: PublishingSubmission,
  kind: 'submission' | 'revision' | 'proof',
  now: Date,
  packet?: PublishingPacket,
) {
  const draft = structuredClone(s.draft);
  if (packet) draft.body = packet.text;
  s.versions.push({
    number: s.versions.length + 1,
    kind,
    citationChecks: structuredClone(s.references),
    draft,
    ...(packet
      ? { packet: structuredClone(packet), fileEntries: structuredClone(s.files!.entries) }
      : {}),
    ...(s.editorial
      ? {
          editorial: {
            ruleVersion: s.editorial.ruleVersion,
            rrStage: s.editorial.rrStage,
            batchId: s.editorial.batchId,
          },
        }
      : {}),
    authors: s.authors.map((a) => ({
      email: a.email,
      name: a.name,
      roles: a.roles,
      contact: a.contact,
      affiliations: a.affiliations,
      corresponding: a.corresponding,
      equalFirst: a.equalFirst,
    })),
    createdAt: now.toISOString(),
  });
}
function establishRoster(s: PublishingSubmission) {
  if (!s.pendingAuthors) return;
  const ids = new Set([...s.authors, ...s.pendingAuthors].map((a) => a.userId));
  if ([...ids].every((id) => id !== null && s.rosterApprovals.includes(id))) {
    (s.authorHistory ??= []).push({
      at: new Date().toISOString(),
      before: s.authors.map((a) => a.email),
      after: s.pendingAuthors.map((a) => a.email),
      confirmations: [...s.rosterApprovals],
    });
    s.authors = s.pendingAuthors.map((a) => ({ ...a, approved: true, proofApproved: false }));
    s.pendingAuthors = null;
    s.rosterApprovals = [];
  }
}
export async function proposeAuthors(
  db: Db,
  s: PublishingSubmission,
  uid: string,
  authors: PublishingAuthorInput[],
  now: Date,
) {
  requireContact(s, uid);
  if (
    !['draft', 'revision', 'response', 'accepted', 'proof', 'in_principle'].includes(s.stage) ||
    (s.venue === 'token-gesture' && s.stage === 'response')
  )
    throw conflict('当前阶段不可更改署名。');
  if (
    authors.filter((a) => a.contact).length !== 1 ||
    !authors.find((a) => a.contact)?.corresponding ||
    new Set(authors.map((a) => a.email)).size !== authors.length
  )
    throw invalid('须有唯一的通讯联系人，每位作者只出现一次。');
  await db.delete(pressInvites).where(eq(pressInvites.manuscriptId, s.id));
  if (s.editorial && s.files) delete s.files.packet;
  s.pendingAuthors = authors.map((a) => ({
    ...a,
    userId: s.authors.find((old) => old.email === a.email)?.userId ?? null,
    approved: false,
    proofApproved: false,
  }));
  s.rosterApprovals = [uid];
  if (s.stage === 'proof') s.stage = 'accepted';
  for (const a of s.pendingAuthors.filter((a) => !a.userId)) {
    const token = randomBytes(32).toString('base64url');
    await db.insert(pressInvites).values({
      digest: digest(token),
      email: a.email,
      manuscriptId: s.id,
      expiresAt: new Date(now.getTime() + 7 * DAY),
    });
    await enqueue(
      db,
      s,
      'mail',
      now,
      {
        to: a.email,
        subject: '研协 · 合著邀请 / Co-author invitation',
        body: s.draft.title,
        path: '/publishing/invitations/' + token,
      },
      'invite:' + digest(token),
    );
  }
  establishRoster(s);
}
export async function acceptInvite(ctx: AppContext, user: User, token: string, now: Date) {
  const hash = digest(token),
    db = ctx.db.db;
  const [invite] = await db
    .select()
    .from(pressInvites)
    .where(and(eq(pressInvites.digest, hash), gt(pressInvites.expiresAt, now)));
  if (!invite || invite.email !== user.email.toLowerCase())
    throw new ApiError('not_found', '邀请已失效或登录邮箱与邀请不符。');
  return mutate(db, invite.manuscriptId, null, null, async (s, tx) => {
    const [claimed] = await tx
      .delete(pressInvites)
      .where(and(eq(pressInvites.digest, hash), gt(pressInvites.expiresAt, now)))
      .returning();
    const a = s.pendingAuthors?.find((a) => a.email === invite.email);
    if (!claimed || !a) throw invalid('邀请已更新，请使用最新邮件。');
    a.userId = user.id;
  });
}
export function projection(s: PublishingSubmission, now: Date): PublishedArticle {
  const proof = s.versions.at(-1)!;
  const d = proof.draft;
  const batch = publishingVenueBatch(s.venue, s.editorial?.batchId);
  const data = d.venueData;
  const meetingProgram = batch
    ? {
        batchId: batch.id,
        label: batch.label,
        timeZone: batch.timeZone,
        meetingAt: batch.meetingAt,
        ...(s.venue === 'street-history'
          ? data?.track === 'session'
            ? {
                organizer: data.program?.organizer,
                chair: data.program?.chair,
                presentations: data.program?.presentations,
                sessionTitle: d.title,
              }
            : { presenter: data?.program?.presenter }
          : {}),
        format:
          data?.track === 'session'
            ? ('session' as const)
            : s.presentation === 'poster'
              ? ('poster' as const)
              : ('talk' as const),
      }
    : undefined;
  const articleFile = proof.packet?.pdf ?? d.mainFile;
  const publishedFiles = (proof.fileEntries ?? []).filter(
    (entry) => entry.publish && publishableFileRole(entry.role),
  );
  return {
    id: s.id,
    ...(s.manuscriptNumber ? { manuscriptNumber: s.manuscriptNumber } : {}),
    venue: s.venue,
    ...(articleFile ? { mainFile: articleFile } : {}),
    ...(meetingProgram ? { program: meetingProgram } : {}),
    title: d.title,
    abstract:
      s.venue === 'street-history' ? (data?.fields.publicAbstract ?? d.abstract) : d.abstract,
    ...(d.secondaryAbstract ? { secondaryAbstract: d.secondaryAbstract } : {}),
    body: s.venue === 'street-history' ? (data?.fields.publicAbstract ?? '') : d.body,
    methods: d.methods,
    authors: proof.authors.map((a) => ({
      name: a.name,
      roles: a.roles,
      affiliations: a.affiliations,
      corresponding: a.corresponding,
      equalFirst: a.equalFirst,
    })),
    poster: !s.editorial || s.presentation === 'poster' ? d.poster : '',
    references:
      s.venue === 'street-history'
        ? []
        : d.references.map((r) => ({
            title: r.title,
            authors: r.authors,
            year: r.year,
            doi: r.doi,
            locator: r.locator,
          })),
    supplements: s.editorial
      ? publishedFiles.map((entry) => ({
          title: entry.asset.name,
          text: '',
          file: entry.asset,
          role: entry.role,
        }))
      : d.supplements
          .filter((a) => a.publish)
          .map((a) => ({ title: a.title, text: a.text, ...(a.file ? { file: a.file } : {}) })),
    presentation: s.presentation,
    publishedAt: now.toISOString(),
    issue:
      batch?.label ??
      (publishingVenue(s.venue)!.kind === 'journal'
        ? now.getUTCFullYear() + ' · ' + (now.getUTCMonth() + 1)
        : String(now.getUTCFullYear())),
  };
}

interface EditorialActionInput {
  seat?: string;
  reviewedVersion?: number;
  batchId?: string;
}

async function applyEditorialAction(
  db: Db,
  s: PublishingSubmission,
  action: PublishingAction,
  text: string,
  now: Date,
  input: EditorialActionInput,
) {
  const editorial = s.editorial!;
  const token = s.venue === 'token-gesture';
  const batch = publishingVenueBatch(s.venue, editorial.batchId);
  const instant = now.toISOString();
  if (action === 'register-abstract') throw invalid('本刊会随正式投稿收取摘要。');
  if (action === 'official-comment' || action === 'close-response') {
    if (!token || !batch?.responseDueAt || s.stage !== 'response')
      throw conflict('当前稿件未开放会议正式回应。');
    if (instant >= batch.responseDueAt) throw conflict('本轮正式回应窗口已关闭。');
    const version = s.versions.at(-1)!.number;
    if (action === 'official-comment') {
      if (containsByline(text, s.authors)) throw invalid('正式评论须保持匿名。');
      const seat = input.seat;
      if (!seat || !text || !s.reviews.some((r) => r.version === version && r.seat === seat))
        throw invalid('请选择当前版本的一席评审，并填写正式评论。');
      if (
        editorial.comments.filter((comment) => comment.version === version && comment.seat === seat)
          .length >= 2
      )
        throw conflict('同一评审下最多提交两条正式评论。');
      editorial.comments.push({ version, seat, text, createdAt: instant });
    } else {
      s.stage = 'reassessing';
      await schedule(db, s, 'decide', new Date(now.getTime() + DAY));
    }
    return true;
  }
  if (action === 'commit') {
    if (!token || s.stage !== 'rolling_ready' || !batch?.commitOpensAt || !batch.commitDueAt)
      throw conflict('当前稿件尚无可送会裁决的滚动评审结果。');
    if (instant < batch.commitOpensAt || instant >= batch.commitDueAt)
      throw conflict('本轮送会裁决窗口尚未开放或已关闭，请按日历参加下一轮。');
    if (input.reviewedVersion !== editorial.reviewedVersion || input.batchId !== batch.id)
      throw invalid('请确认要送会裁决的已评版本和所属轮次。');
    editorial.committedVersion = input.reviewedVersion;
    s.stage = 'reassessing';
    const due = new Date(now.getTime() + DAY);
    s.dueAt = due.toISOString();
    await enqueue(
      db,
      s,
      'decide',
      due,
      { stage: s.stage, version: String(editorial.committedVersion), commit: 'yes' },
      'commit:' + s.revision,
    );
    await letter(
      db,
      s,
      'Conference commitment receipt',
      'The program committee has received version ' +
        editorial.committedVersion +
        ' of ' +
        s.manuscriptNumber +
        ' for ' +
        batch.id +
        '. The reviewed manuscript and meta-review are on record. A decision is expected by ' +
        due.toISOString() +
        '.',
      now,
    );
    return true;
  }
  if (action === 'respond' && publishingVenue(s.venue)!.kind !== 'journal')
    throw invalid(token ? '请针对评审逐席提交正式评论。' : '程序委员会直接评议本届提案。');
  if (action === 'prepare-proof' && batch && instant >= batch.finalDueAt)
    throw conflict('本届校样提交截止时间已过。');
  return false;
}

export async function applyAction(
  db: Db,
  s: PublishingSubmission,
  user: User,
  action: PublishingAction,
  text: string,
  checks: CitationCheck[],
  now: Date,
  newEvidence = '',
  editorialInput: EditorialActionInput = {},
) {
  const author = s.authors.find((a) => a.userId === user.id);
  if (action === 'approve-change') {
    if (!s.pendingAuthors) throw conflict('没有待确认的署名调整。');
    if (!s.rosterApprovals.includes(user.id)) s.rosterApprovals.push(user.id);
    establishRoster(s);
    return;
  }
  if (!author) throw missing();
  if (action === 'approve-roster') {
    if (!['draft', 'revision', 'in_principle'].includes(s.stage) || s.pendingAuthors)
      throw conflict('请先确认新的署名。');
    author.approved = true;
    return;
  }
  if (action === 'approve-proof') {
    if (s.stage !== 'proof' || s.pendingAuthors) throw conflict('请等待可确认的校样。');
    const batch = publishingVenueBatch(s.venue, s.editorial?.batchId);
    if (batch && now.toISOString() >= batch.finalDueAt)
      throw conflict('本届校样确认截止时间已过。');
    author.proofApproved = true;
    return;
  }
  requireContact(s, user.id);
  if (s.editorial && (await applyEditorialAction(db, s, action, text, now, editorialInput))) return;
  if (!s.editorial && (action === 'official-comment' || action === 'close-response'))
    throw invalid('历史稿件继续使用原作者答复流程。');
  if (action === 'cancel-change') {
    s.pendingAuthors = null;
    s.rosterApprovals = [];
    await db.delete(pressInvites).where(eq(pressInvites.manuscriptId, s.id));
    return;
  }
  if (action === 'withdraw') {
    if (s.stage === 'withdrawn') return;
    await db.delete(pressArticles).where(eq(pressArticles.id, s.id));
    s.stage = 'withdrawn';
    s.dueAt = null;
    return;
  }
  if (action === 'resubmit') {
    if (
      !['withdrawn', 'rejected', 'transfer_offered'].includes(s.stage) &&
      !(s.editorial && s.stage === 'rolling_ready')
    )
      throw conflict('当前阶段无法开启新一轮投稿。');
    if (s.editorial) {
      delete s.editorial.batchId;
      delete s.editorial.reviewedVersion;
      delete s.editorial.committedVersion;
      delete s.editorial.acceptedVersion;
    }
    s.stage = 'draft';
    s.response = '';
    s.abstractRegistered = false;
    delete s.registeredAbstract;
    s.authors.forEach((a) => {
      a.approved = false;
      a.proofApproved = false;
    });
    return;
  }
  if (action === 'register-abstract') {
    if (
      s.stage !== 'draft' ||
      !s.draft.title.trim() ||
      !s.draft.abstract.trim() ||
      publishingVenue(s.venue)!.kind !== 'conference'
    )
      throw invalid('请先填写会议标题和摘要。');
    s.abstractRegistered = true;
    s.registeredAbstract = {
      title: s.draft.title,
      text: s.draft.abstract,
      registeredAt: now.toISOString(),
    };
    return;
  }
  if (action === 'commit') {
    if (s.stage !== 'rolling_ready') throw conflict('当前稿件尚未取得滚动评审结果。');
    s.stage = 'reassessing';
    const due = new Date(now.getTime() + DAY);
    s.dueAt = due.toISOString();
    await enqueue(
      db,
      s,
      'decide',
      due,
      { stage: s.stage, version: String(s.versions.at(-1)!.number), commit: 'yes' },
      'commit:' + s.revision,
    );
    return;
  }
  if (action === 'submit' || action === 'prepare-proof' || action === 'respond') {
    const venue = publishingVenue(s.venue)!;
    const journal = venue.kind === 'journal';
    const enteringStage2 = s.stage === 'in_principle' && s.editorial?.acceptedProtocolVersion;
    if (
      (action === 'submit' && !['draft', 'revision'].includes(s.stage) && !enteringStage2) ||
      (action === 'prepare-proof' && s.stage !== 'accepted') ||
      (action === 'respond' && s.stage !== 'response')
    )
      throw conflict('稿件阶段已变化，请刷新。');
    if (action === 'respond' && !text.trim()) throw invalid('请填写给编辑部的逐点答复。');
    if (
      action === 'respond' &&
      s.draft.venueData?.anonymity === 'double' &&
      containsByline(text + '\n' + newEvidence, s.authors)
    )
      throw invalid('请从回复和补充证据说明中移除作者署名或邮箱。');
    if (s.pendingAuthors) throw conflict('请先确认作者名单。');
    let packet: PublishingPacket | undefined;
    if (action !== 'respond' || journal) {
      const errors = inspectDraft(s, action === 'prepare-proof').filter((a) => a.level === 'error');
      if (checks.some((c) => c.metadata === 'mismatch'))
        errors.push({ field: 'references', level: 'error', message: 'DOI 和书目信息不一致。' });
      if (errors.length)
        throw new ApiError('validation_failed', errors[0]!.message, { issues: errors });
      if (s.editorial) packet = requireReviewPacket(s);
      s.references = checks;
    }
    if (action === 'prepare-proof') {
      snapshot(s, 'proof', now, packet);
      s.stage = 'proof';
      s.authors.forEach((a) => {
        a.proofApproved = false;
      });
      return;
    }
    if (action === 'respond') {
      if (journal) snapshot(s, 'revision', now, packet);
      s.response = text;
      s.responses.push({
        version: s.versions.at(-1)!.number,
        text,
        ...(newEvidence ? { newEvidence } : {}),
        at: now.toISOString(),
      });
      s.stage = 'reassessing';
      await schedule(db, s, 'decide', new Date(now.getTime() + DAY));
      return;
    }
    if (!s.editorial && venue.kind === 'conference' && !s.abstractRegistered)
      throw invalid('请先登记会议摘要。');
    if (s.editorial && !journal) {
      const { current, next } = publishingVenueWindow(s.venue, now);
      if (!current) throw conflict('本期投稿窗口已结束。下一期开放时间：' + next?.opensAt);
      const prior = s.versions.find((version) => version.editorial?.batchId === current.id);
      if (
        prior &&
        (s.stage !== 'revision' || s.reviews.some((review) => review.version >= prior.number))
      )
        throw conflict('本稿已经参加该轮，请选择下一开放轮次。');
      s.editorial.batchId = current.id;
    }
    if (s.editorial && enteringStage2) s.editorial.rrStage = 2;
    const revision = s.stage === 'revision';
    if (revision && !text.trim()) throw invalid('请附上本次修订说明。');
    if (!s.manuscriptNumber) {
      const key = venue.code + '-' + now.getUTCFullYear();
      const [sequence] = await db
        .insert(pressSequences)
        .values({ key, last: 1 })
        .onConflictDoUpdate({
          target: pressSequences.key,
          set: { last: sql`${pressSequences.last} + 1` },
        })
        .returning({ last: pressSequences.last });
      s.manuscriptNumber = key + '-' + String(sequence!.last).padStart(4, '0');
    }
    snapshot(s, revision ? 'revision' : 'submission', now, packet);
    s.response = revision ? text : '';
    if (revision && text)
      s.responses.push({ version: s.versions.length, text, at: now.toISOString() });
    const lastSubmission = [...s.versions].reverse().find((v) => v.kind === 'submission')!.number;
    const peerRevision = revision && journal && s.reviews.some((r) => r.version >= lastSubmission);
    s.stage = peerRevision ? 'reassessing' : 'screening';
    await schedule(
      db,
      s,
      peerRevision ? 'decide' : 'screen',
      new Date(now.getTime() + (peerRevision ? DAY : 0)),
    );
    const en = s.draft.language === 'en';
    const forum = venue.kind === 'forum';
    let subject = en ? 'Submission received' : '投稿回执';
    let receipt = en ? 'Your manuscript has been received.' : '编辑部已收到您的稿件。';
    if (s.editorial && forum) {
      subject = en ? 'Proposal received' : '提案收讫';
      receipt = en
        ? 'The program committee has received your proposal.'
        : '程序委员会已收到您的' +
          (s.draft.venueData?.track === 'poster' ? '个人海报' : '专题') +
          '提案。';
    } else if (s.editorial && venue.kind === 'conference') {
      subject = 'Rolling review submission received';
      receipt =
        'Your paper and abstract have been received for the ' +
        s.editorial.batchId +
        ' review round.';
    } else if (s.editorial && revision) {
      subject = en ? 'Revised manuscript received' : '修回稿收讫';
      receipt = en
        ? 'The editorial office has received your revised manuscript.'
        : '编辑部已收到您的修回稿。';
    }
    await letter(
      db,
      s,
      subject,
      receipt + (en ? ' Reference: ' : forum ? ' 提案编号 ' : ' 稿号 ') + s.manuscriptNumber,
      now,
    );
    return;
  }
  if (action === 'publish') {
    if (s.stage !== 'proof' || s.pendingAuthors || !s.authors.every((a) => a.proofApproved))
      throw conflict('全体作者须确认同一版校样。');
    const article = projection(s, now);
    await db.insert(pressArticles).values({ id: s.id, venue: s.venue, article });
    s.stage = 'published';
    s.dueAt = null;
  }
}
