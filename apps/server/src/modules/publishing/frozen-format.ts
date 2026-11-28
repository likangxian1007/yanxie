import type { PublishingIssue, PublishingSubmission } from '@srh/shared';

type Submission = Pick<PublishingSubmission, 'venue' | 'draft' | 'files' | 'editorial'>;
type AddIssue = (field: string, level: PublishingIssue['level'], zh: string, en: string) => void;
type Part = 'main' | 'references' | 'notes' | 'appendix';
type Reference = Submission['draft']['references'][number];

function clean(line: string) {
  return line.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}

function sections(text: string) {
  const parts: Record<Part, string[]> = { main: [], references: [], notes: [], appendix: [] };
  let part: Part = 'main';
  for (const raw of text.split('\n')) {
    const line = clean(raw);
    if (!line || /^(?:\[p\.\s*\d+\]|\[page\s*\d+\])$/iu.test(line)) continue;
    const note =
      /^(?:end\s*note|foot\s*note|尾注|脚注|注)\s*(?:\[(\d{1,4})\]|(\d{1,4}))\s*[:.]\s*(.+)$/iu.exec(
        line,
      );
    if (note) {
      parts.notes.push('[' + (note[1] ?? note[2]) + '] ' + note[3]);
      continue;
    }
    const heading = line
      .replace(/^(?:#{1,6}\s+|\d+(?:\.\d+)*[.\s]+)\s*/u, '')
      .replace(/[:：]$/u, '');
    if (/^(?:references|bibliography|works cited|参考文献|引用文献|参考书目)$/iu.test(heading))
      part = 'references';
    else if (/^(?:end\s*notes|foot\s*notes|notes|脚注|尾注|注释)$/iu.test(heading)) part = 'notes';
    else if (/^(?:appendix|appendices|附录)(?:$|\s+[a-z0-9](?:\s*[:.\-–—].+)?$)/iu.test(heading))
      part = 'appendix';
    else parts[part].push(raw.trim());
  }
  return parts;
}

function numberedEntries(lines: string[]) {
  const entries = new Map<number, string>();
  for (const raw of lines) {
    const hit =
      /^(?:\[\^?(\d{1,4})\]\s*:?|[〔【](\d{1,4})[〕】]|(\d{1,4})[.)、]|(\d{1,4})\s+(?=\p{L}))\s*(\p{L}.*)$/u.exec(
        clean(raw),
      );
    if (hit) entries.set(Number(hit[1] ?? hit[2] ?? hit[3] ?? hit[4]), hit[5]!);
  }
  return entries;
}

function inspectCitations(
  body: string,
  bibliography: string[],
  registered: Reference[],
  add: AddIssue,
) {
  const numbers = numberedEntries(bibliography);
  const seen = new Set<string>();
  for (const match of body.matchAll(/\[(\d{1,4}(?:\s*[,;、–—-]\s*\d{1,4})*)\]/gu)) {
    const before = body.slice(Math.max(0, match.index - 50), match.index);
    const after = body.slice(match.index + match[0].length, match.index + match[0].length + 8);
    if (
      /(?:\b(?:eq(?:uation)?|index|array|vector|tensor|interval|matrix)\.?\s*$|\b[a-z]\d*$|[=+*/]\s*$)/iu.test(
        before,
      ) ||
      /^\s*[=+*/]/u.test(after)
    )
      continue;
    const explicit =
      /(?:\b(?:see|cf\.?|cite|ref(?:erence)?s?\.?)\s*|参见|见|文献|引自|引用)\s*$/iu.test(before);
    const missing = match[1]!.split(/\s*[,;、]\s*/u).some((part) => {
      const [start, end = start] = part.split(/\s*[-–—]\s*/u).map(Number);
      if (!start || !end || end < start) return true;
      for (let number = start; number <= end; number++) {
        const row = registered[number - 1];
        if (!numbers.has(number) && !(row?.title && row.authors && row.locator)) return true;
      }
      return false;
    });
    if (!missing || seen.has(match[0])) continue;
    seen.add(match[0]);
    if (explicit && (numbers.size || registered.length || !bibliography.length)) {
      add(
        'references',
        'error',
        '正文引文 ' + match[0] + ' 未在 PDF 参考文献或登记书目中找到对应条目。',
        'The citation ' +
          match[0] +
          ' has no matching entry in the PDF bibliography or registered references.',
      );
    } else {
      add(
        'references',
        'warning',
        '请核对编号 ' + match[0] + ' 是否为引文，以及它在书目中的对应条目。',
        'Verify whether ' + match[0] + ' is a citation and identify its matching reference.',
      );
    }
  }
}

function inspectAuthorDate(
  body: string,
  bibliography: string[],
  registered: Reference[],
  add: AddIssue,
) {
  const entries = bibliography.map((line) => clean(line).toLowerCase());
  const seen = new Set<string>();
  for (const hit of clean(body).matchAll(
    /\((\p{Lu}[\p{L}'’.-]+)(?: et al\.)?, ((?:18|19|20)\d{2}[a-z]?)\)/gu,
  )) {
    const name = hit[1]!.toLowerCase();
    const year = hit[2]!;
    const key = name + ':' + year;
    if (seen.has(key)) continue;
    seen.add(key);
    const foundInPdf = entries.some(
      (line, index) =>
        line.includes(name) && (line.includes(year) || entries[index + 1]?.includes(year)),
    );
    const foundInRegistry = registered.some(
      (reference) =>
        clean(reference.authors).toLowerCase().includes(name) && clean(reference.year) === year,
    );
    if (!foundInPdf && !foundInRegistry)
      add(
        'references',
        'warning',
        '请核对作者年份引文 ' + hit[0] + ' 的作者、年份与书目条目。',
        'Verify the author, year and bibliography entry for ' + hit[0] + '.',
      );
  }
}

const locator =
  /(?:\b(?:pp?|folios?|ff?|vols?|pages?|chapters?|lines?|scenes?|acts?|stanzas?|sections?|boxes?|fonds?|series|files?|items?|mss?|reels?|call\s*(?:no\.?|number))\.?\s*[:#]?\s*[\p{L}0-9-]*\d|\b\d+[rv]\b|(?:档号|案卷|全宗|卷|册|页|件号?|叶|影像号?|行)[\s:：第]*(?:[A-Z]+[\s-]*)?[\d一二三四五六七八九十百零〇]+|第[\d一二三四五六七八九十百零〇]+[卷册页叶行])/iu;

function inspectNotes(
  body: string,
  lines: string[],
  registered: Reference[],
  add: AddIssue,
  hasArchiveLocator: boolean,
) {
  const definitions = numberedEntries(lines);
  for (const hit of body.matchAll(/^\s*\[\^(\d{1,4})\]:\s*(.+)$/gmu))
    definitions.set(Number(hit[1]), hit[2]!);
  const markers = new Set<number>();
  for (const hit of body.matchAll(
    /\[\^(\d{1,4})\](?!:)|[〔【]注\s*(\d{1,4})[〕】]|\b(?:see|cf\.?)\s+(?:footnote|endnote|note)\s+(\d{1,4})\b/giu,
  ))
    markers.add(Number(hit[1] ?? hit[2] ?? hit[3]));
  const superscripts = new Set(
    Array.from(body.matchAll(/(?<=[\p{L}.,])([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,4})(?![⁰¹²³⁴⁵⁶⁷⁸⁹])/gu), (hit) =>
      Number(hit[1]!.normalize('NFKC')),
    ),
  );
  if ([...superscripts].some((number) => definitions.has(number))) {
    for (const number of superscripts) {
      if (!definitions.has(number) && !markers.has(number))
        add(
          'references',
          'warning',
          '请核对上标注 ' + number + ' 的对应条目。',
          'Verify the corresponding entry for superscript note ' + number + '.',
        );
    }
  }
  if (!markers.size && !definitions.size && !locator.test(body) && !hasArchiveLocator) {
    add(
      'references',
      'warning',
      '未识别出可定位的注释。请核对脚注、尾注或正文的档号、卷页及版本。',
      'No locatable note was detected. Verify endnotes and their edition, page or archival locators in the PDF.',
    );
  }
  for (const number of markers) {
    if (definitions.has(number)) continue;
    const level = definitions.size ? 'error' : 'warning';
    add(
      'references',
      level,
      '请核对注 ' + number + ' 的正文标记和对应注释。',
      'Verify the marker and corresponding entry for note ' + number + '.',
    );
  }
  for (const [number, text] of definitions) {
    const appearsBibliographic =
      /(?:\b(?:ed\.|press|archive|edition|\d{4})\b|档案|档号|版本|出版|馆藏|引自)/iu.test(text);
    const registeredLocator = registered.some(
      (source) =>
        source.title && clean(text).includes(clean(source.title)) && locator.test(source.locator),
    );
    if (appearsBibliographic && !registeredLocator && !locator.test(text))
      add(
        'references',
        'warning',
        '注 ' + number + ' 的来源待定位。请补充档号、卷页、行号或版本位置。',
        'Check the source locator for note ' +
          number +
          ' and supply the edition, page, line or archival location.',
      );
  }
}

interface ArchiveRecord {
  code: string;
  series: string;
  context: string;
}

const archiveCode = /\b([A-Z]{1,12}(?:[-/.][A-Z0-9]{1,12})*[-/.][A-Z]{0,12})(\d{2,10})\b/gu;

function archiveRecords(text: string): ArchiveRecord[] {
  const records: ArchiveRecord[] = [];
  const lines = text.split('\n').map((line) => clean(line).replace(/[‐‑–—]/gu, '-'));
  for (const [index, line] of lines.entries()) {
    const matches = Array.from(line.matchAll(archiveCode));
    for (const [position, match] of matches.entries()) {
      const end = match.index + match[0].length;
      const nextCode = matches[position + 1]?.index;
      const nextLine = lines[index + 1] ?? '';
      const continuesLocation =
        nextCode === undefined &&
        !/[.!?。！？；;]$/u.test(line) &&
        /^\s*[,，、:：]*\s*(?:卷|册|第|folios?\b|vol(?:ume)?\.?(?:\s|$))/iu.test(nextLine) &&
        Array.from(nextLine.matchAll(archiveCode)).length === 0;
      const first = line.slice(Math.max(0, match.index - 100), nextCode ?? end + 100);
      records.push({
        code: match[0],
        series: match[1]!,
        context: continuesLocation ? first + ' ' + nextLine.slice(0, 100) : first,
      });
    }
  }
  return records;
}

function archivePlace(record: ArchiveRecord) {
  const text = record.context;
  const codeEnd = text.indexOf(record.code) + record.code.length;
  const trailing = text.slice(codeEnd);
  const firstClause = trailing.split(/[。！？!?；;]/u, 1)[0]!;
  const prefix = text.slice(0, codeEnd);
  const volumePattern = /(?:卷|\bvol(?:ume)?\.?)\s*(\d+)\b/giu;
  const folioPattern = /(?:(\d+)\s*(正|反|页|[rv]\b)|(?:\bfolios?|\bff?\.)\s*(\d+)\b)/giu;
  const getFolios = (location: string) =>
    Array.from(location.matchAll(folioPattern), (hit) => ({
      leaf: hit[1] ?? hit[3],
      side: hit[2]?.toLowerCase(),
    }));
  const declared = [
    ...firstClause.matchAll(volumePattern),
    ...prefix.matchAll(volumePattern),
  ][0]?.[1];

  // Positioned Chinese glyphs can group several numbers above the archive name and their labels.
  // The first clause supplies the volume and first folio. Later citations may add more numerals.
  const reordered = /^\s*(\d+)\s+(\d+)(?:\s+\d+){0,4}\b[^.!?]{0,50}卷[^.!?]{0,12}([正反页])/u.exec(
    firstClause,
  );
  if (declared && reordered && declared !== reordered[1]) return;
  const volume = declared ?? reordered?.[1];
  if (!volume) return;

  // A later locatable folio can refer to the same archival unit, unless another volume takes over.
  const followingVolume = [...trailing.matchAll(volumePattern)].find((hit) => hit[1] !== volume);
  const sameVolume = followingVolume ? trailing.slice(0, followingVolume.index) : trailing;
  const folios = [...getFolios(sameVolume), ...getFolios(prefix)];
  if (reordered) folios.unshift({ leaf: reordered[2], side: reordered[3] });
  if (!folios.length) return;
  return { volume, folios };
}

function sameArchiveLocation(main: ArchiveRecord, witness: ArchiveRecord) {
  const names = (text: string) =>
    Array.from(
      text.matchAll(
        /[\p{Script=Han}]{2,22}(?:档案馆|档案室|图书馆|博物馆)|\b[A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+){0,4} (?:Archives?|Library|Museum|Record Office)\b/gu,
      ),
      (hit) => hit[0],
    );
  const witnessNames = names(witness.context);
  if (
    !names(main.context).some((name) =>
      witnessNames.some((other) => name.endsWith(other) || other.endsWith(name)),
    )
  )
    return false;
  if (
    /(?:另档|另件|旁证|补充对读|different (?:item|record)|comparison copy)/iu.test(
      main.context + ' ' + witness.context,
    )
  )
    return false;
  const expected = archivePlace(main);
  const actual = archivePlace(witness);
  if (!expected || !actual || expected.volume !== actual.volume) return false;
  const pageSide = (side: string | undefined) =>
    side === '正' || side === 'r' ? 'r' : side === '反' || side === 'v' ? 'v' : undefined;
  return expected.folios.some((left) =>
    actual.folios.some((right) => {
      if (left.leaf !== right.leaf) return false;
      const first = pageSide(left.side);
      const second = pageSide(right.side);
      return !first || !second || first === second;
    }),
  );
}

function inspectArchiveRecords(main: string, materials: string[], add: AddIssue) {
  const expected = archiveRecords(main);
  const observed = materials.flatMap(archiveRecords);
  if (!expected.length || !materials.length) return;
  const ids = new Set(observed.map(({ code }) => code));
  const missing = new Set<string>();
  for (const record of expected) {
    if (ids.has(record.code) || missing.has(record.code)) continue;
    const linked = observed.filter((source) => source.series === record.series);
    const conflicting = linked.find((source) => sameArchiveLocation(record, source));
    missing.add(record.code);
    if (conflicting) {
      add(
        'references',
        'error',
        '同馆藏、卷页的档号不一致：主文为 ' +
          record.code +
          '，送审核对件标为 ' +
          conflicting.code +
          '。请核对原件后修正著录或附件。',
        'The main manuscript identifies ' +
          record.code +
          ' but the submitted witness identifies ' +
          conflicting.code +
          ' for the same archive and folio. Correct the record or replace the attachment.',
      );
    } else {
      add(
        'references',
        'warning',
        '请核对主文档号 ' +
          record.code +
          ' 对应的附件。影像未能抽取档号或附件为另件时，请标出可人工核对的位置。',
        'Locate the attachment for ' +
          record.code +
          '. Identify the visual location for the editor, or clarify that an attachment is a different record.',
      );
    }
  }
}

const label = '(fig(?:ure)?s?\\.?|tables?|图|表)';
const number = '([A-Z]?\\d+(?:[.\\-]\\d+)*(?:[A-Z])?)';
const caption = new RegExp(
  '^' + label + '\\s*' + number + '(?:\\s*([.:、–—]|-(?=\\s))\\s*|\\s+|$)(.*)$',
  'iu',
);
const mention = new RegExp(
  '(?:\\b(?:see|cf\\.?|refer to|shown in|listed in|as in)\\s+|参见|详见|见|如|由)(?:(supplement(?:ary)?|appendix|附件|附录)\\s*)?' +
    label +
    '\\s*' +
    number,
  'giu',
);

function figureKey(type: string, id: string) {
  return (
    (type.toLowerCase().startsWith('fig') || type === '图' ? 'figure' : 'table') +
    ':' +
    id.toUpperCase()
  );
}

function mentionsAndCaptions(
  text: string,
  approvedMaterials: string[],
  s: Submission,
  add: AddIssue,
) {
  const definitions = new Map<string, { description: string; explicit: boolean }>();
  const materialIds = new Set<string>();
  const localIssues = new Set<string>();
  for (const line of text.split('\n')) {
    const hit = caption.exec(clean(line));
    if (!hit || /^(?:\(?continued\)?|续(?:表|图)?)(?:[.:\s]|$)/iu.test(hit[4]!)) continue;
    const key = figureKey(hit[1]!, hit[2]!);
    const name = hit[1]!.replace(/\.$/u, '') + ' ' + hit[2];
    const description = hit[4]!.trim();
    const previous = definitions.get(key);
    if (
      previous?.explicit &&
      hit[3] &&
      previous.description &&
      description &&
      previous.description !== description &&
      !localIssues.has('duplicate:' + key)
    ) {
      localIssues.add('duplicate:' + key);
      add(
        'body',
        'error',
        '同一正文编号「' + name + '」对应不同题注。请统一或重新编号。',
        'The main text uses ' +
          name +
          ' for different captions. Use a distinct number for each item.',
      );
    }
    if (!description && !localIssues.has('caption:' + key)) {
      localIssues.add('caption:' + key);
      add(
        'body',
        'warning',
        '请核对「' + name + '」是否有可读题注。',
        'Verify the readable caption for ' + name + '.',
      );
    }
    if (!previous || (hit[3] && description))
      definitions.set(key, { description, explicit: Boolean(hit[3]) });
  }
  for (const material of approvedMaterials) {
    for (const line of material.split('\n')) {
      const hit = caption.exec(clean(line));
      if (hit?.[4]) materialIds.add(figureKey(hit[1]!, hit[2]!));
    }
  }
  const unreadable = (s.files?.entries ?? []).some(
    ({ role }) =>
      role === 'plate' || role === 'measurement' || role === 'evidence' || role === 'supplement',
  );
  for (const hit of clean(text).matchAll(mention)) {
    const key = figureKey(hit[2]!, hit[3]!);
    const supplemental = Boolean(hit[1]) || /^[AS]\d/iu.test(hit[3]!);
    if (
      localIssues.has('missing:' + key) ||
      definitions.has(key) ||
      (approvedMaterials.length && materialIds.has(key))
    )
      continue;
    localIssues.add('missing:' + key);
    const kind = key.split(':')[0]!;
    const hasComparable = [...definitions.keys()].some((existing) =>
      existing.startsWith(kind + ':'),
    );
    const level = hasComparable && !supplemental ? 'error' : 'warning';
    const name = hit[2]!.replace(/\.$/u, '') + ' ' + hit[3];
    add(
      'body',
      level,
      '未识别出「' +
        name +
        '」对应题注。' +
        (unreadable ? '如在附件，请写明附件及题注位置。' : '请核对编号与可读题注。'),
      'No corresponding caption was found for ' +
        name +
        '.' +
        (unreadable
          ? ' If it is in a supplement, identify the attachment and caption.'
          : ' Verify the item number and its readable caption.'),
    );
  }
}

export function inspectFrozenFormat(s: Submission): PublishingIssue[] {
  const packet = s.files?.packet;
  if (!s.editorial || !packet?.mainRange) return [];
  const main = packet.text.slice(...packet.mainRange);
  const materials = (packet.materialRanges ?? []).map((range) => packet.text.slice(...range));
  const parts = sections(main);
  const body = [...parts.main, ...parts.appendix].join('\n');
  const issues: PublishingIssue[] = [];
  const add: AddIssue = (field, level, zh, en) => {
    issues.push({ field, level, message: s.draft.language === 'en' ? en : zh });
  };
  const notesVenue = s.venue === 'archival-evidence' || s.venue === 'spare-comma';
  inspectCitations(
    clean(body),
    notesVenue ? [...parts.references, ...parts.notes] : parts.references,
    s.draft.references,
    add,
  );
  if (s.venue === 'token-gesture' || s.venue === 'subject-to-recall')
    inspectAuthorDate(body, parts.references, s.draft.references, add);
  if (notesVenue)
    inspectNotes(
      body,
      parts.notes,
      s.draft.references,
      add,
      s.venue === 'archival-evidence' && archiveRecords(main).some(archivePlace),
    );
  if (s.venue === 'archival-evidence') inspectArchiveRecords(main, materials, add);
  mentionsAndCaptions(body, materials, s, add);
  return issues;
}
