import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import MarkdownIt from 'markdown-it';
import { ApiError, accessAtLeast } from '@srh/shared';
import type { AppContext } from '../../context';
import { memberRole } from '../collab-common/guard';
import { accessOf } from '../sharing/access';
import { getRow, readDocument, withDocumentSnapshot } from '../documents/service';
import { findMissingBibs, findUnsafePath, readLatexProject } from '../documents/latex/project';
import { conversationDiskPath, getConversationFile } from '../files/service';
import { zip } from '../notebooks/export';
import { acceptFileFormat } from './publication-files';
import { invalid } from './service';

const markdownReader = new MarkdownIt({ html: false });
const maxBytes = 12 * 1024 * 1024;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpgSignature = Buffer.from([255, 216, 255]);

interface Image {
  url: string;
  extension: 'png' | 'jpg';
  data: string;
}

type RendererInput =
  { format: 'docx' | 'pdf'; markdown: string; images: Image[] } | { format: 'pdf'; latex: string };

function renderImport(ctx: AppContext, data: RendererInput) {
  const payload = Buffer.from(JSON.stringify(data));
  return new Promise<Buffer>((resolve, reject) => {
    const unavailable = () => new ApiError('internal', '投稿排版暂不可用，请稍后重试。');
    const req = request(
      {
        socketPath: ctx.config.PRESS_RENDER_SOCKET,
        path: '/import',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            reject(invalid('导入的稿件超过 12 MiB，请压缩图片后重试。'));
            response.destroy();
          } else chunks.push(chunk);
        });
        response.on('error', () => reject(unavailable()));
        response.on('end', () => {
          const bytes = Buffer.concat(chunks);
          if (response.statusCode === 422) return reject(invalid(bytes.toString('utf8', 0, 320)));
          const valid =
            data.format === 'pdf'
              ? bytes.subarray(0, 5).toString('ascii') === '%PDF-'
              : bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]));
          if (response.statusCode !== 200 || !valid) return reject(unavailable());
          resolve(bytes);
        });
      },
    );
    req.on('error', () => reject(unavailable()));
    req.setTimeout(180_000, () => req.destroy());
    req.end(payload);
  });
}

async function readAsset(ctx: AppContext, projectId: string, userId: string, id: string) {
  const row = await getConversationFile(ctx, projectId, id, userId);
  if (!row) throw invalid('文档包含无法访问的图片。请在来源课题重新上传该图片后再导入。');
  if (row.size > maxBytes) throw invalid('图片超过 12 MiB，请压缩后重试。');
  const data = await readFile(conversationDiskPath(ctx, row)).catch(() => {
    throw invalid('文档图片文件已缺失，请从来源文档补交后再导入。');
  });
  return data;
}

