import {
  type CitationCheck,
  type PublishingIssue,
  type PublishingSubmission,
  publishingVenue,
  publishingVenueProfile,
} from '@srh/shared';
import type { AppContext } from '../../context';
import { crossrefMeta } from '../library/metadata';
import { acceptFileFormat } from './publication-files';
import { inspectFrozenFormat } from './frozen-format';

function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}
export function containsByline(text: string, authors: PublishingSubmission['authors']) {
  const anonymous = text.normalize('NFKC').toLowerCase();
  for (const a of authors) {
    const name = a.name.normalize('NFKC').trim().toLowerCase();
    const byline = anonymous
      .split('\n')
      .some(
        (line) =>
          line.trim() === name ||
          (/^(?:#+\s*)?(?:作者|署名|authors?|by)\s*[:：]?\s*/iu.test(line.trim()) &&
            line.includes(name)),
      );
    if (anonymous.includes(a.email.toLowerCase()) || (name.length >= 2 && byline)) {
      return true;
    }
  }
  return false;
}
function inspectVenueRules(s: PublishingSubmission, proof: boolean): PublishingIssue[] {
  const profile = publishingVenueProfile(s.venue, s.editorial?.ruleVersion)!;
  const d = s.draft;
  const data = d.venueData;
  const entries = s.files?.entries ?? [];
  const main = entries.find((entry) => entry.role === 'main');
  const issues: PublishingIssue[] = [];
  const add = (field: string, message: string) => issues.push({ field, level: 'error', message });
  if (!data) {
    add('venueData', '请保存刊会稿型与材料说明。');
    return issues;
  }
  const registered = data.track === 'registered-report';
  const revision = ['revision', 'response'].includes(s.stage);
  const rrStage2 = registered && (s.editorial?.rrStage === 2 || s.stage === 'in_principle');
  interface Rule {
    tracks?: string[];
    anonymity?: string;
    phase?: 'stage1' | 'stage2' | 'revision' | 'proof';
  }
  const applies = (rule: Rule) =>
    (!rule.tracks || rule.tracks.includes(data.track)) &&
    (!rule.anonymity || rule.anonymity === data.anonymity) &&
    (!rule.phase ||
      (rule.phase === 'stage1' && registered && !rrStage2) ||
      (rule.phase === 'stage2' && rrStage2) ||
      (rule.phase === 'revision' && revision) ||
      (rule.phase === 'proof' && proof));

  if (!profile.tracks.some((t) => t.id === data.track))
    add('venueData.track', '所选稿型不适用于本刊会。');
  if (!profile.anonymity.some((option) => option.id === data.anonymity))
    add('venueData.anonymity', '请选择本刊会允许的匿名方式。');
  for (const rule of profile.fields)
    if (rule.required && applies(rule) && !data.fields[rule.id]?.trim())
      add('venueData.fields.' + rule.id, '请填写「' + rule.label + '」。');

  for (const rule of profile.files) {
    if (!applies(rule) || (rule.id === 'title-page' && proof)) continue;
    const uploaded = entries.filter((entry) => entry.role === rule.id);
    if (rule.required && !uploaded.length)
      add('files.' + rule.id, '请上传「' + rule.label + '」。');
    if (uploaded.some((entry) => !acceptFileFormat(rule.format, entry.asset.name)))
      add('files.' + rule.id, '「' + rule.label + '」需要 ' + rule.format + ' 文件。');
  }
  if (
    profile.id === 'spare-comma' &&
    main &&
    (revision || proof) &&
    !acceptFileFormat('DOCX / TeX', main.asset.name)
  )
    add(
      'files.main',
      'Editable DOCX or TeX is required for the revision and the production proof.',
    );
  if (
    profile.id === 'archival-evidence' &&
    proof &&
    entries.some((entry) => entry.role === 'evidence' && entry.publish)
  ) {
    if (!entries.some((entry) => entry.role === 'permission'))
      add('files.permission', '公开档案影像前须提供授权或使用依据文件。');
  }
  if (profile.id === 'archival-evidence' && !d.references.length)
    add('references', '请录入可据档号、卷页或件号定位的档案书目。');
  if (profile.id === 'spare-comma' && !d.references.length)
    add('references', 'Enter the source editions and locators cited in the endnotes.');
  if (profile.id === 'token-gesture') {
    const declared = data.fields.mainTextPages ?? '';
    const pages = /^[1-9]\d*$/u.test(declared) ? Number(declared) : 0;
    const limit = (data.track === 'short' ? 4 : 8) + (proof ? 1 : 0);
    if (!pages || pages > limit || (s.files?.packet && pages > s.files.packet.pages))
      add(
        'venueData.fields.mainTextPages',
        'Enter a main text page count between 1 and ' + limit + ' that matches the manuscript.',
      );
  }
  if (profile.id === 'street-history') {
    const program = data.program;
    const matches = (name: string | undefined) =>
      !!name && s.authors.some((a) => normalize(a.name) === normalize(name));
    const name = s.authors.find((a) => a.contact)?.name;
    const isContact = (candidate: string | undefined) =>
      !!name && !!candidate && normalize(candidate) === normalize(name);
    const abstract = data.fields.publicAbstract ?? '';
    const length =
      d.language === 'zh' ? Array.from(abstract).length : abstract.trim().split(/\s+/u).length;
    if (length > (d.language === 'zh' ? 120 : 50))
      add('venueData.fields.publicAbstract', '议程短摘要限中文 120 字或英文 50 词。');
    if (data.track === 'session') {
      if (!isContact(program?.organizer))
        add('venueData.program.organizer', '专题组织者须为本稿投稿联系人。');
      if (!matches(program?.chair))
        add('venueData.program.chair', '请填写已加入提案作者名单的主席。');
      const presentations = program?.presentations ?? [];
      if (presentations.length < 2)
        add('venueData.program.presentations', '专题须包含 2–4 项分报告。');
      for (const [i, entry] of presentations.entries()) {
        const path = 'venueData.program.presentations.' + i;
        if (!entry.title || !entry.abstract) add(path, '请填写分报告标题和摘要。');
        if (!entry.presenters.length || !entry.presenters.every(matches))
          add(path, '请填写已加入提案作者名单的分报告发言人。');
      }
    } else if (!isContact(program?.presenter)) {
      add('venueData.program.presenter', '请填写提交海报的个人报告人，姓名应与投稿联系人一致。');
    }
  }
  return issues;
}
export function inspectDraft(s: PublishingSubmission, proof = false): PublishingIssue[] {
  const { draft: d } = s,
    venue = publishingVenue(s.venue)!;
  const v2 = Boolean(s.editorial);
  const body = v2 ? (s.files?.packet?.text ?? d.body) : d.body;
  const issues: PublishingIssue[] = [];
  const add = (field: string, message: string, level: PublishingIssue['level'] = 'error') =>
    issues.push({ field, level, message });
  if (!d.title.trim()) add('title', '请填写稿件标题。');
  if (d.abstract.trim().length < 30)
    add('abstract', '摘要需概述问题、已有材料及发现（至少 30 个字符）。');
  const prose = body
    .split('\n')
    .filter((line) => !/^\s*#|^\s*$/.test(line))
    .join(' ')
    .trim();
  if (!v2 && prose.length < (venue.kind === 'forum' ? 100 : 220))
    add('body', '请补充已有研究、方法和发现，再提交匿名稿。');
  if (venue.kind === 'forum' && body.length > 12000) add('body', '扩展摘要限 12000 个字符。');
  if (venue.language !== 'both' && venue.language !== d.language)
    add('language', '请选择本刊使用的稿件语言。');
  if (prose.length > 80) {
    const han = (prose.match(/\p{Script=Han}/gu) ?? []).length;
    if ((d.language === 'zh' && han < 12) || (d.language === 'en' && han > prose.length / 3))
      add('body', '正文语言与稿件语言不一致。');
  }
  const anonymous = [
    d.title,
    d.abstract,
    body,
    ...(!v2 ? d.supplements.flatMap((x) => [x.title, x.text]) : []),
    ...d.references.map((r) => r.excerpt),
  ].join('\n');
  if (
    !proof &&
    (!v2 || d.venueData?.anonymity === 'double') &&
    containsByline(anonymous, s.authors)
  )
    add('body', '匿名稿含有署名或作者邮箱，请移至署名页。');
  if (
    proof &&
    venue.id === 'limited-observations' &&
    (!d.secondaryAbstract ||
      d.secondaryAbstract.trim().length < 30 ||
      !/[a-z]{3}/iu.test(d.secondaryAbstract))
  )
    add('secondaryAbstract', '请在校样中补齐英文摘要。');
  if (
    proof &&
    venue.id === 'modest-results' &&
    !/(?:materials?|data) availability[:.\s-]+(?:\*\*)?[\p{L}][^\n]{12,}|(?:materials?|data|records) (?:are|is) (?:unavailable|available |restricted|confidential|included|provided)/iu.test(
      d.body,
    )
  )
    add('body', 'Please include a material availability statement in your proof.');
  if (!v2 && venue.kind === 'journal' && body.length > 75000)
    add('body', '本刊正文上限为 75000 个字符。');
  if (!v2 && venue.kind === 'conference' && body.length > 65000)
    add('body', '会议全文上限为 65000 个字符。');
  if (!d.methods.length) add('methods', '请选择研究方法。');
  const sections = (v2 ? [] : d.body.split(/^#{1,4}\s+/gmu)).slice(1);
  if (sections.some((section) => !section.trim().includes('\n')))
    add('body', '正文中有未填写的章节，请补齐内容或删除空标题。');
  if (venue.id === 'field-and-folio' && d.references.length && !/\[\^\d+\]/u.test(d.body))
    add('references', '本刊采用脚注。请用 [^1] 等编号将原文位置与书目相连。');
  if (!v2 && d.methods.includes('historical') && !d.references.length && !d.supplements.length)
    add('references', '请附卷页、档号或可定位的原始材料。');
  const citationNumbers = new Set<number>();
  for (const m of v2 ? [] : body.matchAll(/\[(\d+(?:\s*[,，–-]\s*\d+)*)\]|\[\^(\d+)\]/gu)) {
    const numbers = (m[1] ?? m[2] ?? '').split(/\s*[,，]\s*/u);
    for (const part of numbers) {
      const [a, b] = part.split(/[–-]/u).map(Number);
      if (a === undefined) continue;
      if (
        a < 1 ||
        a > d.references.length ||
        (b !== undefined && (b < a || b > d.references.length))
      )
        add('references', '引文 ' + m[0] + ' 没有对应书目。');
      for (let i = a; i <= Math.min(b ?? a, d.references.length); i++) citationNumbers.add(i);
    }
  }
  for (const [i, r] of d.references.entries()) {
    const field = 'references.' + i;
    if (!r.title.trim() || !r.authors.trim() || !r.locator.trim())
      add(field, '请填写来源题名、作者或馆藏机构，以及页码、段落、档号或其他位置。');
    if (r.doi && !/^10\.\d{4,9}\/\S+$/iu.test(r.doi)) add(field, '请核对 DOI 的写法。');
    if (
      !v2 &&
      !citationNumbers.has(i + 1) &&
      !d.body.includes(r.title) &&
      !(r.authors && r.year && d.body.includes(r.authors) && d.body.includes(r.year))
    )
      add(field, '请在正文标明引用位置，例如 [' + (i + 1) + ']。');
  }
  for (const [i, a] of (v2 ? [] : d.supplements).entries())
    if (!a.title.trim() || !a.text.trim()) add('supplements.' + i, '请填写附件名称及可阅读内容。');
  const labels = new Set(
    [...d.body.matchAll(/^\s*(?:#+\s*)?(图|表|Figure|Table)\s*(\d+)\s*[:：.．—\s]/gimu)].map(
      (m) => m[1]!.toLowerCase() + m[2],
    ),
  );
  for (const m of v2 ? [] : d.body.matchAll(/(?:见|参见|see\s+)(图|表|Figure|Table)\s*(\d+)/giu)) {
    if (!labels.has(m[1]!.toLowerCase() + m[2]))
      add('body', '找不到 ' + m[1] + m[2] + ' 的图题或表题。');
  }
  if (!s.authors.every((a) => a.userId && a.approved) || s.pendingAuthors)
    add('authors', '全体作者须先确认当前署名和顺序。');
  if (v2) issues.push(...inspectVenueRules(s, proof), ...inspectFrozenFormat(s));
  return issues;
}
export async function checkReferences(
  ctx: AppContext,
  s: PublishingSubmission,
): Promise<CitationCheck[]> {
  const results: CitationCheck[] = [];
  for (let start = 0; start < s.draft.references.length; start += 5) {
    const checks = await Promise.all(
      s.draft.references.slice(start, start + 5).map(async (r, i): Promise<CitationCheck> => {
        const check: CitationCheck = {
          index: start + i,
          metadata: 'unverified',
          source: r.locator.trim() && r.excerpt.trim() ? 'located' : 'unverified',
          note: r.excerpt.trim()
            ? '作者提供定位与摘录，支持程度由外审核对。'
            : '请提供定位；原文尚待核对。',
        };
        if (r.doi && /^10\.\d{4,9}\/\S+$/iu.test(r.doi)) {
          try {
            const meta = await crossrefMeta(r.doi, ctx.config.CROSSREF_MAILTO);
            if (meta?.title) {
              const actual = normalize(meta.title),
                expected = normalize(r.title);
              const listed = normalize(r.authors),
                matchAuthor =
                  meta.authors.length === 0 ||
                  meta.authors.some((a) =>
                    [a.family, a.name].some((n) => n && listed.includes(normalize(n))),
                  );
              check.metadata =
                actual === expected &&
                matchAuthor &&
                (!r.year || !meta.year || r.year === String(meta.year))
                  ? 'matched'
                  : 'mismatch';
              if (check.metadata === 'mismatch')
                check.note =
                  'DOI 登记为 ' +
                  meta.title +
                  ' (' +
                  (meta.year ?? '—') +
                  ')，请核对作者、题名和年份。';
            }
          } catch {
            check.note = '外部书目服务暂不可用，可补充原文定位。';
          }
        }
        return check;
      }),
    );
    results.push(...checks);
  }
  return results;
}
