import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActorRef } from '@srh/shared';
import { createDocument } from '../src/modules/documents/service';
import { storeConversationFile } from '../src/modules/files/service';
import { importDocumentSource } from '../src/modules/publishing/import-document';
import { makeApp, setupProject, type Session, type TestApp } from './helpers';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const actor = (session: Session): ActorRef => ({
  kind: 'user',
  id: session.user.id,
  name: session.user.name,
});

let converter: Server;
let t: TestApp;
const imports: { format: string; markdown?: string; images?: { url: string; data: string }[] }[] =
  [];
describe('课题文档投稿原件导入', () => {
  beforeAll(async () => {
    const socket = join(await mkdtemp(join(tmpdir(), 'srh-source-')), 'renderer.sock');
    converter = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      expect(req.url).toBe('/import');
      const input = JSON.parse(Buffer.concat(chunks).toString());
      imports.push(input);
      res.end(input.format === 'docx' ? Buffer.from([80, 75, 3, 4]) : Buffer.from('%PDF-1.4'));
    });
    converter.listen(socket);
    await once(converter, 'listening');
    t = await makeApp({ PRESS_RENDER_SOCKET: socket, PUBLIC_URL: 'https://example.test/app/' });
  }, 60000);

  afterAll(async () => {
    await t.close();
    await new Promise<void>((resolve) => converter.close(() => resolve()));
  });

  it('保留表格脚注和授权图片，Word 或 PDF 按刊规选定', async () => {
    const { project, owner } = await setupProject(t.app, []);
    const ctx = t.app.ctx;
    const image = await storeConversationFile(
      ctx,
      project.id,
      owner.user.id,
      actor(owner),
      'observations.png',
      png,
      'image/png',
    );
    const url = '/app/api/v1/projects/' + project.id + '/files/' + image.id + '?download=0';
    const markdown =
      '# Fixture\n\nMeasurements[^1]\n\n| Site | dBA |\n|---|---|\n| West | 43 |\n\n![Map](' +
      url +
      ')\n\n[^1]: Box 2, folio 17r.';
    const document = await createDocument(ctx, actor(owner), project.id, {
      kind: 'doc',
      title: 'Observed sound levels',
      markdown,
    });
    await expect(
      importDocumentSource(ctx, project.id, document.id, owner.user.id, 'DOCX'),
    ).resolves.toMatchObject({
      name: 'manuscript.docx',
      title: 'Observed sound levels',
    });
    expect(imports.at(-1)).toMatchObject({
      format: 'docx',
      markdown: expect.stringContaining('[^1]: Box 2, folio 17r.'),
      images: [{ url, data: png.toString('base64'), extension: 'png' }],
    });
    expect(imports.at(-1)?.markdown).toMatch(/\| West\s+\| 43\s+\|/u);
    await expect(
      importDocumentSource(ctx, project.id, document.id, owner.user.id, 'PDF'),
    ).resolves.toMatchObject({
      name: 'manuscript.pdf',
    });
    expect(imports.at(-1)?.format).toBe('pdf');
  });

  it('团队文档的编辑权限不会授予另一个成员读取个人嵌图的权限', async () => {
    const {
      project,
      owner,
      others: [editor, guest],
    } = await setupProject(t.app, ['member', 'guest']);
    const ctx = t.app.ctx;
    const image = await storeConversationFile(
      ctx,
      project.id,
      owner.user.id,
      actor(owner),
      'private.png',
      png,
      'image/png',
    );
    const path = '/api/v1/projects/' + project.id + '/files/' + image.id;
    const document = await createDocument(ctx, actor(owner), project.id, {
      kind: 'doc',
      title: 'Team manuscript',
      markdown: 'Body\n\n![Map](' + path + ')',
    });
    const count = imports.length;
    await expect(
      importDocumentSource(ctx, project.id, document.id, editor!.user.id, 'DOCX'),
    ).rejects.toMatchObject({
      code: 'validation_failed',
      message: expect.stringContaining('无法访问的图片'),
    });
    await expect(
      importDocumentSource(ctx, project.id, document.id, guest!.user.id, 'DOCX'),
    ).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(imports).toHaveLength(count);
    const personal = await createDocument(
      ctx,
      actor(owner),
      project.id,
      { kind: 'doc', space: 'personal', title: 'Private draft', markdown: 'Private data' },
      owner.user.id,
    );
    await expect(
      importDocumentSource(ctx, project.id, personal.id, editor!.user.id, 'DOCX'),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(imports).toHaveLength(count);
  });

  it('外链与跨课题嵌图无法导入，且不发送排版请求', async () => {
    const { project, owner } = await setupProject(t.app, []);
    const ctx = t.app.ctx;
    const count = imports.length;
    for (const url of [
      'https://example.invalid/guide.png',
      '/api/v1/projects/prj_other/files/fil_123',
    ]) {
      const document = await createDocument(ctx, actor(owner), project.id, {
        kind: 'doc',
        title: 'Cross boundary image',
        markdown: 'Body\n\n![image](' + url + ')',
      });
      await expect(
        importDocumentSource(ctx, project.id, document.id, owner.user.id, 'PDF'),
      ).rejects.toMatchObject({
        code: 'validation_failed',
        message: expect.stringContaining('同一课题'),
      });
    }
    expect(imports).toHaveLength(count);
  });

  it('接收 TeX 的刊会保留工程原件，PDF-only 走同一离线排版服务', async () => {
    const { project, owner } = await setupProject(t.app, []);
    const ctx = t.app.ctx;
    const source = String.raw`\documentclass{article}\begin{document}Recorded observation.\end{document}`;
    const document = await createDocument(ctx, actor(owner), project.id, {
      kind: 'latex',
      title: 'Research protocol',
      markdown: source,
    });
    await expect(
      importDocumentSource(ctx, project.id, document.id, owner.user.id, 'PDF / TeX'),
    ).resolves.toMatchObject({
      name: 'manuscript.tex',
      bytes: Buffer.from(source),
    });
    await expect(
      importDocumentSource(ctx, project.id, document.id, owner.user.id, 'PDF'),
    ).resolves.toMatchObject({
      name: 'manuscript.pdf',
    });
    expect(imports.at(-1)).toMatchObject({ format: 'pdf', latex: expect.any(String) });
  });
});
