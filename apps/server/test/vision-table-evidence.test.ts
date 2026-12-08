import { describe, expect, it } from 'vitest';
import {
  mentionsTable,
  parseOcrTsv,
  tableComparison,
  type OcrWord,
} from '../src/agents/vision/table-evidence';

function table(): OcrWord[] {
  return [
    ['Calibration round', 12, 5, 102],
    ['Group', 12, 37, 40],
    ['Displacement', 148, 37, 87],
    ['(mm)', 242, 37, 29],
    ['Alpha', 13, 67, 37],
    ['−0.021', 149, 67, 47],
    ['Beta', 12, 97, 35],
    ['−0.025', 149, 97, 46],
    ['Notes', 12, 175, 37],
  ].map(([text, left, top, width]) => ({
    text: String(text),
    left: Number(left),
    top: Number(top),
    width: Number(width),
    height: 13,
    confidence: 96,
  }));
}

describe('本地 OCR 表格比较证据', () => {
  it('区分数据表和照片中桌子的普通描述', () => {
    expect(mentionsTable('compare the height of the table and the chair')).toBe(false);
    expect(mentionsTable('compare the measurements in the table')).toBe(true);
    expect(mentionsTable('a table with a group column and several rows')).toBe(true);
  });

  it('按纵向对齐定位同一列，保留原单位并比较负的小数', () => {
    const words = table().reverse();
    const result = tableComparison(words, '请比较 Alpha 和 Beta 的位移方向与单位。');
    expect(result).toContain('Alpha 为 −0.021 mm');
    expect(result).toContain('Beta 为 −0.025 mm');
    expect(result).toContain('Alpha 高于 Beta');
    expect(tableComparison(words, '比较 Alpha 和 Gamma')).toBeUndefined();
  });

  it('置信度不足、非表格词流、单位冲突和两个匹配表格时都保留不确定性', () => {
    const words = table();
    expect(
      tableComparison(
        words.map((word) => (word.text === '−0.025' ? { ...word, confidence: 72 } : word)),
        'Alpha vs Beta',
      ),
    ).toBeUndefined();
    expect(
      tableComparison(
        words.map((word) => (word.text === '−0.025' ? { ...word, text: '−0.025 cm' } : word)),
        'Alpha vs Beta',
      ),
    ).toBeUndefined();
    expect(
      tableComparison(
        words.map((word) => ({
          ...word,
          left: 10,
          top: words.indexOf(word) * 35,
        })),
        'Alpha vs Beta',
      ),
    ).toBeUndefined();
    expect(
      tableComparison(
        [
          ...words,
          ...words.map((word) => ({
            ...word,
            top: word.top + 220,
          })),
        ],
        'Alpha vs Beta',
      ),
    ).toBeUndefined();
  });

  it('TSV 保留字框置信度，按行提供 OCR 原证据', () => {
    const record = parseOcrTsv(
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n' +
        '4\t1\t1\t1\t1\t0\t0\t0\t200\t20\t-1\t\n' +
        '5\t1\t1\t1\t1\t1\t4\t2\t35\t10\t95.5\tGroup\n' +
        '5\t1\t1\t1\t1\t2\t70\t2\t55\t10\t99\tSpeed\n' +
        '5\t1\t1\t1\t2\t1\t4\t24\t10\t10\t90\tB',
    );
    expect(record.text).toBe('Group Speed\nB');
    expect(record.words[0]).toEqual({
      text: 'Group',
      left: 4,
      top: 2,
      width: 35,
      height: 10,
      confidence: 95.5,
    });
  });
});
