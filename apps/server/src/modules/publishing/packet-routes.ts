import { createReadStream } from 'node:fs';
import { extname, join } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  ApiError,
  publishingFileRoles,
  publishingVenueProfile,
  publishableFileRole,
  type PublishingAsset,
  type PublishingFileEntry,
  type PublishingFileRole,
  type PublishingSubmission,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { parse } from '../../lib/http';
import { requireInteractiveUser } from '../auth/guard';
import { sendAsset, storeAsset } from './assets';
import {
  validateSource,
  assertFileEdit,
  buildReviewPacket,
  filesChanged,
  packetFingerprint,
  packetPurpose,
} from './publication-files';
import { getSubmission, invalid, missing, mutate, requireContact } from './service';
import { submissionTemplate } from './templates';

const route = '/publishing/submissions/:id';
type Manuscript = { Params: { id: string } };
const base = z.object({ baseVersion: z.number().int().positive() });
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const order = base.extend({
  entries: z.array(z.object({ id: digest, publish: z.boolean() })).max(24),
});

function checkRevision(s: PublishingSubmission, revision: number) {
  if (s.revision !== revision)
    throw new ApiError('version_conflict', '稿件已更新，请载入最新版本。', {
      revision: s.revision,
    });
}

function fileRule(s: PublishingSubmission, role: PublishingFileRole) {
  const profile = publishingVenueProfile(s.venue, s.editorial?.ruleVersion);
  const rule = profile?.files.find((f) => f.id === role);
  const v = s.draft.venueData;
  if (
    !rule ||
    !v ||
    (rule.tracks && !rule.tracks.includes(v.track)) ||
    (rule.anonymity && rule.anonymity !== v.anonymity) ||
    (rule.phase === 'proof' && packetPurpose(s) !== 'proof')
  )
    throw invalid('当前稿型或阶段不接收此用途的文件。');
  return rule;
}

function reorder(s: PublishingSubmission, selection: z.infer<typeof order>['entries']) {
  const current = s.files?.entries ?? [];
  const seen = new Set<string>();
  return selection.map(({ id, publish }): PublishingFileEntry => {
    const entry = current.find((e) => e.asset.id === id);
    if (!entry || seen.has(id)) throw invalid('文件清单已改变，请重新载入。');
    if (publish && !publishableFileRole(entry.role)) throw invalid('该用途的文件仅供编辑部使用。');
    seen.add(id);
    return { ...entry, publish };
  });
}

function inlineFile(
  reply: FastifyReply,
  root: string,
  id: string,
  asset: PublishingAsset,
  mime: string,
) {
  return reply
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "default-src 'none'; sandbox")
    .header(
      'Content-Disposition',
      "inline; filename*=UTF-8''" +
        encodeURIComponent(asset.name).replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16)),
    )
    .type(mime)
    .send(createReadStream(join(root, 'publishing', id, asset.id)));
}

