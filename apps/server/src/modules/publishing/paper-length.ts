import { ApiError } from '@srh/shared';

interface Line {
  text: string;
  x: number;
  y: number;
  right: number;
  height: number;
}

interface PaperPage {
  width: number;
  height: number;
  lines: Line[];
}

const references = /^(?:\d+(?:\.\d+)*[.\s]+)?(?:references|bibliography|works cited)\s*:?$/iu;
const appendix =
  /^(?:(?:[A-Z]|\d{1,2})[.:\s]+)?append(?:ices|ix)(?:\s+[A-Z0-9])?(?:\s*[:.\-–—]\s*[^.!?]{1,90})?$/iu;
const pageNumber = /^(?:page\s+)?\d+(?:\s*(?:of|\/)\s*\d+)?$/iu;
const continuedBody =
  /^\d{1,2}(?:\.\d{1,2})*\.?\s+(?:introduction|related work|background|method(?:s|ology)?|design|experiments?|results?|evaluation|discussion|limitations|conclusions?)(?:\s|$)/iu;

const invalid = (message: string) => new ApiError('validation_failed', message);

function joinLines(pieces: Line[]) {
  const lines: Line[] = [];
  for (const piece of pieces.sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.at(-1);
    if (line) {
      const gap = piece.x - line.right;
      const sameLine = Math.abs(piece.y - line.y) <= Math.max(1.5, line.height * 0.3);
      if (sameLine && gap >= -line.height && gap <= Math.max(9, line.height)) {
        line.text += (gap > line.height * 0.18 ? ' ' : '') + piece.text;
        line.right = Math.max(line.right, piece.right);
        line.height = Math.max(line.height, piece.height);
        continue;
      }
    }
    lines.push({ ...piece });
  }
  return lines.map((line) => ({
    ...line,
    text: line.text.normalize('NFKC').replace(/\s+/gu, ' ').trim(),
  }));
}

async function readPages(source: Buffer): Promise<PaperPage[]> {
  const { getDocumentProxy } = await import('unpdf');
  const document = await getDocumentProxy(new Uint8Array(source));
  try {
    if (document.numPages > 300)
      throw invalid('The PDF exceeds 300 physical pages. Submit extended material separately.');
    const pages: PaperPage[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const [left, bottom, right, top] = page.view as [number, number, number, number];
      const content = await page.getTextContent();
      const pieces: Line[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const [, , c, d, x, y] = item.transform as [number, number, number, number, number, number];
        pieces.push({
          text: item.str,
          x: x - left,
          y: top - y,
          right: x - left + item.width,
          height: item.height || Math.hypot(c, d) || 8,
        });
      }
      pages.push({ width: right - left, height: top - bottom, lines: joinLines(pieces) });
      page.cleanup();
    }
    return pages;
  } finally {
    const doc = document as unknown as {
      destroy?: () => Promise<void>;
      cleanup?: () => Promise<void>;
    };
    await (doc.destroy ?? doc.cleanup)?.call(doc).catch(() => undefined);
  }
}

function atEdge(line: Line, page: PaperPage) {
  const edge = Math.min(page.height * 0.07, 52);
  return line.y <= edge || line.y >= page.height - edge;
}

function readingOrder(lines: Line[], width: number) {
  const middle = width / 2;
  const rightColumn = (line: Line) => line.x >= middle - 8;
  const left = lines.filter((line) => line.x < middle - 20 && line.right <= middle + 14);
  const right = lines.filter(rightColumn);
  // A full-width title or paragraph comes before either column if it sits above them.
  if (!left.some((line) => line.right >= middle - 100) || !right.length) return lines;
  const across = lines.filter((line) => !left.includes(line) && !rightColumn(line));
  const firstColumnLine = Math.min(left[0]!.y, right[0]!.y);
  return [
    ...across.filter((line) => line.y <= firstColumnLine),
    ...left,
    ...right,
    ...across.filter((line) => line.y > firstColumnLine),
  ];
}

function countMainPages(pages: PaperPage[]) {
  const repeatedEdges = new Map<string, number>();
  for (const page of pages) {
    const labels = new Set(
      page.lines.filter((line) => atEdge(line, page)).map((line) => line.text.toLowerCase()),
    );
    for (const label of labels) repeatedEdges.set(label, (repeatedEdges.get(label) ?? 0) + 1);
  }

  let count = pages.length;
  let foundBoundary = false;
  let foundAppendix = false;
  let hasText = false;
  for (const [index, page] of pages.entries()) {
    const readable = page.lines.filter((line) => {
      const margin = atEdge(line, page);
      const outer = line.x < 35 || line.right > page.width - 35;
      if ((margin || outer) && pageNumber.test(line.text)) return false;
      return !margin || (repeatedEdges.get(line.text.toLowerCase()) ?? 0) < 2;
    });
    const lines = readingOrder(readable, page.width);
    hasText ||= lines.length > 0;
    for (const [position, line] of lines.entries()) {
      const isAppendix = appendix.test(line.text);
      if (!foundBoundary && (isAppendix || references.test(line.text))) {
        foundBoundary = true;
        // A low first heading leaves space for a graphic or other main-text content on that page.
        const sharedPage = position > 0 || line.y > page.height * 0.16;
        count = index + Number(sharedPage);
      } else if (foundBoundary && !foundAppendix && continuedBody.test(line.text)) {
        throw invalid(
          'A numbered main section follows the References heading. Put all main sections before References or Appendix.',
        );
      }
      if (isAppendix) foundAppendix = true;
    }
  }
  if (!hasText || !count)
    throw invalid(
      'Upload a searchable PDF with a main-text section before References or Appendix.',
    );
  return count;
}

export async function checkConferencePaper(
  source: Buffer,
  track: string,
  declared: string,
  proof: boolean,
): Promise<void> {
  if (track !== 'short' && track !== 'long') throw invalid('Select the short or long paper track.');
  if (!/^[1-9]\d*$/u.test(declared)) throw invalid('Enter a whole number of main-text pages.');
  const pages = await readPages(source).catch((error: unknown) => {
    if (error instanceof ApiError) throw error;
    throw invalid('The main PDF could not be read. Export a searchable PDF from the paper source.');
  });
  const actual = countMainPages(pages);
  const limit = (track === 'short' ? 4 : 8) + (proof ? 1 : 0);
  if (actual > limit || actual !== Number(declared)) {
    const summary =
      'The uploaded PDF has ' + actual + ' main-text page(s), with ' + declared + ' declared.';
    const length =
      actual > limit
        ? ' The ' +
          track +
          ' ' +
          (proof ? 'camera-ready' : 'submission') +
          ' limit is ' +
          limit +
          '.'
        : '';
    throw invalid(
      summary +
        length +
        ' Count shared body/References pages. Start References or Appendix with a standalone heading.',
    );
  }
}
