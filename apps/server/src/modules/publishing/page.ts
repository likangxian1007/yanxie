import { and, eq } from 'drizzle-orm';
import { publishingVenue, publishingVenueBatch, publicationCitations } from '@srh/shared';
import type { AppContext } from '../../context';
import { pressArticles } from '../../db/schema';

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function meta(name: string, value: string) {
  return '<meta name="' + name + '" content="' + escape(value) + '" />';
}

/** Serve metadata from the published snapshot while keeping its original imprint and address. */
export async function publicPressPage(ctx: AppContext, shell: string, url: string) {
  const [path = '', search] = url.split('?', 2);
  const [, , venueId, id, ...extra] = path.replace(/\/$/u, '').split('/');
  const v = venueId ? publishingVenue(venueId) : undefined;
  const baseUrl = ctx.config.PUBLIC_URL.replace(/\/$/u, '');
  const tags = [meta('application-name', '研协出版'), meta('referrer', 'no-referrer')];
  let canonicalPath = v ? '/press/' + encodeURIComponent(v.id) : '/press';
  let title = v?.name ?? '期刊与会议 | 研协';
  const requestedEdition = new URLSearchParams(search).get('edition');
  const batch =
    v && !id && requestedEdition ? publishingVenueBatch(v.id, requestedEdition) : undefined;
  if (batch) {
    canonicalPath += '?edition=' + encodeURIComponent(batch.id);
    title += ' · ' + batch.id;
  }
  let description = v?.brief ?? '学术期刊、会议论文集与公开日程。';
  let status = 200;

  if (extra.length || (venueId && !v)) status = 404;
  if (v && id && !extra.length) {
    const [row] = await ctx.db.db
      .select({ article: pressArticles.article })
      .from(pressArticles)
      .where(and(eq(pressArticles.venue, v.id), eq(pressArticles.id, id)));
    if (!row) status = 404;
    else {
      const a = row.article;
      const imprint = publishingVenue(a.venue) ?? v;
      canonicalPath = '/press/' + encodeURIComponent(imprint.id) + '/' + encodeURIComponent(a.id);
      title = a.title + ' | ' + imprint.name;
      description = a.abstract;
      const pdf = a.mainFile
        ? baseUrl +
          '/api/v1/publishing/venues/' +
          encodeURIComponent(imprint.id) +
          '/articles/' +
          encodeURIComponent(a.id) +
          '/assets/' +
          a.mainFile.id
        : undefined;
      tags.push(
        ...publicationCitations(imprint, a, pdf).map(([name, content]) => meta(name, content)),
      );
    }
  }
  if (status === 404) {
    title = '未找到公开作品 | 研协出版';
    description = '';
  } else {
    tags.push('<link rel="canonical" href="' + escape(baseUrl + canonicalPath) + '" />');
  }
  const head =
    '<title>' +
    escape(title) +
    '</title>\n' +
    meta('description', description) +
    '\n' +
    tags.join('\n');
  const html = shell
    .replace(/<title>[^<]*<\/title>/iu, '')
    .replace(/<meta\s+name="description"[^>]*>/iu, '')
    .replace('</head>', () => head + '\n</head>');
  return { html, status };
}
