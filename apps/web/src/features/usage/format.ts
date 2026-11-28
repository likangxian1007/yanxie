import type { ProjectUsage, UsageRange, UsageThreadRow } from '@srh/shared';
import { getLang, locale, tr } from '@/lib/i18n';

/** 课题用量页的格式化与排序（纯函数，format.test.ts 覆盖）。 */

const trim = (v: number) => (v < 100 ? v.toFixed(1).replace(/\.0$/u, '') : String(Math.round(v)));

/**
 * 大数字缩写：中文按万 / 亿（3.6万、1.2亿），英文按 k / M / B（36.7M）。
 * 小于一万（英文一千）时原样显示千分位。
 */
export function formatCompact(n: number, lang: 'zh' | 'en' = getLang()): string {
  if (!Number.isFinite(n)) return '—';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (lang === 'en') {
    if (a < 1e3) return sign + Math.round(a).toLocaleString('en-US');
    // 99.96k 这类四舍五入后进位，换到下一档
    if (a < 999.95e3) return `${sign}${trim(a / 1e3)}k`;
    if (a < 999.95e6) return `${sign}${trim(a / 1e6)}M`;
    return `${sign}${trim(a / 1e9)}B`;
  }
  if (a < 1e4) return sign + Math.round(a).toLocaleString('zh-CN');
  if (a < 9999.5e4) return tr('{n}万', { n: sign + trim(a / 1e4) });
  return tr('{n}亿', { n: sign + trim(a / 1e8) });
}

/** 比例 0–1 → "37%"；null / 非数 → "—"；0 < x < 1% → "<1%" */
export function formatPercent(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  if (x > 0 && x < 0.005) return '<1%';
  return `${Math.round(x * 100)}%`;
}

/** 完整数字（悬停提示用） */
export function formatFull(n: number): string {
  return n.toLocaleString(locale());
}

/** `deepseek/deepseek-chat` → `deepseek-chat`；`openrouter/anthropic/claude-x` → `claude-x` */
export function shortModel(model: string | null | undefined): string {
  if (!model) return '';
  if (model === 'unknown') return tr('未记录模型');
  return model.split('/').pop() || model;
}

/** 「其他」行的来源说明 */
export function noteLabel(note: string | null): string {
  switch (note) {
    case 'library':
      return tr('文献库');
    case 'library-qa':
      return tr('文献问答');
    case 'translation':
      return tr('文献翻译');
    case 'docs-ai':
      return tr('文档 AI');
    case 'research':
      return tr('研究空间');
    case 'report':
      return tr('组会汇报');
    case 'vision':
      return tr('看图识别');
    case 'agent':
      return tr('已删除的会话');
    case 'agent-compact':
      return tr('上下文压缩');
    default:
      return tr('其他调用');
  }
}

export function rangeLabel(range: UsageRange): string {
  return range === '7d' ? tr('最近 7 天') : range === '30d' ? tr('最近 30 天') : tr('全部时间');
}

/** 线程表一行的显示名 */
export function rowLabel(row: UsageThreadRow): string {
  switch (row.kind) {
    case 'coordinator':
      return tr('协调者');
    case 'personal':
      return tr('我的个人会话');
    case 'other':
      return noteLabel(row.note);
    case 'thread':
      return row.title || tr('未命名线程');
  }
}

export type UsageSort = 'share' | 'tokens' | 'credits' | 'recent';

const time = (iso: string | null) => (iso ? Date.parse(iso) : 0);

/** 线程表排序：协调者始终在第一行，其余按所选方式 */
export function sortRows(rows: UsageThreadRow[], sort: UsageSort): UsageThreadRow[] {
  const coord = rows.filter((r) => r.kind === 'coordinator');
  const rest = rows.filter((r) => r.kind !== 'coordinator');
  const cmp: Record<UsageSort, (a: UsageThreadRow, b: UsageThreadRow) => number> = {
    share: (a, b) => b.share - a.share || b.credits - a.credits,
    tokens: (a, b) => b.tokens - a.tokens || b.credits - a.credits,
    credits: (a, b) => b.credits - a.credits || b.tokens - a.tokens,
    recent: (a, b) => time(b.lastActiveAt) - time(a.lastActiveAt),
  };
  return [...coord, ...rest.sort(cmp[sort])];
}

/** 「复制汇总」的纯文本 */
export function usageSummaryText(u: ProjectUsage, projectName: string): string {
  const t = u.totals;
  const lines = [
    tr('{project} · 用量（{range}）', { project: projectName, range: rangeLabel(u.range) }),
    tr('线程：{n}', { n: t.threads }),
    tr('Tokens：{total}（输入 {input}，输出 {output}）', {
      total: formatCompact(t.tokens),
      input: formatCompact(t.input),
      output: formatCompact(t.output),
    }),
    tr('缓存命中率：{rate}', { rate: formatPercent(t.hitRate) }),
    tr('协调者占比：{rate}', { rate: formatPercent(t.coordinatorShare) }),
    tr('消耗积分：{credits}（团队 {team}，个人 {personal}）', {
      credits: formatFull(t.credits),
      team: formatFull(t.creditsTeam),
      personal: formatFull(t.creditsPersonal),
    }),
  ];
  if (u.models.length)
    lines.push(
      tr('按模型：{list}', {
        list: u.models
          .map(
            (m) => `${shortModel(m.model)} ${formatCompact(m.tokens)} (${formatPercent(m.share)})`,
          )
          .join(tr('、')),
      }),
    );
  return lines.join('\n');
}
