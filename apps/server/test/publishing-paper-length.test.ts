import { describe, expect, it } from 'vitest';
import { checkConferencePaper } from '../src/modules/publishing/paper-length';
import { tinyPdf } from './library/util';

const line = (text: string, x = 72, y = 700) => ({ text, x, y, size: 12 });
const narrative = (page: number) => [
  line('Main argument and experiment description on page ' + page),
];
const main = (count: number) => Array.from({ length: count }, (_, index) => narrative(index + 1));

describe('Token Gesture 原始 PDF 正文页数', () => {
  it('核对真实正文页，计入分界前的无文字页并拒绝短文少报', async () => {
    const source = tinyPdf([
      ...main(3),
      [],
      ...main(2),
      [line('References'), line('[1] An article', 72, 670)],
    ]);
    await expect(checkConferencePaper(source, 'short', '3', false)).rejects.toMatchObject({
      code: 'validation_failed',
      message: expect.stringContaining('6 main-text page(s)'),
    });
    await expect(checkConferencePaper(source, 'long', '6', false)).resolves.toBeUndefined();
  });

  it('正文与书目同页时计入该页，后续书目与附录不计入正文', async () => {
    const source = tinyPdf([
      ...main(3),
      [
        line('The final reported result is positive.', 54, 651),
        line('References', 330, 700),
        line('[1] A full bibliographic entry can start in the right column.', 330, 675),
      ],
      [line('[2] Another citation continues on a separate page.')],
      [
        line('Appendix A: Materials'),
        line('Additional checks and reproduced source tables.', 72, 660),
      ],
      [],
    ]);
    await expect(checkConferencePaper(source, 'short', '4', false)).resolves.toBeUndefined();
    await expect(checkConferencePaper(source, 'short', '3', false)).rejects.toMatchObject({
      code: 'validation_failed',
      message: expect.stringContaining('4 main-text page(s)'),
    });
  });

  it('页脚和重复页眉不算正文，真实书目页两栏中的内容仍属书目', async () => {
    const chrome = (page: number) => [
      line('Token Gesture technical manuscript', 72, 767),
      line('Page ' + page + ' of 4', 295, 20),
    ];
    const source = tinyPdf([
      ...main(3).map((rows, index) => [...rows, ...chrome(index + 1)]),
      [
        ...chrome(4),
        line('Bibliography', 52, 690),
        line('[1] Doe. Study and evidence of all sites.', 52, 666),
        line('[2] The next reference placed in the right column.', 330, 700),
      ],
    ]);
    await expect(checkConferencePaper(source, 'short', '3', false)).resolves.toBeUndefined();
  });

  it('终稿各多一页，超出终稿限额仍拒绝', async () => {
    for (const [track, submissionLimit] of [
      ['short', 4],
      ['long', 8],
    ] as const) {
      const cameraReady = tinyPdf([...main(submissionLimit + 1), [line('Appendix A: Code')]]);
      await expect(
        checkConferencePaper(cameraReady, track, String(submissionLimit + 1), false),
      ).rejects.toMatchObject({
        code: 'validation_failed',
        message: expect.stringContaining('submission limit is ' + submissionLimit),
      });
      await expect(
        checkConferencePaper(cameraReady, track, String(submissionLimit + 1), true),
      ).resolves.toBeUndefined();
      const tooLong = tinyPdf(main(submissionLimit + 2));
      await expect(
        checkConferencePaper(tooLong, track, String(submissionLimit + 2), true),
      ).rejects.toMatchObject({
        code: 'validation_failed',
        message: expect.stringContaining('camera-ready limit is ' + (submissionLimit + 1)),
      });
    }
  });

  it('正文句子里的 References 不作分界，错误分界后的编号正文须调整', async () => {
    const inBody = tinyPdf([...main(2), [line('See References for the records.')], ...main(2)]);
    await expect(checkConferencePaper(inBody, 'short', '3', false)).rejects.toMatchObject({
      code: 'validation_failed',
      message: expect.stringContaining('5 main-text page(s)'),
    });
    const misplaced = tinyPdf([...main(3), [line('References')], [line('4 Results')]]);
    await expect(checkConferencePaper(misplaced, 'short', '3', false)).rejects.toMatchObject({
      code: 'validation_failed',
      message: expect.stringContaining('numbered main section'),
    });
  });
});