export function registerPublicationFiles(api: FastifyInstance, ctx: AppContext) {
  const db = ctx.db.db;
  api.get<{ Params: { venue: string } }>(
    '/publishing/venues/:venue/template',
    async (req, reply) => {
      const { track } = parse(z.object({ track: z.string().optional() }), req.query);
      const file = submissionTemplate(req.params.venue, track);
      return reply
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Disposition', 'attachment; filename="' + file.name + '"')
        .type(file.mime)
        .send(file.data);
    },
  );
  api.post<Manuscript>(route + '/files', async (req) => {
    const user = await requireInteractiveUser(req);
    const q = parse(
      z.object({
        baseVersion: z.coerce.number().int().positive(),
        role: z.enum(publishingFileRoles),
      }),
      req.query,
    );
    const snapshot = await getSubmission(db, req.params.id, user.id);
    assertFileEdit(snapshot, user.id);
    checkRevision(snapshot, q.baseVersion);
    const rule = fileRule(snapshot, q.role);
    const part = await req.file();
    if (!part) throw invalid('请选择文件。');
    const bytes = await part.toBuffer();
    validateSource(rule.format, part.filename, bytes);
    return mutate(db, snapshot.id, user.id, q.baseVersion, async (s) => {
      assertFileEdit(s, user.id);
      const entries = s.files?.entries ?? [];
      const asset = await storeAsset(ctx.config.STORAGE_DIR, s.id, part.filename, bytes);
      const singleton = q.role === 'main' || q.role === 'title-page' || q.role === 'poster';
      const prior = singleton ? entries.findIndex((e) => e.role === q.role) : -1;
      if (entries.some((e, i) => e.asset.id === asset.id && i !== prior))
        throw invalid('该文件已在稿件中，不能重复登记。');
      const entry = { asset, role: q.role, publish: false };
      const next =
        prior < 0 ? [...entries, entry] : entries.map((e, i) => (i === prior ? entry : e));
      if (next.length > 24) throw invalid('每份稿件最多可交 24 个文件。');
      filesChanged(s, next);
    });
  });
  api.put<Manuscript>(route + '/files', async (req) => {
    const user = await requireInteractiveUser(req);
    const input = parse(order, req.body);
    return mutate(db, req.params.id, user.id, input.baseVersion, (s) => {
      assertFileEdit(s, user.id);
      filesChanged(s, reorder(s, input.entries));
    });
  });
  api.get<{ Params: { id: string; assetId: string } }>(
    route + '/files/:assetId',
    async (req, reply) => {
      const user = await requireInteractiveUser(req);
      const s = await getSubmission(db, req.params.id, user.id);
      const sources = [
        ...(s.files?.entries ?? []),
        ...s.versions.flatMap((v) => v.fileEntries ?? []),
      ];
      const item = sources.find((entry) => entry.asset.id === req.params.assetId);
      if (!item) throw missing();
      const ext = extname(item.asset.name).toLowerCase();
      const inline: Record<string, string> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.pdf': 'application/pdf',
      };
      return inline[ext]
        ? inlineFile(reply, ctx.config.STORAGE_DIR, s.id, item.asset, inline[ext])
        : sendAsset(reply, ctx.config.STORAGE_DIR, s.id, item.asset);
    },
  );
  api.post<Manuscript>(route + '/packet', async (req) => {
    const user = await requireInteractiveUser(req);
    const input = parse(base, req.body);
    const snapshot = await getSubmission(db, req.params.id, user.id);
    assertFileEdit(snapshot, user.id);
    checkRevision(snapshot, input.baseVersion);
    const fingerprint = packetFingerprint(snapshot);
    if (snapshot.files?.packet?.fingerprint === fingerprint) return snapshot;
    const packet = await buildReviewPacket(ctx, snapshot);
    return mutate(db, snapshot.id, user.id, input.baseVersion, (s) => {
      assertFileEdit(s, user.id);
      if (packetFingerprint(s) !== packet.fingerprint)
        throw invalid('稿件已更改，请重新生成 PDF。');
      s.files = { entries: s.files?.entries ?? [], packet };
    });
  });
  api.get<{ Params: { id: string; fingerprint: string } }>(
    route + '/packet/:fingerprint',
    async (req, reply) => {
      const user = await requireInteractiveUser(req);
      const s = await getSubmission(db, req.params.id, user.id);
      const packet = [s.files?.packet, ...s.versions.map((v) => v.packet)].find(
        (p) => p?.fingerprint === req.params.fingerprint,
      );
      if (!packet) throw missing();
      return inlineFile(reply, ctx.config.STORAGE_DIR, s.id, packet.pdf, 'application/pdf');
    },
  );
  api.post<Manuscript>(route + '/packet/approve', async (req) => {
    const user = await requireInteractiveUser(req);
    const input = parse(base.extend({ fingerprint: digest }), req.body);
    return mutate(db, req.params.id, user.id, input.baseVersion, (s) => {
      assertFileEdit(s, user.id);
      requireContact(s, user.id);
      const packet = s.files?.packet;
      if (
        !packet ||
        packet.fingerprint !== input.fingerprint ||
        packetFingerprint(s) !== input.fingerprint
      )
        throw invalid('稿件已更改，请查看并核准最新 PDF。');
      packet.approvedBy = user.id;
      packet.approvedAt = new Date().toISOString();
    });
  });
}
