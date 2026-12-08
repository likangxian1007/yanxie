import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';

type RecordValue = Record<string, unknown>;
type AnswerMessage = { role?: unknown; content?: unknown };
type FieldType = 'number' | 'integer' | 'string' | 'boolean' | 'object' | 'array';
type Rule = { type: FieldType; choices?: string[] };

export interface ProtectedAnswer {
  instructions: string;
  validate(text: string): string[];
}

const JSON_COMMAND =
  /(?:^|[\n。！？.!?;；,，])\s*(?:请\s*)?(?:(?:仅|只|必须)?(?:输出|返回|回复)(?:且仅|仅|只)?\s*(?:单个|一个|唯一的?\s*一个)?\s*JSON(?:\s*对象|(?=\s*(?:$|[\n。！？.!?;；,，:：])))|(?:please\s+)?(?:reply|respond|return|output)\s+(?:(?:only|exactly)\s+)?(?:with\s+)?(?:(?:only|exactly)\s+)?(?:a\s+single|one|a)\s+JSON\s+object\b)/iu;
const FIELD_NAME = '[A-Za-z_][A-Za-z0-9_]{0,63}';
const FIELD_SEPARATOR = /\s*(?:[、，,和及]|\band\b)\s*/u;
const FIELD_GROUP = `${FIELD_NAME}(?:[ \\t]{0,8}(?:[、，,和及]|\\band\\b)[ \\t]{0,8}${FIELD_NAME}){0,15}`;
const MAX_INFERRED_INSTRUCTION_CHARS = 4096;
const MAX_EVIDENCE_CHARS = 160_000;
const FIELD_TYPES: Record<string, FieldType> = {
  number: 'number',
  integer: 'integer',
  string: 'string',
  boolean: 'boolean',
  object: 'object',
  array: 'array',
  数字: 'number',
  数值: 'number',
  整数: 'integer',
  字符串: 'string',
  布尔值: 'boolean',
  对象: 'object',
  数组: 'array',
};

function fieldType(name: string): FieldType | undefined {
  return Object.hasOwn(FIELD_TYPES, name) ? FIELD_TYPES[name] : undefined;
}

function object(value: unknown): RecordValue | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined;
}

function messageText(message: AnswerMessage): string {
  if (typeof message.content === 'string') return message.content;
  if (!Array.isArray(message.content)) return '';
  return message.content
    .map((part: unknown) => {
      const entry = object(part);
      return entry?.type === 'text' && typeof entry.text === 'string' ? entry.text : '';
    })
    .join('\n');
}

function typedFields(raw: string): Map<string, Rule> {
  const instruction = raw.replaceAll('\x60', '');
  const fields = new Map<string, Rule>();
  const groups = new RegExp(`(?<![\\w])(${FIELD_GROUP})\\s*[（(]([^()（）\\n]{1,240})[）)]`, 'gu');
  for (const [, names, description] of instruction.matchAll(groups)) {
    const word =
      description!
        .trim()
        .match(/^[a-z]+/iu)?.[0]
        ?.toLowerCase()
        .replace(/s$/u, '') ?? '';
    const chinese = description!.match(/数字|数值|整数|字符串|布尔值|对象|数组/u)?.[0] ?? '';
    const type = fieldType(word) ?? fieldType(chinese);
    const choices = description!
      .trim()
      .split(/\s*(?:\bor\b|或)\s*/iu)
      .map((choice) => choice.replace(/^["“]|["”]$/gu, ''));
    const literalChoices =
      choices.length >= 2 &&
      choices.every((choice) => /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u.test(choice));
    const rule: Rule | undefined = type
      ? { type }
      : literalChoices
        ? { type: 'string', choices }
        : /原始单位|原单位|一句话|a single sentence|one sentence/iu.test(description!)
          ? { type: 'string' }
          : undefined;
    if (rule) for (const name of names!.split(FIELD_SEPARATOR)) fields.set(name, rule);
  }
  const chinese = new RegExp(
    `(?<![\\w])(${FIELD_GROUP})\\s*(?:须?为|是|应为)\\s*(数字|数值|整数|字符串|布尔值|对象|数组)`,
    'gu',
  );
  for (const [, names, type] of instruction.matchAll(chinese))
    for (const name of names!.split(FIELD_SEPARATOR))
      fields.set(name, { type: FIELD_TYPES[type!]! });
  if (/\bcitations\s*(?:须|应|must)\s*(?:使用|include|use)/iu.test(instruction))
    fields.set('citations', { type: 'array' });
  return fields;
}

