import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { FastifyReply } from 'fastify';
import type { PublishingAsset, PublishingDraft, PublishedArticle } from '@srh/shared';
import { invalid, missing } from './service';

type Files =
  | Pick<PublishingDraft, 'mainFile' | 'supplements'>
  | Pick<PublishedArticle, 'mainFile' | 'supplements'>;
export function attached(d: Files) {
  return [d.mainFile, ...d.supplements.map((x) => x.file)].filter((f): f is PublishingAsset => !!f);
}
export function validateFiles(d: PublishingDraft, known: PublishingAsset[]) {
  for (const f of attached(d)) {
    if (!known.some((old) => old.id === f.id && old.name === f.name && old.bytes === f.bytes))
      throw invalid('请先上传稿件原件。');
  }
}
export async function storeAsset(root: string, manuscriptId: string, name: string, buffer: Buffer) {
  const asset: PublishingAsset = {
    id: createHash('sha256').update(buffer).digest('hex'),
    name: basename(name.replaceAll('\\', '/'))
      .replace(/\p{Cc}/gu, '')
      .slice(0, 180),
    bytes: buffer.length,
  };
  if (!asset.name || !asset.bytes) throw invalid('文件为空或文件名无效。');
  const dir = join(root, 'publishing', manuscriptId),
    tmp = join(dir, 'upload-' + randomUUID());
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await writeFile(tmp, buffer, { mode: 0o600, flag: 'wx' });
    await rename(tmp, join(dir, asset.id));
  } finally {
    await rm(tmp, { force: true });
  }
  return asset;
}
export function sendAsset(
  reply: FastifyReply,
  root: string,
  manuscriptId: string,
  asset: PublishingAsset | undefined,
) {
  if (!asset) throw missing();
  return reply
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "default-src 'none'; sandbox")
    .header(
      'Content-Disposition',
      "attachment; filename*=UTF-8''" +
        encodeURIComponent(asset.name).replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16)),
    )
    .type('application/octet-stream')
    .send(createReadStream(join(root, 'publishing', manuscriptId, asset.id)));
}
