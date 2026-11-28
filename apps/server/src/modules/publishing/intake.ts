import { createHash, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ApiError,
  PublishingIntakeInput,
  publishingVenueProfile,
  type PublishingVenueProfile,
  type PublishingFileEntry,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { manuscripts } from '../../db/schema';
import { parse } from '../../lib/http';
import { requireInteractiveUser, requireProject } from '../auth/guard';
import { requireResource } from '../sharing/service';
import { storeAsset } from './assets';
import { importDocumentSource } from './import-document';
import { canonicalPublishingData, validateSource } from './publication-files';
import { createSubmission, invalid, missing, participant } from './service';

const maxBytes = 12 * 1024 * 1024;
type Original = { name: string; bytes: Buffer };
const characters = (value?: string) => Array.from(value ?? '').length;
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

async function readIntake(
  req: FastifyRequest,
): Promise<{ metadata: PublishingIntakeInput; file?: Original }> {
  if (!req.isMultipart()) return { metadata: parse(PublishingIntakeInput, req.body) };
  let metadata: unknown;
  let file: Original | undefined;
  const parts = req.parts({
    limits: { fileSize: maxBytes, fieldSize: 180 * 1024, fields: 1, files: 1, parts: 2 },
  });
  for await (const part of parts) {
    if (part.type === 'file' && part.fieldname === 'file' && !file) {
      file = { name: part.filename, bytes: await part.toBuffer() };
    } else if (
      part.type === 'field' &&
      part.fieldname === 'metadata' &&
      metadata === undefined &&
      typeof part.value === 'string' &&
      !part.valueTruncated
    ) {
      try {
        metadata = JSON.parse(part.value);
      } catch {
        throw invalid('投稿信息格式无效。');
      }
    } else {
      throw invalid('请随投稿信息提交一份主稿原件。');
    }
  }
  return { metadata: parse(PublishingIntakeInput, metadata), file };
}

function checkIntake(
  profile: PublishingVenueProfile,
  input: PublishingIntakeInput,
  file?: Original,
) {
  const { track, starting, docId, projectId } = input;
  if (!profile.tracks.some((item) => item.id === track)) throw invalid('本刊会不接收该稿型。');
  if (docId && !projectId) throw invalid('请选择原文档所在的课题。');
  if (starting?.anonymity && !profile.anonymity.some((a) => a.id === starting.anonymity))
    throw invalid('请选择本刊会接受的匿名方式。');
  if (starting?.language && profile.language !== 'both' && starting.language !== profile.language)
    throw invalid('请选择本刊会接受的投稿语言。');
  if (
    Object.keys(starting?.fields ?? {}).some(
      (id) =>
        !profile.fields.some(
          (f) =>
            f.id === id &&
            (!f.tracks || f.tracks.includes(track)) &&
            (!f.phase || f.phase === 'stage1') &&
            (!f.anonymity || f.anonymity === (starting?.anonymity ?? profile.anonymity[0]?.id)),
        ),
    )
  )
    throw invalid('首投表单含有不适用于当前稿型的栏目。');
  if (profile.kind !== 'forum') {
    if (starting?.program) throw invalid('场次安排只用于年会提案。');
    if (Boolean(file) === Boolean(docId)) throw invalid('请选择一份主稿原件或一份课题文档。');
    return;
  }
  if (file) throw invalid('请填写专题或海报提案，补充文件在下一步上传。');
  const f = starting?.fields;
  if (Math.max(characters(starting?.abstract), characters(f?.publicAbstract)) < 30)
    throw invalid('请填写至少 30 字的提案摘要。');
  const plan = track === 'poster' ? f?.posterPlan : f?.sessionPlan;
  const talk =
    track === 'session' && starting?.program?.presentations?.some((p) => p.title && p.abstract);
  if (characters(plan) < 8 && !talk)
    throw invalid(
      track === 'poster'
        ? '请用至少 8 个字符说明海报的呈现方式。'
        : '请填写专题安排（至少 8 个字符）或一份有题目和摘要的分报告。',
    );
}

export function registerVenueIntake(api: FastifyInstance, ctx: AppContext) {
  api.post<{ Params: { venue: string } }>(
    '/publishing/venues/:venue/intake',
    async (req, reply) => {
      const user = await requireInteractiveUser(req);
      const profile = publishingVenueProfile(req.params.venue);
      if (!profile) throw missing();
      const { metadata, file } = await readIntake(req);
      checkIntake(profile, metadata, file);
      const { projectId, docId, track, starting } = metadata;
      if (projectId) await requireProject(req, projectId, 'write');
      if (docId && projectId) await requireResource(req, projectId, 'document', docId, 'edit');

      const key =
        parse(z.string().uuid().optional(), req.headers['idempotency-key']) ?? randomUUID();
      const identity = digest(JSON.stringify([profile.id, user.id, key]));
      const id = profile.code + '-' + identity.slice(0, 32);
      const fingerprint = digest(
        JSON.stringify(
          canonicalPublishingData({
            metadata,
            file: file ? { name: file.name, hash: digest(file.bytes) } : null,
          }),
        ),
      );
      const filesRole = profile.kind === 'forum' ? 'evidence' : 'main';
      const rule = profile.files.find((r) => r.id === filesRole)!;
      if (file) validateSource(rule.format, file.name, file.bytes);
      const db = ctx.db.db;
      const previous = await db
        .select({ state: manuscripts.state })
        .from(manuscripts)
        .where(eq(manuscripts.id, id));
      const replay = (state: (typeof previous)[number]['state']) => {
        if (!participant(state, user.id)) throw missing();
        if (state.intakeFingerprint !== fingerprint)
          throw new ApiError('conflict', '本次提交已收到另一份材料，请重新提交修改后的材料。');
        return state;
      };
      if (previous[0]) return replay(previous[0].state);

      let original = file;
      let title = metadata.title;
      if (docId && projectId) {
        const source = await importDocumentSource(ctx, projectId, docId, user.id, rule.format);
        original = source;
        title ||= source.title;
        validateSource(rule.format, source.name, source.bytes);
      }
      if (original && original.bytes.length > maxBytes) throw invalid('主稿原件超过 12 MiB。');
      if (!title && original) title = basename(original.name, extname(original.name)).slice(0, 500);
      if (!title && profile.kind === 'forum')
        title = (starting?.abstract || starting?.fields?.publicAbstract || '').slice(0, 70);
      const result = await db.transaction(async (tx) => {
        const hash = Buffer.from(identity, 'hex');
        await tx.execute(
          sql`select pg_advisory_xact_lock(${hash.readInt32BE(0)}::integer, ${hash.readInt32BE(4)}::integer)`,
        );
        const [existing] = await tx
          .select({ state: manuscripts.state })
          .from(manuscripts)
          .where(eq(manuscripts.id, id));
        if (existing) return { state: replay(existing.state), received: false };
        const entries: PublishingFileEntry[] = [];
        try {
          if (original) {
            const asset = await storeAsset(
              ctx.config.STORAGE_DIR,
              id,
              original.name,
              original.bytes,
            );
            entries.push({ role: filesRole, asset, publish: false });
          }
          const state = await createSubmission(
            ctx,
            user,
            profile.id,
            projectId ?? null,
            profile.kind === 'conference' ? 'rolling' : 'direct',
            title ?? '',
            '',
            {
              tx,
              canonical: true,
              track,
              initialDraft: starting,
              initialFiles: entries,
              manuscriptId: id,
              intakeFingerprint: fingerprint,
            },
          );
          return { state, received: true };
        } catch (error) {
          if (original)
            await rm(join(ctx.config.STORAGE_DIR, 'publishing', id), {
              recursive: true,
              force: true,
            });
          throw error;
        }
      });
      return reply.code(result.received ? 201 : 200).send(result.state);
    },
  );
}