function hasType(value: unknown, rule: Rule): boolean {
  if (rule.choices) return typeof value === 'string' && rule.choices.includes(value);
  switch (rule.type) {
    case 'array':
      return Array.isArray(value);
    case 'object':
      return Boolean(object(value));
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return Number.isSafeInteger(value);
    default:
      return typeof value === rule.type;
  }
}

type Decimal = { digits: bigint; scale: number };
type Reading = { value: Decimal; unit: string };

function decimal(text: string): Decimal | undefined {
  const m = /^([+-]?)(\d{1,16})(?:\.(\d{1,10}))?(?:[eE]([+-]?\d{1,2}))?$/u.exec(text.trim());
  if (!m) return;
  const fraction = m[3] ?? '';
  const scale = fraction.length - Number(m[4] ?? 0);
  if (Math.abs(scale) > 24) return;
  return { digits: BigInt(m[1]! + m[2]! + fraction), scale };
}

function combine(a: Decimal, b: Decimal): Decimal {
  const scale = Math.max(a.scale, b.scale);
  return {
    digits: a.digits * 10n ** BigInt(scale - a.scale) - b.digits * 10n ** BigInt(scale - b.scale),
    scale,
  };
}

function renderDecimal({ digits, scale }: Decimal): string {
  if (scale <= 0) return (digits * 10n ** BigInt(-scale)).toString();
  const absolute = (digits < 0n ? -digits : digits).toString().padStart(scale + 1, '0');
  return (digits < 0n ? '-' : '') + absolute.slice(0, -scale) + '.' + absolute.slice(-scale);
}

function measurements(source: string): Map<string, Reading | null> {
  const values = new Map<string, Reading | null>();
  const assignments =
    /(?<![\p{L}\p{N}_])([A-Z][A-Z0-9_]{0,31})[ \t]*(?:=|＝)[ \t]*([+−-]?\d{1,16}(?:\.\d{1,10})?)(?:[ \t]+([\p{L}µμ%°][\p{L}\p{N}µμ%°/²³_-]{0,14}))?(?=[ \t]*(?:[\n,，.。;；)]|$)|[ \t]+and\s)/gu;
  for (const [, name, amount, suffix] of source.matchAll(assignments)) {
    const value = decimal(amount!.replace('−', '-'));
    if (!value) continue;
    const unit = suffix?.normalize('NFC') ?? '';
    const prior = values.get(name!);
    if (
      prior === null ||
      (prior && (prior.unit !== unit || combine(prior.value, value).digits !== 0n))
    )
      values.set(name!, null);
    else values.set(name!, { value, unit });
  }
  return values;
}

function aliases(source: string): Map<string, string | null> {
  const result = new Map<string, string | null>();
  const declarations =
    /(?<![A-Za-z0-9_])([A-Z][A-Z0-9_]{0,31})[ \t]*(?:=|＝|\bis\b|是|为)[ \t]*(?:the[ \t]+)?([a-z][a-zA-Z0-9_]{1,63}|原设置|基准设置|改动后的设置|改动设置)(?=[ \t]*(?:[\n,，.。;；)]|$)|[ \t]+and\s)/gu;
  for (const [, symbol, name] of source.matchAll(declarations)) {
    const field = /^(?:原设置|基准设置)$/u.test(name!)
      ? 'reference'
      : /^(?:改动后的设置|改动设置)$/u.test(name!)
        ? 'changed'
        : name!;
    const prior = result.get(field);
    result.set(field, prior !== undefined && prior !== symbol ? null : symbol!);
  }
  return result;
}

function subtraction(instruction: string): [string, string] | undefined {
  const matches = new Set(
    [
      ...instruction.matchAll(
        /(?<![A-Za-z0-9_])([A-Z][A-Z0-9_]{0,31})(?:\s*(?:减去|减|\b[Mm]inus\b|−)\s*|\s+-\s+)([A-Z][A-Z0-9_]{0,31})(?![A-Za-z0-9_])/gu,
      ),
    ].map(([, left, right]) => `${left}:${right}`),
  );
  if (matches.size !== 1) return;
  const [left, right] = [...matches][0]!.split(':');
  if (left !== right) return [left!, right!];
}

