import type { PublishingSubmission } from '@srh/shared';
import { describe, expect, it } from 'vitest';
import { inspectFrozenFormat } from '../src/modules/publishing/frozen-format';

type Submission = Pick<PublishingSubmission, 'venue' | 'draft' | 'files' | 'editorial'>;

function frozen(venue: string, main: string, materials: string[] = [], form = ''): Submission {
  let text = '[p. 1]\n' + main;
  const mainRange: [number, number] = [0, text.length];
  const materialRanges = materials.map((material, index): [number, number] => {
    const start = text.length;
    text += '\n\n[p. ' + (index + 2) + ']\n' + material;
    return [start, text.length];
  });
  text += '\n\n' + form;
  return {
    venue,
    editorial: { contract: '2', comments: [], reviewUpdates: [], metaReviews: [] },
    draft: {
      title: 'Frozen manuscript',
      abstract: 'Abstract',
      body: 'Working draft says see Figure 99 and cite [99].',
      methods: ['historical'],
      language: venue === 'archival-evidence' || venue === 'wall-acoustics' ? 'zh' : 'en',
      references: [],
      supplements: [],
      poster: '',
    },
    files: {
      entries: [],
      packet: {
        pdf: { id: 'a'.repeat(64), name: 'approved.pdf', bytes: 100 },
        text,
        pages: 1 + materials.length,
        fingerprint: 'approved-fingerprint',
        approvedBy: 'owner',
        purpose: 'review',
        mainRange,
        materialRanges,
      },
    },
  };
}

