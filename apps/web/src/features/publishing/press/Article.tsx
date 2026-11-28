import { PublicationHead } from './PublicationHead';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router';
import { Link } from '../embed';
import { Download, Quote } from 'lucide-react';
import { publishingVenue, type PublishedArticle } from '@srh/shared';
import { Button, Markdown } from '@/components/ui';
import { ApiRequestError, api, resolveApiUrl } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { absoluteUrl } from '@/lib/base-path';
import {
  articleCategory,
  calendarDate,
  issueLabel,
  publicArticlePath,
  type Edition,
} from './catalogue';
export function Article({ e, id }: { e: Edition; id: string }) {
  const { venue: routeVenue, tx: t } = e;
  const path = '/publishing/venues/' + routeVenue.id + '/articles/' + encodeURIComponent(id);
  const q = useQuery({
    queryKey: ['press', routeVenue.id, id],
    queryFn: ({ signal }) => api.get<PublishedArticle>(path, { signal }),
    retry: (count, error) =>
      (!(error instanceof ApiRequestError) || error.status !== 404) && count < 2,
  });
  const [copy, setCopy] = useState<'copied' | 'manual' | null>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (q.data && hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash, q.data]);
  if (q.isPending)
    return (
      <main className="ed-wrap ed-body" id="press-content" role="status">
        {t('正在载入全文…', 'Loading article…')}
      </main>
    );
  if (q.error) {
    const missing = q.error instanceof ApiRequestError && q.error.status === 404;
    return (
      <main className="ed-wrap ed-body" id="press-content" role="alert">
        <PublicationHead lang={e.lang} title={t('未找到公开作品', 'Publication not found')} />
        <h1>
          {missing
            ? t('未找到公开作品', 'Publication not found')
            : t('暂时无法载入全文', 'The article is unavailable')}
        </h1>
        {missing ? (
          <Link className="ed-link" to={e.href('home')}>
            {t('返回刊会', 'Back to publication')}
          </Link>
        ) : (
          <Button onClick={() => void q.refetch()}>{t('重试', 'Retry')}</Button>
        )}
      </main>
    );
  }
  const a = q.data;
  const v = publishingVenue(a.venue) ?? routeVenue;
  const canonical = publicArticlePath(v.id, a.id);
  const editionQuery = a.program?.batchId ? { edition: a.program.batchId } : undefined;
  const authors = a.authors.map((x) => x.name).join(', ');
  const cite =
    authors +
    '. ' +
    a.title +
    '. ' +
    v.name +
    ', ' +
    a.issue +
    ' (' +
    a.publishedAt.slice(0, 10) +
    '). ' +
    absoluteUrl(canonical);
  const asset = (file: NonNullable<PublishedArticle['mainFile']>) => (
    <a
      className="ed-file"
      href={resolveApiUrl(path + '/assets/' + encodeURIComponent(file.id))}
      download={file.name}
    >
      <Download size={15} />
      {file.name}
    </a>
  );
  const posterFiles = a.supplements.filter((item) => item.role === 'poster' && item.file);
  const otherSupplements = a.supplements.filter((item) => item.role !== 'poster');
  const hasPoster = a.poster.trim().length > 0 || posterFiles.length > 0;
  const showFullText = a.body.trim().length > 0 && a.body.trim() !== a.abstract.trim();
  const issue = issueLabel(a.issue, e.lang);
  const url = absoluteUrl(canonical);
  const published = new Intl.DateTimeFormat(e.lang === 'zh' ? 'zh-CN' : 'en', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(a.publishedAt));
  const abstractVolume = v.kind === 'forum';
  const genre = abstractVolume
    ? t('会议摘要', 'Meeting abstract')
    : v.kind === 'conference'
      ? t('会议论文', 'Conference paper')
      : articleCategory(a, e);
  const refsTitle =
    e.profile.id === 'spare-comma'
      ? t('尾注', 'Endnotes')
      : e.profile.id === 'archival-evidence'
        ? t('注释与征引', 'Notes and sources')
        : t('参考文献', 'References');
  const risLine = (tag: string, value: string) => tag + '  - ' + value.replace(/[\r\n]+/g, ' ');
  const ris = [
    risLine('TY', v.kind === 'journal' ? 'JOUR' : 'CONF'),
    risLine('TI', a.title),
    ...a.authors.map((person) => risLine('AU', person.name)),
    risLine('T2', v.name),
    risLine('PY', a.publishedAt.slice(0, 4)),
    risLine('DA', a.publishedAt.slice(0, 10).replaceAll('-', '/')),
    risLine('IS', a.issue),
    ...(a.manuscriptNumber ? [risLine('ID', a.manuscriptNumber)] : []),
    risLine('AB', a.abstract),
    risLine('UR', url),
    'ER  -',
  ].join('\r\n');
  return (
    <main className="ed-wrap ed-body ed-reading" id="press-content">
      <PublicationHead
        venue={v}
        article={a}
        lang={e.lang}
        title={a.title + ' | ' + v.name}
        canonicalPath={canonical}
      />
      <div className="ed-crumb">
        <Link to={e.href('home', editionQuery)}>{v.name}</Link> /{' '}
        <Link
          to={
            v.kind === 'journal'
              ? e.href('contents', { issue: a.issue })
              : e.href(abstractVolume ? 'abstracts' : 'contents', editionQuery)
          }
        >
          {v.kind === 'journal'
            ? issue
            : (abstractVolume ? t('摘要集', 'Abstract book') : t('论文集', 'Proceedings')) +
              ' · ' +
              issue}
        </Link>
      </div>
      <header className="ed-byline">
        <span className="reader-genre">
          {genre}
          {abstractVolume &&
            ' · ' +
              (a.presentation === 'poster'
                ? t('海报', 'Poster')
                : t('专题报告', 'Thematic session'))}
        </span>
        <h1>{a.title}</h1>
        <p className="reader-by">
          {a.authors.map((author, i) => (
            <span key={i}>
              {i > 0 && (e.lang === 'zh' ? '，' : ', ')}
              <a href={'#contributor-' + i}>{author.name}</a>
            </span>
          ))}
        </p>
        <p className="reader-imprint">
          <time dateTime={a.publishedAt}>{published}</time>
          {a.manuscriptNumber && <span>{a.manuscriptNumber}</span>}
        </p>
      </header>
      <div className="reader-cols">
        <article className="ed-manuscript">
          <section id="abstract">
            <h2>{t('摘要', 'Abstract')}</h2>
            <p>{a.abstract}</p>
            {a.secondaryAbstract && (
              <>
                <h3 lang="en">Abstract</h3>
                <p>{a.secondaryAbstract}</p>
              </>
            )}
          </section>
          {a.program && (
            <section id="program">
              <h2>{t('议程与展示', 'Program and presentation')}</h2>
              <p>
                <time dateTime={a.program.meetingAt}>
                  {calendarDate(a.program.meetingAt, e.lang, a.program.timeZone)}
                </time>
              </p>
              {a.program.organizer && (
                <p>
                  {t('组织者', 'Organizer')} · {a.program.organizer}
                </p>
              )}
              {a.program.chair && (
                <p>
                  {t('主持', 'Chair')} · {a.program.chair}
                </p>
              )}
              {a.program.presenter && (
                <p>
                  {t('报告人', 'Presenter')} · {a.program.presenter}
                </p>
              )}
              {a.program.presentations?.map((item, index) => (
                <div key={index}>
                  <h3>{item.title}</h3>
                  {item.presenters.length > 0 && <p>{item.presenters.join(', ')}</p>}
                  <p>{item.abstract}</p>
                </div>
              ))}
            </section>
          )}
          {showFullText && (
            <section id="fulltext">
              <h2>
                {abstractVolume ? t('扩展摘要', 'Extended abstract') : t('正文', 'Full text')}
              </h2>
              <Markdown>{a.body}</Markdown>
            </section>
          )}
          {hasPoster && (
            <section id="poster" className="reader-poster">
              <span className="ed-label">
                {v.code} · {a.issue}
              </span>
              <h2>{t('展示海报', 'Presentation poster')}</h2>
              {a.poster.trim() && <Markdown>{a.poster}</Markdown>}
              {posterFiles.map((item) =>
                item.file && /\.(png|jpe?g)$/i.test(item.file.name) ? (
                  <figure key={item.file.id}>
                    <img
                      src={resolveApiUrl(path + '/assets/' + encodeURIComponent(item.file.id))}
                      alt={t('展示海报', 'Presentation poster') + ' · ' + a.title}
                      loading="lazy"
                    />
                    <figcaption>{asset(item.file)}</figcaption>
                  </figure>
                ) : item.file ? (
                  <p key={item.file.id}>{asset(item.file)}</p>
                ) : null,
              )}
            </section>
          )}
          {a.authors.length > 0 && (
            <section id="contributors">
              <h2>{t('作者与贡献', 'Contributors')}</h2>
              {a.authors.map((author, i) => (
                <p key={i} id={'contributor-' + i}>
                  <strong>{author.name}</strong> {author.affiliations.join(', ')}{' '}
                  {author.equalFirst && t('共同第一作者', 'Equal first author')}{' '}
                  {author.corresponding && t('通讯作者', 'Corresponding author')}
                  <br />
                  {author.roles.join(', ')}
                </p>
              ))}
            </section>
          )}
          {!!a.references.length && (
            <section id="references">
              <h2>{refsTitle}</h2>
              <ol>
                {a.references.map((r, i) => (
                  <li key={i}>
                    {[r.authors, r.title, r.year, r.locator].filter(Boolean).join('. ')}{' '}
                    {r.doi &&
                      (/^10\.\d{4,9}\/[^\s]+$/i.test(r.doi) ? (
                        <a href={'https://doi.org/' + encodeURI(r.doi)}>{r.doi}</a>
                      ) : (
                        r.doi
                      ))}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {otherSupplements.length > 0 && (
            <section id="supplements">
              <h2>{t('补充材料', 'Supplementary material')}</h2>
              {otherSupplements.map((s, i) => (
                <section key={i}>
                  <h3>{s.title}</h3>
                  <Markdown>{s.text}</Markdown>
                  {s.file && asset(s.file)}
                </section>
              ))}
            </section>
          )}
        </article>
        <aside className="reader-nav">
          <h2>{t('本文目录', 'On this page')}</h2>
          <a href="#abstract">{t('摘要', 'Abstract')}</a>
          {a.program && <a href="#program">{t('议程与展示', 'Program and presentation')}</a>}
          {showFullText && (
            <a href="#fulltext">
              {abstractVolume ? t('扩展摘要', 'Extended abstract') : t('正文', 'Full text')}
            </a>
          )}
          {hasPoster && <a href="#poster">{t('展示海报', 'Presentation poster')}</a>}
          {a.authors.length > 0 && <a href="#contributors">{t('作者与贡献', 'Contributors')}</a>}
          {!!a.references.length && <a href="#references">{refsTitle}</a>}
          {otherSupplements.length > 0 && (
            <a href="#supplements">{t('补充材料', 'Supplementary material')}</a>
          )}
          <div className="ed-article-tools">
            <button
              type="button"
              onClick={async () => setCopy((await copyText(cite)) ? 'copied' : 'manual')}
            >
              <Quote size={15} />
              {t('复制引文', 'Copy citation')}
            </button>
            {copy === 'copied' && <span role="status">{t('引文已复制', 'Citation copied')}</span>}
            {copy === 'manual' && (
              <textarea
                aria-label={t('引文', 'Citation')}
                readOnly
                value={cite}
                onFocus={(ev) => ev.target.select()}
              />
            )}
            <a
              className="ed-file"
              download={(a.manuscriptNumber ?? v.code) + '.ris'}
              href={
                'data:application/x-research-info-systems;charset=utf-8,' + encodeURIComponent(ris)
              }
            >
              <Download size={15} />
              {t('导出引文（RIS）', 'Export citation (RIS)')}
            </a>
            <button type="button" onClick={() => window.print()}>
              {t('打印全文', 'Print article')}
            </button>
            {a.mainFile && asset(a.mainFile)}
          </div>
        </aside>
      </div>
    </main>
  );
}
