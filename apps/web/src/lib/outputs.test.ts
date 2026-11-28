import { describe, expect, it } from 'vitest';
import { outputHref } from './outputs';

describe('outputHref', () => {
  it('普通文件产出走下载地址', () => {
    const r = outputHref('p1', { id: 'o1', kind: 'file', ref: 'fil_1', title: 'a.csv' });
    expect(r.external).toBe(true);
    expect(r.href).toContain('/api/v1/projects/p1/files/fil_1?download=1');
  });

  it('agent 把 Notebook id 标成 file 产出时，链到 Notebook 页而不是 404 的下载地址', () => {
    expect(outputHref('p1', { id: 'o1', kind: 'file', ref: 'nb_1', title: 'nb' })).toEqual({
      href: '/p/p1/notebooks/nb_1',
      external: false,
    });
  });

  it('agent 把文档 id 标成 file 产出时，链到文档页', () => {
    expect(outputHref('p1', { id: 'o1', kind: 'file', ref: 'doc_1', title: 'd' })).toEqual({
      href: '/p/p1/docs/doc_1',
      external: false,
    });
  });
});