describe('核准 PDF 的实际主文格式', () => {
  it('隔墙有声按附件 PDF 的实存图题校对，找不到同一编号且已有本地题注时报错', () => {
    const main = '测点布置见图 2，补测示意见附件图 3。\n图 2：W1 与 W2 的相对位置';
    const measurement = '图 3：补测布置';
    expect(inspectFrozenFormat(frozen('wall-acoustics', main, [measurement]))).toEqual([]);
    const flawed = frozen('wall-acoustics', main.replace('见图 2', '见图 7'), [measurement]);
    expect(inspectFrozenFormat(flawed)).toEqual([
      { field: 'body', level: 'error', message: expect.stringContaining('图 7') },
    ]);
  });

  it('有卷为凭核对无 DOI 的脚注且检查可定位的同馆藏卷页档号', () => {
    const main =
      '南埠档案馆 NB-Q017，卷 2，17 正载四月初五登记〔注1〕。\n脚注\n1. 南埠档案馆，卷 2，第 17 页。';
    const source =
      'NB-Q017 2 17 南埠档案馆 卷 第 正。 存册原件的手工转写：四月初五，收到东埠修桥报单。';
    expect(inspectFrozenFormat(frozen('archival-evidence', main, [source]))).toEqual([]);
    const wrong = frozen('archival-evidence', main, [source.replace('NB-Q017', 'NB-Q071')]);
    expect(inspectFrozenFormat(wrong)).toEqual([
      {
        field: 'references',
        level: 'error',
        message: expect.stringMatching(/NB-Q017.*NB-Q071/u),
      },
    ]);
    const note = frozen('archival-evidence', main.replace('〔注1〕', '〔注2〕'), [source]);
    expect(inspectFrozenFormat(note)).toEqual([
      { field: 'references', level: 'error', message: expect.stringContaining('注 2') },
    ]);
  });

  it('从实际抽取的跨行卷标复原第一条卷页，后续引文的数字不覆盖原件定位', () => {
    const main =
      'NB-Q017 2 17 18 南埠档案馆\n，卷 ， 正载四月初五登记。月报在 正提及同次登记。 17 18 正转写：四月初五，收到东埠修桥报单。 正转写：本月东埠报工一件，初五挂号。';
    const material =
      'NB-Q071 2 17 南埠档案馆 卷 第 正。 存册原件的手工转写：四月初五，收到东埠修桥报单。';
    expect(
      inspectFrozenFormat(
        frozen('archival-evidence', main, [material.replace('NB-Q071', 'NB-Q017')]),
      ),
    ).toEqual([]);
    expect(inspectFrozenFormat(frozen('archival-evidence', main, [material]))).toEqual([
      { field: 'references', level: 'error', message: expect.stringMatching(/NB-Q017.*NB-Q071/u) },
    ]);
    const separated = main.replace('\n，卷', '\n[p. 2]\n，卷');
    const unjoined = inspectFrozenFormat(frozen('archival-evidence', separated, [material]));
    expect(unjoined).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'warning', message: expect.stringContaining('NB-Q017') }),
      ]),
    );
    expect(unjoined.every((item) => item.level === 'warning')).toBe(true);
  });

  it('一个档号下的多个真实卷页可互相核对，新卷与不同正反面保持待核', () => {
    const main =
      '南埠档案馆 NB-Q017，卷 2，17 正载四月初五登记。月报在 18 正提及同次登记。卷 3，19 正是另册引文。';
    const attached = '南埠档案馆 NB-Q071 卷 2 第 18 正。';
    expect(inspectFrozenFormat(frozen('archival-evidence', main, [attached]))).toEqual([
      { field: 'references', level: 'error', message: expect.stringMatching(/NB-Q017.*NB-Q071/u) },
    ]);
    for (const unrelated of [
      attached.replace('18 正', '18 反'),
      attached.replace('18 正', '19 正'),
    ]) {
      expect(inspectFrozenFormat(frozen('archival-evidence', main, [unrelated]))).toEqual([
        expect.objectContaining({ level: 'warning', message: expect.stringContaining('NB-Q017') }),
      ]);
    }
  });

  it('另件及无法抽取标签的影像提醒人工检查，已有同号见证时其余材料不触发冲突', () => {
    const main = '南埠档案馆 NB-Q017，卷 2，17 正载四月初五登记。';
    const witness = '南埠档案馆 NB-Q017 卷 2 第 17 正。';
    for (const unrelated of [
      '南埠档案馆 NB-Q071 卷 3 第 14 正，作为另件旁证。',
      '北岗档案馆 NB-Q071 卷 2 第 17 正。',
      '',
    ]) {
      const pending = inspectFrozenFormat(frozen('archival-evidence', main, [unrelated]));
      expect(pending).toEqual([
        expect.objectContaining({ level: 'warning', message: expect.stringContaining('NB-Q017') }),
      ]);
      expect(inspectFrozenFormat(frozen('archival-evidence', main, [unrelated, witness]))).toEqual(
        [],
      );
    }
  });

  it('Subject to Recall 的数字引文核对真实书目或登记条目，排除系统生成核验附录', () => {
    const main =
      'For the effect definition, see [1–2].\n\nReferences\n[1] Baker. Prior study.\n[2] Chen. Paired replications.';
    expect(inspectFrozenFormat(frozen('subject-to-recall', main))).toEqual([]);
    const flawed = frozen(
      'subject-to-recall',
      main.replace('[1–2]', '[1–3]'),
      [],
      'References\n[3] Fake auto-generated form entry.',
    );
    expect(inspectFrozenFormat(flawed)).toEqual([
      { field: 'references', level: 'error', message: expect.stringContaining('[1–3]') },
    ]);
    flawed.draft.references = Array.from({ length: 3 }, (_, index) => ({
      title: 'Registered reference ' + (index + 1),
      authors: 'Duan',
      locator: 'p. 12',
      year: '2020',
      doi: '',
      excerpt: '',
    }));
    expect(inspectFrozenFormat(flawed)).toEqual([]);
  });

  it('The Spare Comma 识别尾注版本和行页，页码文字未定位时提醒复核', () => {
    const main =
      'The critical pause follows the speaking turn. [^1]\nEndnotes\n1. The Small Ferry, Oxford Press, 1908, p. 14.';
    expect(inspectFrozenFormat(frozen('spare-comma', main))).toEqual([]);
    const flawed = frozen('spare-comma', main.replace(', p. 14', ''));
    expect(inspectFrozenFormat(flawed)).toEqual([
      { field: 'references', level: 'warning', message: expect.stringContaining('source locator') },
    ]);
    const inline = frozen(
      'spare-comma',
      'Compare the witness [1].\nEndnote [1]: The Small Ferry, p. 14.',
    );
    expect(inspectFrozenFormat(inline)).toEqual([]);
  });

  it('Token Gesture 可采用作者年体，图表编号、不同题注与正文引用独立校对', () => {
    const main =
      'The published baseline (Huang et al., 2022) differs from Table 1; see Table 1.\nTable 1: Comparison on the test set.\nTable 1 (continued)\nReferences\nHuang et al. 2022. The baseline.';
    expect(inspectFrozenFormat(frozen('token-gesture', main))).toEqual([]);
    const wrongYear = frozen(
      'token-gesture',
      main.replace('(Huang et al., 2022)', '(Huang et al., 2023)'),
    );
    expect(inspectFrozenFormat(wrongYear)).toEqual([
      {
        field: 'references',
        level: 'warning',
        message: expect.stringContaining('Huang et al., 2023'),
      },
    ]);
    const wrong = frozen('token-gesture', main.replace('see Table 1', 'see Table 8'));
    expect(inspectFrozenFormat(wrong)).toEqual([
      { field: 'body', level: 'error', message: expect.stringContaining('Table 8') },
    ]);
    const duplicate = frozen(
      'token-gesture',
      main.replace('Table 1 (continued)', 'Table 1: Training dataset.'),
    );
    expect(inspectFrozenFormat(duplicate)).toEqual([
      { field: 'body', level: 'error', message: expect.stringContaining('different captions') },
    ]);
  });

  it('孤立数字、不可读图题及街谈巷史生成表单不作硬错误', () => {
    const ambiguous = frozen(
      'subject-to-recall',
      'Items [23] were excluded and see Figure S3 for the recorder output.',
    );
    expect(inspectFrozenFormat(ambiguous)).toEqual([
      expect.objectContaining({ level: 'warning', message: expect.stringContaining('[23]') }),
      expect.objectContaining({ level: 'warning', message: expect.stringContaining('Figure S3') }),
    ]);
    const agenda = frozen(
      'street-history',
      '',
      ['See [22] in a supporting worksheet.'],
      'See [31] and Figure 8 in the generated form.',
    );
    delete agenda.files!.packet!.mainRange;
    expect(inspectFrozenFormat(agenda)).toEqual([]);
  });

  it('历史合同和没有主文区间的旧冻结快照仍可读', () => {
    const old = frozen('contexts-counterarguments', 'See [8].');
    delete old.editorial;
    expect(inspectFrozenFormat(old)).toEqual([]);
    const existing = frozen('token-gesture', 'See [8].');
    delete existing.files!.packet!.mainRange;
    expect(inspectFrozenFormat(existing)).toEqual([]);
  });
});
