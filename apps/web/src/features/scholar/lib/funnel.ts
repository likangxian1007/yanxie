import { scholarPaperKeys, type Paper, type ScholarFunnelPaper } from '@srh/shared';

/** 卡片上一篇论文的导入参数：arXiv 号优先（PDF 稳定、带 LaTeX 源码），其次 DOI，最后开放获取 PDF */
export function importInputFor(
  p: ScholarFunnelPaper,
): { kind: 'arxiv' | 'doi' | 'url'; value: string } | null {
  if (p.arxiv) return { kind: 'arxiv', value: p.arxiv };
  if (p.doi) return { kind: 'doi', value: p.doi };
  if (p.oaPdf) return { kind: 'url', value: p.oaPdf };
  return null;
}

/** 按当前文献库实时对照：卡片第 i 篇 → 文献库里的论文（没有为 undefined） */
export function matchLibrary(
  cards: ScholarFunnelPaper[],
  library: Pick<Paper, 'id' | 'doi' | 'arxivId' | 'archivedAt'>[] | undefined,
): (Pick<Paper, 'id'> | undefined)[] {
  const index = new Map<string, (typeof library & object)[number]>();
  for (const p of library ?? []) {
    if (p.archivedAt) continue;
    for (const k of scholarPaperKeys({ doi: p.doi, arxivId: p.arxivId })) index.set(k, p);
  }
  return cards.map((c) => {
    for (const k of scholarPaperKeys(c)) {
      const hit = index.get(k);
      if (hit) return hit;
    }
    return undefined;
  });
}

/** 「Vaswani 等 · 2017 · NeurIPS」 */
export function paperMeta(p: ScholarFunnelPaper, etAl: string): string {
  const named = p.authors.filter((a) => !/^等 \d+ 人$/u.test(a));
  const first = named[0];
  const who = first ? (p.authors.length > 1 ? `${first} ${etAl}` : first) : null;
  return [who, p.year, p.venue].filter(Boolean).join(' · ');
}

/** 漏斗每一层占第一层的比例（0~1），第一层为 0 时全是 0 */
export function funnelRatios(steps: number[]): number[] {
  const top = steps[0] ?? 0;
  return steps.map((n) => (top > 0 ? Math.max(0, Math.min(1, n / top)) : 0));
}

/** 12345 → 1.2 万 / 12.3k（引用数用） */
export function compactCount(n: number, lang: 'zh' | 'en'): string {
  if (lang === 'zh') {
    if (n >= 10_000) return `${(n / 10_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/u, '')} 万`;
    return String(n);
  }
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/u, '')}k`;
  return String(n);
}
