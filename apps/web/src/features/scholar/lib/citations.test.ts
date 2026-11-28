import { describe, expect, it } from 'vitest';
import { citationNumber, classifyTarget, encodeCitations } from './citations';

describe('encodeCitations', () => {
  it('numbers link citations and library passages in order of first appearance', () => {
    const { markdown, citations } = encodeCitations(
      'Transformer 用自注意力 [[Vaswani et al. 2017]](#ppr_01JABC) [vaswani2017attention, p.4 ¶2]。' +
        '数据见 [[results.csv]](#fil_01JX)，背景见 [[OpenAI 博客]](https://openai.com/blog/x)；' +
        '再次引用 [[Vaswani et al. 2017]](#ppr_01JABC)，以及 [[张三的消息]](#msg_01JM)。',
    );
    expect(citations.map((c) => [c.n, c.kind, c.target])).toEqual([
      [1, 'paper', 'ppr_01JABC'],
      [2, 'passage', 'vaswani2017attention'],
      [3, 'file', 'fil_01JX'],
      [4, 'web', 'https://openai.com/blog/x'],
      [5, 'message', 'msg_01JM'],
    ]);
    expect(citations[1]).toMatchObject({ page: 4, para: 2 });
    expect(markdown).toContain('[1](#srh-cite-1) [2](#srh-cite-2)');
    expect(markdown).toContain('再次引用 [1](#srh-cite-1)');
    expect(markdown).not.toContain('[[');
  });

  it('leaves ordinary links, bare page markers and code untouched', () => {
    const text =
      '见 [线程](#thr_01J) 和 [官网](https://a.org)。单篇问答写法 [p.3 ¶1] 不算。\n\n```\n[[x]](#ppr_01J)\n```\n行内 `[[y]](#fil_01J)`';
    const { markdown, citations } = encodeCitations(text);
    expect(citations).toEqual([]);
    expect(markdown).toBe(text);
  });

  it('ignores unknown targets and keeps them as written', () => {
    const { citations, markdown } = encodeCitations('[[x]](javascript:alert(1)) [[y]](#foo)');
    expect(citations).toEqual([]);
    expect(markdown).toContain('[[y]](#foo)');
  });

  it('classifies targets', () => {
    expect(classifyTarget('#doc_01J#sec-2')).toEqual({ kind: 'object', target: 'doc_01J#sec-2' });
    expect(classifyTarget('#dec_01J')).toEqual({ kind: 'message', target: 'dec_01J' });
    expect(classifyTarget('ftp://x')).toBeNull();
    expect(citationNumber('#srh-cite-3')).toBe(3);
    expect(citationNumber('#srh-cite-0')).toBeNull();
    expect(citationNumber('#thr_1')).toBeNull();
  });
});