function projectImageId(publicUrl: string, source: string, projectId: string) {
  const website = new URL(publicUrl);
  if (!(source.startsWith('/') || /^https?:\/\//iu.test(source))) return;
  const url = URL.parse(source, website.origin);
  if (!url || url.origin !== website.origin || url.username || url.password) return;
  const configuredPrefix = website.pathname.replace(/\/+$/u, '');
  const prefixes = ['', configuredPrefix];
  for (const prefix of prefixes) {
    const root = prefix + '/api/v1/projects/' + projectId + '/files/';
    if (url.pathname.startsWith(root)) {
      const fileId = url.pathname.slice(root.length);
      if (/^fil_[A-Za-z0-9]+$/u.test(fileId)) return fileId;
    }
  }
}

async function readImage(ctx: AppContext, projectId: string, userId: string, url: string) {
  const inline = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/iu.exec(url);
  const fileId = inline ? undefined : projectImageId(ctx.config.PUBLIC_URL, url, projectId);
  if (!inline && !fileId)
    throw invalid(
      '图片必须内嵌在来源文档中，或上传到同一课题后插入。外部图片链接和其他课题的文件无法随稿导入。',
    );
  const bytes = inline
    ? Buffer.from(inline[1]!, 'base64')
    : await readAsset(ctx, projectId, userId, fileId!);
  const extension = bytes.subarray(0, 8).equals(pngSignature)
    ? 'png'
    : bytes.subarray(0, 3).equals(jpgSignature)
      ? 'jpg'
      : undefined;
  if (!extension) throw invalid('有图片无法完整导入。请在文档中将其换成 PNG 或 JPEG。');
  return { extension, bytes } as const;
}

async function importMarkdown(
  ctx: AppContext,
  projectId: string,
  docId: string,
  userId: string,
  formats: string,
) {
  const document = await readDocument(ctx, projectId, docId);
  const markdown = document.markdown.trim();
  if (!markdown) throw invalid('来源文档没有可投稿的正文。');
  if (markdown.length > 90000) throw invalid('来源文档超过 90000 字符，请先整理为投稿文档。');
  const format = acceptFileFormat(formats, 'manuscript.docx') ? 'docx' : 'pdf';
  const name = 'manuscript.' + format;
  if (!acceptFileFormat(formats, name)) throw invalid('请按本刊接收的源文件格式上传稿件。');

  const sources = new Set<string>();
  for (const token of markdownReader.parse(markdown, {})) {
    for (const child of token.children ?? []) {
      if (child.type !== 'image') continue;
      const url = child.attrGet('src');
      if (typeof url !== 'string' || !url) throw invalid('文档中的图片缺少可读取的来源。');
      sources.add(url);
    }
  }
  if (sources.size > 24) throw invalid('来源文档的图片超过 24 张，请拆分稿件或移至补充材料。');
  const images: Image[] = [];
  let total = 0;
  for (const url of sources) {
    const { extension, bytes } = await readImage(ctx, projectId, userId, url);
    total += bytes.length;
    if (total > maxBytes) throw invalid('来源文档的图片合计超过 12 MiB，请压缩后重试。');
    images.push({ url, extension, data: bytes.toString('base64') });
  }
  return {
    name,
    bytes: await renderImport(ctx, { format, markdown, images }),
    title: document.meta.title,
  };
}

async function importLatex(
  ctx: AppContext,
  projectId: string,
  row: Awaited<ReturnType<typeof getRow>>,
  userId: string,
  formats: string,
) {
  const project = await withDocumentSnapshot(ctx, row, async (doc) => readLatexProject(doc));
  if (!project.texts[0]?.content.trim()) throw invalid('LaTeX 工程的 main.tex 没有可投稿的正文。');
  const unsafe = findUnsafePath(project.texts);
  if (unsafe)
    throw invalid(
      'LaTeX 工程引用了工程外文件。请修改 ' + unsafe.file + ' 第 ' + unsafe.line + ' 行后再导入。',
    );
  const missing = findMissingBibs(project.texts)[0];
  if (missing) throw invalid('LaTeX 工程缺少参考文献文件 ' + missing.name + '，请补齐后再导入。');
  const canUseSource =
    acceptFileFormat(formats, 'manuscript.tex') || acceptFileFormat(formats, 'manuscript.zip');
  if (!canUseSource && !acceptFileFormat(formats, 'manuscript.pdf'))
    throw invalid('本刊要求 Word 原件。请核对转换效果，再直接上传可编辑 DOCX。');

  const entries = project.texts.map((file) => ({
    name: file.name,
    data: Buffer.from(file.content),
  }));
  let total = entries.reduce((sum, file) => sum + file.data.length, 0);
  for (const asset of project.assets) {
    const data = await readAsset(ctx, projectId, userId, asset.fileId);
    total += data.length;
    if (total > maxBytes) throw invalid('LaTeX 工程超过 12 MiB，请压缩图件后重试。');
    entries.push({ name: asset.name, data });
  }
  if (total > maxBytes) throw invalid('LaTeX 工程超过 12 MiB，请压缩图件后重试。');
  if (canUseSource && entries.length === 1 && acceptFileFormat(formats, 'manuscript.tex'))
    return { name: 'manuscript.tex', bytes: entries[0]!.data, title: row.title };
  const archive = zip(entries);
  if (archive.length > maxBytes) throw invalid('LaTeX 工程超过 12 MiB，请压缩图件后重试。');
  if (canUseSource) return { name: 'manuscript.zip', bytes: archive, title: row.title };
  const bytes = await renderImport(ctx, { format: 'pdf', latex: archive.toString('base64') });
  return { name: 'manuscript.pdf', bytes, title: row.title };
}

export async function importDocumentSource(
  ctx: AppContext,
  projectId: string,
  docId: string,
  userId: string,
  formats: string,
): Promise<{ name: string; bytes: Buffer; title: string }> {
  const role = await memberRole(ctx, projectId, userId);
  if (!role) throw new ApiError('not_found', '课题文档不存在。');
  const row = await getRow(ctx, projectId, docId);
  const access = await accessOf(
    ctx,
    {
      kind: 'document',
      id: docId,
      projectId,
      space: row.space,
      ownerUserId: row.ownerUserId,
    },
    { userId, role },
  );
  if (access === 'none') throw new ApiError('not_found', '课题文档不存在。');
  if (role === 'guest' || !accessAtLeast(access, 'edit'))
    throw new ApiError('forbidden', '导入投稿原件需要来源文档的编辑权限。');
  if (row.kind === 'doc') return importMarkdown(ctx, projectId, docId, userId, formats);
  if (row.kind === 'latex') return importLatex(ctx, projectId, row, userId, formats);
  throw invalid('请选择富文本文档或 LaTeX 工程。表格、幻灯片等可另交为补充材料。');
}
