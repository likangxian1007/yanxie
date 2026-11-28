import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishingVenueProfiles, type PublishingSubmission } from '@srh/shared';
import type { AppContext } from '../src/context';
import { storeAsset } from '../src/modules/publishing/assets';
import {
  buildReviewPacket,
  packetFingerprint,
  requireReviewPacket,
  readPacketPages,
} from '../src/modules/publishing/publication-files';
import { submissionTemplate } from '../src/modules/publishing/templates';
import { tinyPdf } from './library/util';

describe('venue-specific author copies', () => {
  let dir: string;
  let payload: {
    anonymous: boolean;
    parts: { title?: string; name?: string; sections?: string[][] }[];
  };
  const preview = tinyPdf([[{ x: 72, y: 700, text: 'A traceable observation.', size: 14 }]]);
  let converted = preview;
  const server = createServer(async (req, res) => {
    const input: Buffer[] = [];
    for await (const piece of req) input.push(Buffer.from(piece));
    payload = JSON.parse(Buffer.concat(input).toString());
    converted = tinyPdf(
      payload.parts.map((part, i) => [
        { x: 72, y: 700, text: part.name ?? 'Editorial metadata appendix ' + i, size: 14 },
      ]),
    );
    res.writeHead(200, {
      'content-type': 'application/pdf',
      'x-press-page-ranges': JSON.stringify(payload.parts.map((_, i) => [i, i + 1])),
    });
    res.end(converted);
  });
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'srh-packet-'));
    await new Promise<void>((resolve) => server.listen(join(dir, 'renderer.sock'), resolve));
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
    await rm(dir, { recursive: true, force: true });
  });
  function sample(venue: string): PublishingSubmission {
    const profile = publishingVenueProfiles.find((p) => p.id === venue)!;
    return {
      id: 'private-id',
      stage: 'draft',
      venue,
      revision: 1,
      authors: [
        {
          name: 'A. Author',
          email: 'private@example.test',
          userId: 'owner',
          contact: true,
          affiliations: ['Local Archive'],
          roles: [],
        },
      ],
      draft: {
        title: 'Bounded evidence',
        abstract: 'Restricted proposal narrative',
        body: 'Working notes',
        language: 'en',
        venueData: {
          track: profile.tracks[0]!.id,
          anonymity: profile.anonymity[0]!.id,
          fields: {},
        },
      },
      files: { entries: [] },
    } as unknown as PublishingSubmission;
  }
  const context = () =>
    ({
      config: { STORAGE_DIR: dir, PRESS_RENDER_SOCKET: join(dir, 'renderer.sock') },
    }) as AppContext;
  it('anonymous reader copies omit the separate byline and access permission files', async () => {
    const s = sample('archival-evidence');
    for (const role of ['main', 'title-page', 'permission', 'evidence'] as const) {
      const asset = await storeAsset(dir, s.id, role + '.pdf', preview);
      s.files!.entries.push({ asset, role, publish: false });
    }
    const p = await buildReviewPacket(context(), s);
    expect(payload.anonymous).toBe(true);
    expect(payload.parts.map((x) => x.name).filter(Boolean)).toEqual(['main.pdf', 'evidence.pdf']);
    expect(JSON.stringify(payload.parts)).not.toContain('private@example.test');
    expect(p.text).toContain('[p. 1]');
    expect(p.pages).toBe(3);
    expect(p.text.slice(...p.mainRange!)).toContain('main.pdf');
    expect(p.text.slice(...p.mainRange!)).not.toContain('appendix');
    expect(p.text.slice(...p.materialRanges![0]!)).toContain('evidence.pdf');
    expect(await readFile(join(dir, 'publishing', s.id, p.pdf.id))).toEqual(converted);
    s.files!.packet = { ...p, approvedBy: 'owner' };
    expect(requireReviewPacket(s).pdf.id).toBe(p.pdf.id);
    s.draft.title = 'Altered title';
    expect(() => requireReviewPacket(s)).toThrow();
  });
  it('publishes just the approved program summary and named roles in the conference proof', async () => {
    const s = sample('street-history');
    s.stage = 'accepted';
    const data = s.draft.venueData!;
    data.fields = {
      publicAbstract: 'Public program abstract',
      sourcesAndAudience: 'Restricted participant material',
    };
    data.program = {
      organizer: 'Organizer',
      chair: 'Chair',
      presentations: [
        { title: 'Public talk', presenters: ['Presenter'], abstract: 'Approved talk abstract' },
      ],
    };
    await buildReviewPacket(context(), s);
    const packet = JSON.stringify(payload.parts);
    for (const text of [
      'Public program abstract',
      'Chair',
      'Presenter',
      'Public talk',
      'Approved talk abstract',
    ])
      expect(packet).toContain(text);
    for (const text of [
      'Restricted proposal narrative',
      'Restricted participant material',
      'Working notes',
    ])
      expect(packet).not.toContain(text);
  });
  it('keeps embedded edition numbers with their text when font metrics differ on a shared line', async () => {
    const page = tinyPdf([
      [
        { x: 40, y: 700, text: 'Archive Q017', size: 10 },
        { x: 114, y: 700, text: 'vol. 2', size: 14 },
        { x: 160, y: 700, text: 'folio 17', size: 10 },
      ],
    ]);
    const [first] = await readPacketPages(page);
    expect(first?.replace(/\s+/gu, ' ')).toMatch(/Archive Q017\s*vol\. 2\s*folio 17/u);
  });
  it('invalidates approval on changes to the source order, exposure or author list', () => {
    const s = sample('wall-acoustics');
    const file = (n: number) => ({
      role: 'measurement' as const,
      publish: false,
      asset: { id: String(n).repeat(64), name: n + '.csv', bytes: 32 },
    });
    s.files!.entries = [file(1), file(2)];
    const a = packetFingerprint(s);
    s.files!.entries.reverse();
    const b = packetFingerprint(s);
    s.files!.entries[0]!.publish = true;
    const c = packetFingerprint(s);
    s.authors[0]!.name = 'Changed';
    const d = packetFingerprint(s);
    expect(new Set([a, b, c, d]).size).toBe(4);
  });
  it('provides native templates per track including true notes and a compilable main paper source', () => {
    for (const v of publishingVenueProfiles)
      for (const t of v.tracks) {
        const f = submissionTemplate(v.id, t.id);
        expect(f.data.subarray(0, 4)).toEqual(Buffer.from([80, 75, 3, 4]));
        expect(f.name).toContain(t.id);
        expect(
          f.data.includes(Buffer.from(v.id === 'token-gesture' ? 'main.tex' : 'word/document.xml')),
        ).toBe(true);
        if (v.id === 'archival-evidence')
          expect(f.data.toString('latin1')).toContain('word/footnotes.xml');
        if (v.id === 'spare-comma')
          expect(f.data.toString('latin1')).toContain('word/endnotes.xml');
      }
    expect(() => submissionTemplate('token-gesture', 'poster')).toThrow();
  });
});
