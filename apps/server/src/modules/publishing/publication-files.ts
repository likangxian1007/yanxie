import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { extname, join } from 'node:path';
import {
  ApiError,
  publishingVenueProfile,
  type PublishingFileEntry,
  type PublishingPacket,
  type PublishingSubmission,
} from '@srh/shared';
import { z } from 'zod';
import type { AppContext } from '../../context';
import { containsByline } from './preflight';
import { checkConferencePaper } from './paper-length';
import { storeAsset } from './assets';
import { invalid } from './service';

export const packetPurpose = (s: PublishingSubmission) =>
  s.stage === 'accepted' || s.stage === 'proof' ? 'proof' : 'review';

export function canonicalPublishingData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalPublishingData);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonicalPublishingData(v)]),
    );
  return value;
}

export function packetFingerprint(s: PublishingSubmission) {
  const material = {
    policy: 2,
    ruleVersion: s.editorial?.ruleVersion ?? '2',
    venue: s.venue,
    purpose: packetPurpose(s),
    draft: s.draft,
    entries: s.files?.entries ?? [],
    authors: s.authors.map(
      ({ name, email, affiliations, roles, equalFirst, corresponding, contact }) => ({
        name,
        email,
        affiliations,
        roles,
        equalFirst,
        corresponding,
        contact,
      }),
    ),
  };
  return createHash('sha256')
    .update(JSON.stringify(canonicalPublishingData(material)))
    .digest('hex');
}
export function requireReviewPacket(s: PublishingSubmission): PublishingPacket {
  const packet = s.files?.packet;
  if (!packet?.approvedBy || packet.fingerprint !== packetFingerprint(s))
    throw invalid('请查看并核准当前版本的 PDF。');
  return packet;
}
export function assertFileEdit(s: PublishingSubmission, userId: string) {
  if (
    !publishingVenueProfile(s.venue, s.editorial?.ruleVersion) ||
    !s.authors.some((a) => a.userId === userId)
  )
    throw new ApiError('forbidden', '仅本稿作者可以整理投稿文件。');
  if (
    !['draft', 'revision', 'accepted', 'proof', 'in_principle'].includes(s.stage) &&
    !(
      s.stage === 'response' &&
      publishingVenueProfile(s.venue, s.editorial?.ruleVersion)?.kind === 'journal'
    )
  )
    throw new ApiError('conflict', '当前阶段已锁定稿件。');
}
export function filesChanged(s: PublishingSubmission, entries: PublishingFileEntry[]) {
  if (s.stage === 'proof') s.stage = 'accepted';
  s.files = { entries };
  s.authors.forEach((a) => {
    a.proofApproved = false;
  });
}
export function acceptFileFormat(format: string, name: string) {
  const ext = extname(name).slice(1).toUpperCase();
  const accepted = format.toUpperCase().split(/\s*\/\s*/u);
  return (
    accepted.includes(ext) ||
    (ext === 'JPG' && accepted.includes('JPEG')) ||
    (ext === 'ZIP' && accepted.includes('TEX'))
  );
}
export function validateSource(format: string, name: string, data: Buffer) {
  if (!acceptFileFormat(format, name)) throw invalid('此文件用途接收 ' + format + '。');
  const ext = extname(name).toLowerCase();
  if (
    !data.length ||
    (ext === '.pdf' && data.toString('ascii', 0, 5) !== '%PDF-') ||
    (['.docx', '.xlsx', '.zip'].includes(ext) &&
      !data.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]))) ||
    (ext === '.png' &&
      !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (['.jpg', '.jpeg'].includes(ext) && !data.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
  )
    throw invalid('文件内容与扩展名不符，或文件为空。');
}

type Part =
  { name: string; role: string; data: string } | { title: string; sections: [string, string][] };

async function convert(
  socketPath: string,
  data: { anonymous: boolean; identities: string[]; parts: Part[] },
) {
  const input = Buffer.from(JSON.stringify(data));
  return new Promise<{ pdf: Buffer; ranges: [number, number][] }>((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path: '/packet',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': input.length },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 12 * 1024 * 1024) res.destroy(new Error('PDF size limit'));
          else chunks.push(chunk);
        });
        res.on('error', () => reject(invalid('排版服务中断，请重试。')));
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          if (res.statusCode === 200 && body.subarray(0, 5).toString() === '%PDF-') {
            try {
              const raw = res.headers['x-press-page-ranges'];
              const ranges = z
                .array(z.tuple([z.number().int().min(0), z.number().int().positive()]))
                .length(data.parts.length)
                .parse(JSON.parse(String(raw)));
              if (ranges.some(([a, b], i) => a !== (i ? ranges[i - 1]![1] : 0) || b <= a))
                throw Error('Invalid page map');
              resolve({ pdf: body, ranges });
            } catch {
              reject(new ApiError('internal', '排版服务的分页记录不完整，请重新生成。'));
            }
          } else if (res.statusCode === 422) reject(invalid(body.toString('utf8', 0, 300)));
          else reject(new ApiError('internal', '排版服务暂不可用，请稍后重试。'));
        });
      },
    );
    req.setTimeout(180_000, () => req.destroy());
    req.on('error', () => reject(new ApiError('internal', '排版服务暂不可用，请稍后重试。')));
    req.end(input);
  });
}

/** Preserve the text stream of each typeset page. Sorting by glyph height separates CJK and Latin runs on the same baseline. */
export async function readPacketPages(pdf: Buffer) {
  const { getDocumentProxy } = await import('unpdf');
  const document = await getDocumentProxy(new Uint8Array(pdf));
  try {
    const pages: string[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      try {
        const content = await page.getTextContent();
        pages.push(
          content.items
            .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
            .join('')
            .trim(),
        );
      } finally {
        page.cleanup();
      }
    }
    return pages;
  } finally {
    await document.cleanup();
  }
}

