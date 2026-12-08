export interface OcrWord {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  confidence: number;
}

export function parseOcrTsv(tsv: string): { text: string; words: OcrWord[] } {
  const words: OcrWord[] = [];
  const lines = new Map<string, string[]>();
  for (const line of tsv.split(/\r?\n/u)) {
    const [level, page, block, para, row, , x, y, w, h, score, ...tokens] = line.split('\t');
    if (level !== '5') continue;
    const text = tokens.join('\t').trim();
    if (!text) continue;
    const [left, top, width, height, confidence] = [x, y, w, h, score].map(Number);
    if (
      left === undefined ||
      top === undefined ||
      width === undefined ||
      height === undefined ||
      confidence === undefined ||
      ![left, top, width, height, confidence].every(Number.isFinite) ||
      left < 0 ||
      top < 0 ||
      width <= 0 ||
      height <= 0
    )
      continue;
    words.push({ text, left, top, width, height, confidence });
    const key = [page, block, para, row].join('/');
    const existing = lines.get(key);
    if (existing) existing.push(text);
    else lines.set(key, [text]);
  }
  return { text: [...lines.values()].map((line) => line.join(' ')).join('\n'), words };
}

export function asksForImageComparison(question: string) {
  return /比较|对比|方向|单位|高低|升降|差值|相差|(?:谁|哪.{0,4})(?:高|低|大|小)|\b(?:compar(?:e|ison)|higher|lower|greater|smaller|difference|units?)\b/iu.test(
    question,
  );
}

export function mentionsTable(text: string) {
  return /表格|表头|数据表|统计表|(?:这个|这张|该|上|下|对照)表(?:中|内|里|上|的|\s|[，。,.]|$)|\b(?:tabular|(?:data|measurements?|results?|comparison|statistics) table|table \d+|table (?:rows|columns|headers?|cells)|(?:from|in) (?:the|this) table|table (?:with|has).{0,60}(?:rows|columns|headers?|cells))\b/iu.test(
    text,
  );
}

type Row = { top: number; bottom: number; words: OcrWord[] };
type Cell = { left: number; right: number; text: string; confident: boolean };
const cellHeading = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,39}$/u;
const unitPattern = /^[\p{L}%°][\p{L}\p{N}%°µμ·/^²³⁻+-]{0,14}$/u;
const numericPattern = /^([+−-]?\d{1,12}(?:\.\d{1,8})?)\s*(.*)$/u;

function geometricRows(words: OcrWord[]) {
  const rows: Row[] = [];
  for (const word of [...words].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = rows.at(-1);
    const bottom = word.top + word.height;
    if (
      row &&
      Math.min(row.bottom, bottom) - Math.max(row.top, word.top) >=
        0.55 * Math.min(word.height, row.bottom - row.top)
    ) {
      row.words.push(word);
      row.top = Math.min(row.top, word.top);
      row.bottom = Math.max(row.bottom, bottom);
    } else {
      rows.push({ top: word.top, bottom, words: [word] });
    }
  }
  return rows;
}

function splitCells(row: Row): Cell[] {
  const cells: Cell[] = [];
  const lineHeight = row.bottom - row.top;
  for (const word of [...row.words].sort((a, b) => a.left - b.left)) {
    const previous = cells.at(-1);
    const right = word.left + word.width;
    if (previous && word.left - previous.right < Math.max(10, 1.5 * lineHeight)) {
      previous.text += ' ' + word.text;
      previous.right = Math.max(previous.right, right);
      previous.confident &&= word.confidence >= 80;
    } else {
      cells.push({
        left: word.left,
        right,
        text: word.text.trim(),
        confident: word.confidence >= 80,
      });
    }
  }
  return cells;
}