function citationsIn(text: string): string[] {
  return [
    ...new Set(
      [
        ...text.matchAll(
          /(?<![\p{L}\p{N}_.-])([\p{L}\p{N}_.-]{1,160}\.[A-Za-z0-9]{1,12}#(?:page|figure|table|section)=\d{1,6})(?![\w#=-])/gu,
        ),
      ].map((match) => match[1]!),
    ),
  ];
}

function citationSet(source: string, instruction: string): string[] {
  const clause = instruction.match(/\bcitations\b[^。;；\n]{0,240}/iu)?.[0];
  if (!clause || !/(?:exact|actual|原样|确切|准确|实际文件名|逐字)/iu.test(clause)) return [];
  const named = citationsIn(clause);
  if (named.length) return named;
  const anchors = new Set(
    [...clause.matchAll(/#(?:page|figure|table|section)=\d{1,6}/gu)].map((match) => match[0]),
  );
  const known = citationsIn(source);
  if (!anchors.size) return known.length === 1 ? known : [];
  const selected: string[] = [];
  for (const anchor of anchors) {
    const matches = known.filter((citation) => citation.endsWith(anchor));
    if (matches.length !== 1) return [];
    selected.push(matches[0]!);
  }
  return selected;
}

function deterministicEvidence(source: string, instruction: string, fields: Map<string, Rule>) {
  const pair = subtraction(instruction);
  const known = measurements(source);
  const mapping = aliases(source);
  const left = pair && known.get(pair[0]);
  const right = pair && known.get(pair[1]);
  const difference =
    left && right && left.unit === right.unit ? combine(left.value, right.value) : undefined;
  const numerics = new Map<string, Decimal>();
  for (const [key, rule] of fields) {
    const symbol = mapping.get(key);
    const reading = known.get(symbol ?? key);
    if (reading && (rule.type === 'number' || rule.type === 'integer') && symbol !== null)
      numerics.set(key, reading.value);
  }
  const citations = citationSet(source, instruction);
  const unit = difference && left ? left.unit : '';
  const directions = fields.get('direction')?.choices ?? [];
  // Only bind the direction when the user names a subtraction and its comparison enum.
  const direction =
    difference && directions.includes('higher') && directions.includes('lower')
      ? difference.digits > 0n
        ? 'higher'
        : difference.digits < 0n
          ? 'lower'
          : directions.includes('equal')
            ? 'equal'
            : undefined
      : undefined;
  const hints: string[] = [];
  if (numerics.size)
    hints.push(
      '原文中已明确对应的字段数值：' +
        [...numerics].map(([key, value]) => key + '=' + renderDecimal(value)).join('、'),
    );
  if (difference)
    hints.push(
      `原文已核对的定点运算：${pair![0]} − ${pair![1]} = ${renderDecimal(difference)}${unit ? ' ' + unit : ''}。`,
    );
  if (direction) hints.push(`相减方向字段应为 "${direction}"。`);
  if (citations.length) hints.push('引用字段使用这些原文定位：' + JSON.stringify(citations));
  return { numerics, difference, unit, direction, citations, hints };
}

function jsonRecord(text: string, numericFields: ReadonlySet<string>) {
  if (!numericFields.size) {
    const record = object(JSON.parse(text));
    return record ? { record, numbers: new Map<string, string>() } : undefined;
  }
  const rawNumbers = new WeakMap<object, Map<string, string>>();
  const record = object(
    JSON.parse(
      text,
      function (this: unknown, key: string, value: unknown, context?: { source?: string }) {
        const holder = object(this);
        if (holder && numericFields.has(key) && typeof value === 'number') {
          let entries = rawNumbers.get(holder);
          if (!entries) rawNumbers.set(holder, (entries = new Map()));
          entries.set(key, context?.source ?? String(value));
        }
        return value;
      },
    ),
  );
  return record
    ? { record, numbers: rawNumbers.get(record) ?? new Map<string, string>() }
    : undefined;
}

function validateNumeric(numbers: Map<string, string>, field: string, expected: Decimal): boolean {
  const actual = decimal(numbers.get(field) ?? '');
  return Boolean(actual && combine(actual, expected).digits === 0n);
}

export function protectedAnswer(
  messages: readonly AnswerMessage[],
  responseFormat: unknown,
): ProtectedAnswer | null {
  const format = object(responseFormat);
  const apiSchema = format?.type === 'json_schema';
  const lastUser = messages.findLast((message) => message.role === 'user');
  const prompt = (lastUser ? messageText(lastUser) : '').replace(
    /\x60\x60\x60[\s\S]*?\x60\x60\x60/gu,
    '',
  );
  const command = JSON_COMMAND.exec(prompt);
  if (!command && format?.type !== 'json_object' && !apiSchema) return null;
  const instruction = command ? prompt.slice(command.index + command[0].length) : prompt;
  const fields =
    apiSchema || instruction.length > MAX_INFERRED_INSTRUCTION_CHARS
      ? new Map<string, Rule>()
      : typedFields(instruction);
  const schema = apiSchema ? object(object(format.json_schema)?.schema) : undefined;
  if (apiSchema && !schema) throw new Error('缺少 JSON Schema');
  const schemaCheck = schema ? new AjvJsonSchemaValidator().getValidator(schema) : undefined;
  const evidenceFields = new Map(fields);
  for (const [name, property] of Object.entries(object(schema?.properties) ?? {})) {
    const type = object(property)?.type;
    if (type === 'number' || type === 'integer') evidenceFields.set(name, { type });
  }
  const material = messages
    .filter((message) => message.role === 'user' || message.role === 'tool')
    .map(messageText)
    .join('\n');
  const evidence = deterministicEvidence(
    material.length <= MAX_EVIDENCE_CHARS ? material : '',
    prompt.length <= MAX_INFERRED_INSTRUCTION_CHARS ? prompt : '',
    evidenceFields,
  );
  const numericFields = new Set([
    ...evidence.numerics.keys(),
    ...(evidence.difference ? ['difference', 'delta'] : []),
  ]);
  return {
    instructions: [
      '按照原任务仅输出一个有效的 JSON 对象，不能包含 Markdown 代码围栏、额外文字或多余的引用。',
      ...(schema ? ['JSON 必须符合以下结构：' + JSON.stringify(schema)] : []),
      ...evidence.hints,
    ].join('\n'),
    validate(text) {
      let output: ReturnType<typeof jsonRecord>;
      try {
        output = jsonRecord(text, numericFields);
      } catch {
        return ['输出不是有效的 JSON 对象'];
      }
      if (!output) return ['输出不是有效的 JSON 对象'];
      const { record, numbers } = output;
      const errors: string[] = [];
      if (schemaCheck && !schemaCheck(record).valid) errors.push('字段未满足已指定的 JSON Schema');
      for (const [field, rule] of fields)
        if (!Object.hasOwn(record, field) || !hasType(record[field], rule))
          errors.push(`${field} 缺失或类型不符`);
      for (const [field, value] of evidence.numerics)
        if (!validateNumeric(numbers, field, value)) errors.push(`${field} 与原文数值不一致`);
      if (evidence.difference) {
        for (const field of ['difference', 'delta'])
          if (
            (Object.hasOwn(record, field) || fields.has(field)) &&
            !validateNumeric(numbers, field, evidence.difference)
          )
            errors.push(`${field} 与组内定点运算不一致`);
      }
      if (
        evidence.unit &&
        (Object.hasOwn(record, 'unit') || fields.has('unit')) &&
        record.unit !== evidence.unit
      )
        errors.push('unit 与原文单位不一致');
      if (evidence.direction && record.direction !== evidence.direction)
        errors.push('direction 与相减方向不一致');
      if (evidence.citations.length) {
        const citations = record.citations;
        if (
          !Array.isArray(citations) ||
          citations.length !== evidence.citations.length ||
          !evidence.citations.every((citation) => citations.includes(citation))
        )
          errors.push('citations 与要求的原文定位不一致');
      }
      return errors.slice(0, 12);
    },
  };
}