export async function buildReviewPacket(
  ctx: AppContext,
  s: PublishingSubmission,
): Promise<PublishingPacket> {
  const profile = publishingVenueProfile(s.venue, s.editorial?.ruleVersion);
  const v = s.draft.venueData;
  if (!profile || !v) throw invalid('请先确认刊会与稿件类型。');
  const purpose = packetPurpose(s);
  const anonymous = purpose === 'review' && v.anonymity === 'double';
  const entries = s.files?.entries ?? [];
  if (profile.kind !== 'forum' && !entries.some((e) => e.role === 'main'))
    throw invalid('请上传本刊接收的正文文件，再生成 PDF。');
  const parts: Part[] = [];
  const sections: [string, string][] = [];
  const en = s.draft.language === 'en';
  if (!anonymous)
    sections.push([
      en ? 'Authors' : '作者',
      s.authors.map((a) => [a.name, ...a.affiliations].filter(Boolean).join(' · ')).join('\n'),
    ]);
  const publicProgram = purpose === 'proof' && profile.kind === 'forum';
  sections.push([
    en ? 'Abstract' : '摘要',
    publicProgram ? (v.fields.publicAbstract ?? '') : s.draft.abstract,
  ]);
  if (!publicProgram && s.draft.secondaryAbstract)
    sections.push(['Abstract', s.draft.secondaryAbstract]);
  if (purpose === 'review') {
    for (const field of profile.fields) {
      const value = v.fields[field.id];
      if (value) sections.push([field.label, value]);
    }
  }
  if (purpose === 'review') {
    for (const [index, reference] of (s.draft.references ?? []).entries()) {
      const citation = [
        reference.authors,
        reference.title,
        reference.year,
        reference.locator,
        reference.doi,
      ]
        .filter(Boolean)
        .join(' · ');
      sections.push([
        '[' + (index + 1) + '] ' + (en ? 'Source for verification' : '核验文献'),
        [citation, reference.excerpt].filter(Boolean).join('\n'),
      ]);
    }
  }
  if (profile.kind === 'forum') {
    if (!publicProgram && s.draft.body.trim() && s.draft.body !== profile.template)
      sections.push([en ? 'Proposal' : '提案', s.draft.body]);
    const pr = v.program;
    if (pr?.organizer) sections.push([en ? 'Organizer' : '组织者', pr.organizer]);
    if (pr?.chair) sections.push([en ? 'Chair' : '主持人', pr.chair]);
    if (pr?.presenter) sections.push([en ? 'Presenter' : '报告人', pr.presenter]);
    for (const [i, talk] of (pr?.presentations ?? []).entries())
      sections.push([
        String(i + 1) + '. ' + talk.title,
        [talk.presenters.join(', '), talk.abstract].join('\n'),
      ]);
  }
  const form = { title: s.draft.title, sections };
  if (purpose === 'proof' || profile.kind === 'forum') parts.push(form);
  const use = entries.filter((e) =>
    purpose === 'proof'
      ? e.role === 'main'
      : !['title-page', 'permission', 'source', 'response'].includes(e.role),
  );
  if (use.reduce((bytes, e) => bytes + e.asset.bytes, 0) > 36 * 1024 * 1024)
    throw invalid('送审材料合计超过 36 MiB，请压缩附件。');
  for (const entry of use) {
    const raw = await readFile(join(ctx.config.STORAGE_DIR, 'publishing', s.id, entry.asset.id));
    if (s.venue === 'token-gesture' && entry.role === 'main') {
      await checkConferencePaper(raw, v.track, v.fields.mainTextPages ?? '', purpose === 'proof');
    }
    parts.push({ role: entry.role, name: entry.asset.name, data: raw.toString('base64') });
  }
  if (purpose === 'review' && profile.kind !== 'forum') parts.push(form);
  const { pdf, ranges } = await convert(ctx.config.PRESS_RENDER_SOCKET, {
    anonymous,
    identities: anonymous ? s.authors.flatMap((a) => [a.name, a.email]) : [],
    parts,
  });
  const pageText = await readPacketPages(pdf);
  if (!pageText.some((x) => x.trim()))
    throw invalid('正文缺少可核对的文字层，请补交含文字层的稿件。');
  if (ranges.at(-1)?.[1] !== pageText.length) throw invalid('PDF 与分页记录不一致，请重新生成。');
  const pages = pageText.map((page, i) => '[p. ' + (i + 1) + ']\n' + page);
  let offset = 0;
  const starts = pages.map((page) => {
    const start = offset;
    offset += page.length + 2;
    return start;
  });
  const text = pages.join('\n\n');
  let mainRange: [number, number] | undefined;
  const materialRanges: [number, number][] = [];
  for (const [i, [first, end]] of ranges.entries()) {
    const part = parts[i]!;
    if (!('role' in part)) continue;
    const range: [number, number] = [starts[first]!, starts[end - 1]! + pages[end - 1]!.length];
    if (part.role === 'main') mainRange = range;
    else materialRanges.push(range);
  }
  if (text.length > 150000) throw invalid('送审 PDF 的文字超过 150000 字符，请精简稿件包。');
  if (anonymous && containsByline(text, s.authors))
    throw invalid('送审副本中发现了署名或作者邮箱，请检查匿名稿。');
  const file = await storeAsset(
    ctx.config.STORAGE_DIR,
    s.id,
    purpose === 'proof' ? 'publication-proof.pdf' : 'review-copy.pdf',
    pdf,
  );
  return {
    pdf: file,
    fingerprint: packetFingerprint(s),
    purpose,
    text,
    mainRange,
    materialRanges,
    pages: pageText.length,
  };
}