function refersTo(question: string, label: string) {
  const normalizedLabel = label.toLowerCase();
  const lower = question.toLowerCase();
  if (!lower.includes(normalizedLabel)) return false;
  if (/[\u3400-\u9fff]/u.test(normalizedLabel)) return true;
  const escaped = normalizedLabel.replace(/[.*+?^{}$()|[\]\\]/gu, '\\$&');
  return (
    new RegExp('(?<![\\p{L}\\p{N}_])' + escaped + '(?![\\p{L}\\p{N}_])', 'u').test(lower) ||
    new RegExp('(?<![A-Za-z0-9_])' + escaped + '(?![A-Za-z0-9_])', 'u').test(lower)
  );
}

function measurement(text: string) {
  const match = numericPattern.exec(text.trim());
  if (!match) return undefined;
  const number = match[1]!;
  const unit = match[2]!.trim();
  if (unit && !unitPattern.test(unit)) return undefined;
  return { number, unit };
}

function scaled(number: string) {
  const [integer, fraction = ''] = number.replace('−', '-').split('.');
  return BigInt(integer + fraction.padEnd(8, '0'));
}

export function tableComparison(words: OcrWord[], question: string): string | undefined {
  if (words.length < 6 || words.length > 350) return undefined;
  const rows = geometricRows(words);
  const cells = rows.map(splitCells);
  const matches: string[] = [];
  for (const [index, header] of cells.entries()) {
    const [name, metric] = header;
    if (
      header.length !== 2 ||
      !name?.confident ||
      !metric?.confident ||
      !cellHeading.test(name.text) ||
      !/\p{L}/u.test(name.text) ||
      !/^\p{L}/u.test(metric.text)
    )
      continue;
    const suffix = /\s*(?:\(([^()]+)\)|\[([^[\]]+)\]|（([^（）]+)）)$/u.exec(metric.text);
    const headerUnit = (suffix?.[1] ?? suffix?.[2] ?? suffix?.[3] ?? '').trim();
    if (headerUnit && !unitPattern.test(headerUnit)) continue;
    const height = rows[index]!.bottom - rows[index]!.top;
    const aligned = (cell: Cell, column: Cell) => Math.abs(cell.left - column.left) <= height;
    const labels = new Set<string>();
    const found: { label: string; number: string; unit: string }[] = [];
    for (let next = index + 1; next < rows.length; next++) {
      const [label, value] = cells[next]!;
      const current = rows[next]!;
      if (
        cells[next]!.length !== 2 ||
        !label ||
        !value ||
        current.top - rows[next - 1]!.top > 4 * height ||
        !aligned(label, name) ||
        !aligned(value, metric)
      )
        break;
      const reading = measurement(value.text);
      if (
        !label.confident ||
        !value.confident ||
        !cellHeading.test(label.text) ||
        !reading ||
        (headerUnit && reading.unit && headerUnit !== reading.unit)
      ) {
        found.length = 0;
        break;
      }
      const unit = reading.unit || headerUnit;
      const normalized = label.text.toLowerCase();
      if (!unit || labels.has(normalized)) {
        found.length = 0;
        break;
      }
      labels.add(normalized);
      if (refersTo(question, label.text))
        found.push({ label: label.text, number: reading.number, unit });
    }
    if (found.length !== 2 || found[0]!.unit !== found[1]!.unit) continue;
    const [left, right] = found as [(typeof found)[number], (typeof found)[number]];
    const a = scaled(left.number);
    const b = scaled(right.number);
    const direction = a === b ? '等于' : a > b ? '高于' : '低于';
    const leftCell = left.label + ' 为 ' + left.number + ' ' + left.unit;
    const rightCell = right.label + ' 为 ' + right.number + ' ' + right.unit;
    matches.push(
      'OCR 表格“' +
        metric.text +
        '”列中，' +
        leftCell +
        '，' +
        rightCell +
        '。' +
        left.label +
        ' ' +
        direction +
        ' ' +
        right.label +
        '，两者的单位都是 ' +
        left.unit +
        '。',
    );
  }
  return matches.length === 1 ? matches[0] : undefined;
}
