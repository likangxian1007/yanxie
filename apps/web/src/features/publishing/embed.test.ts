import { describe, expect, it } from 'vitest';
import { embedPublishingPath } from './publishing-href';

describe('embedPublishingPath', () => {
  it('不在课题里时保持顶层地址（外部链接、邮件里的链接）', () => {
    expect(embedPublishingPath(undefined, '/press/token-gesture')).toBe('/press/token-gesture');
    expect(embedPublishingPath(undefined, '/publishing')).toBe('/publishing');
  });

  it('课题里打开时，刊会、投稿、稿件都换成课题下的地址', () => {
    expect(embedPublishingPath('p1', '/press')).toBe('/p/p1/press');
    expect(embedPublishingPath('p1', '/press?lang=en')).toBe('/p/p1/press?lang=en');
    expect(embedPublishingPath('p1', '/press/street-history/a1#poster')).toBe(
      '/p/p1/press/street-history/a1#poster',
    );
    expect(embedPublishingPath('p1', '/submit/token-gesture/new?type=short')).toBe(
      '/p/p1/submit/token-gesture/new?type=short',
    );
    expect(embedPublishingPath('p1', '/publishing/submissions/s1')).toBe(
      '/p/p1/publishing/submissions/s1',
    );
  });

  it('账号下全部稿件对应 publishing/all，不和课题稿件混在一起', () => {
    expect(embedPublishingPath('p1', '/publishing')).toBe('/p/p1/publishing/all');
    expect(embedPublishingPath('p1', '/publishing?queue=draft')).toBe(
      '/p/p1/publishing/all?queue=draft',
    );
  });

  it('其他地址原样保留', () => {
    expect(embedPublishingPath('p1', '/login?next=%2Fp')).toBe('/login?next=%2Fp');
    expect(embedPublishingPath('p1', '/pressroom')).toBe('/pressroom');
    expect(embedPublishingPath('p1', '/p/p2/publishing')).toBe('/p/p2/publishing');
  });
});
