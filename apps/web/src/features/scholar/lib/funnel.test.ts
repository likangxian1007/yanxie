import { describe, expect, it } from 'vitest';
import type { ScholarFunnelPaper } from '@srh/shared';
import { compactCount, funnelRatios, importInputFor, matchLibrary, paperMeta } from './funnel';

const card = (over: Partial<ScholarFunnelPaper>): ScholarFunnelPaper => ({
  title: 'T',
  authors: [],
  year: null,
  venue: null,
  doi: null,
  arxiv: null,
  url: null,
  oaPdf: null,
  citations: null,
  abstract: null,
  libraryPaperId: null,
  ...over,
});

describe('scholar funnel helpers', () => {
  it('prefers arXiv, then DOI, then the open-access PDF for import', () => {
    expect(importInputFor(card({ arxiv: '1706.03762', doi: '10.1/x' }))).toEqual({
      kind: 'arxiv',
      value: '1706.03762',
    });
    expect(importInputFor(card({ doi: '10.1/x', oaPdf: 'https://a/x.pdf' }))?.kind).toBe('doi');
    expect(importInputFor(card({ oaPdf: 'https://a/x.pdf' }))?.kind).toBe('url');
    expect(importInputFor(card({}))).toBeNull();
  });

  it('matches the live library by DOI or arXiv id, ignoring archived papers', () => {
    const lib = [
      { id: 'ppr_a', doi: null, arxivId: '1706.03762', archivedAt: null },
      { id: 'ppr_b', doi: '10.1/X', arxivId: null, archivedAt: null },
      { id: 'ppr_c', doi: '10.1/gone', arxivId: null, archivedAt: '2026-01-01' },
    ];
    const m = matchLibrary(
      [
        card({ doi: '10.48550/arxiv.1706.03762' }),
        card({ doi: '10.1/x' }),
        card({ doi: '10.1/gone' }),
        card({ title: 'none' }),
      ],
      lib,
    );
    expect(m.map((x) => x?.id)).toEqual(['ppr_a', 'ppr_b', undefined, undefined]);
  });

  it('formats meta, ratios and counts', () => {
    expect(
      paperMeta(card({ authors: ['Vaswani', 'Shazeer'], year: 2017, venue: 'NeurIPS' }), '等'),
    ).toBe('Vaswani 等 · 2017 · NeurIPS');
    expect(paperMeta(card({ authors: ['等 9 人'], year: 2020 }), 'et al.')).toBe('2020');
    expect(funnelRatios([40, 20, 10, 0])).toEqual([1, 0.5, 0.25, 0]);
    expect(funnelRatios([0, 0])).toEqual([0, 0]);
    expect(compactCount(123456, 'zh')).toBe('12 万');
    expect(compactCount(15000, 'zh')).toBe('1.5 万');
    expect(compactCount(1500, 'en')).toBe('1.5k');
    expect(compactCount(999, 'en')).toBe('999');
  });
});
