import { Activity, Archive, AudioLines, Brackets, MapPin, Search } from 'lucide-react';
import { Link } from '../embed';
import { useNavigate } from '../publishing-href';
import { useState } from 'react';
import { editionName, issueLabel, visual, withQuery, type Edition } from './catalogue';
import { MeetingMast, MeetingHome } from './MeetingSites';
import { Listing, SectionLink, Submit, TemplateDownload, TrackList, VenueNav } from './PressParts';
import folio from './art/first-folio.webp';
import archivePlate from './art/yunlong.webp';

export function JournalMark({ id }: { id: string }) {
  const Icon =
    id === 'wall-acoustics'
      ? AudioLines
      : id === 'archival-evidence'
        ? Archive
        : id === 'subject-to-recall'
          ? Activity
          : id === 'token-gesture'
            ? Brackets
            : id === 'street-history'
              ? MapPin
              : undefined;
  return (
    <span className="edition-mark" aria-hidden>
      {Icon ? <Icon size={27} /> : <i>,</i>}
    </span>
  );
}

export function VenueMast({ e, legacy }: { e: Edition; legacy: boolean }) {
  const { profile: v, tx: t } = e;
  const design = visual(v.id);
  if (legacy)
    return (
      <header className="legacy-mast">
        <div className="ed-wrap">
          <Link to={e.href('home')}>{e.venue.name}</Link>
          <Link to={withQuery('/press/' + v.id, { lang: e.lang })}>
            {t('现行刊会官网', 'Current venue website')}
          </Link>
        </div>
      </header>
    );
  if (v.kind !== 'journal') return <MeetingMast e={e} />;
  const name = editionName(v, t);
  const bilingualName =
    v.id === 'wall-acoustics' ? (e.lang === 'zh' ? design?.name[1] : design?.name[0]) : undefined;
  return (
    <header className="journal-header">
      <div className="ed-wrap journal-mast">
        <Link className="journal-identity" to={e.href('home')}>
          <JournalMark id={v.id} />
          <span className="journal-imprint">
            <span className="journal-titles">
              <strong>{name}</strong>
              {bilingualName && (
                <span className="journal-alternate" lang={e.lang === 'zh' ? 'en' : 'zh-CN'}>
                  {bilingualName}
                </span>
              )}
            </span>
            <small>{design && t(...design.field)}</small>
          </span>
        </Link>
        <Submit e={e} />
      </div>
      <VenueNav e={e} />
    </header>
  );
}

function Latest({ e, heading }: { e: Edition; heading: string }) {
  const issue = e.articles[0]?.issue;
  return (
    <section className="journal-latest">
      <div className="ed-rule-heading">
        <h2>{heading}</h2>
        <SectionLink e={e} to="contents" />
      </div>
      {issue && <p className="ed-label">{issueLabel(issue, e.lang)}</p>}
      <Listing e={e} items={e.articles.filter((a) => a.issue === issue).slice(0, 4)} />
    </section>
  );
}

function AcousticsHome({ e }: { e: Edition }) {
  const { tx: t } = e;
  const design = visual(e.profile.id)!;
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  return (
    <>
      <div className="acoustics-feature">
        <div className="ed-wrap acoustics-grid">
          <div>
            <p className="ed-label">{t('专题征稿', 'Special call')}</p>
            <h1>{t(...design.headline)}</h1>
            <p className="acoustics-alternate" lang={e.lang === 'zh' ? 'en' : 'zh-CN'}>
              {e.lang === 'zh' ? design.headline[1] : design.headline[0]}
            </p>
            <p>{t(...design.call)}</p>
            <SectionLink e={e} to="authors" />
          </div>
          <figure className="acoustics-plate" aria-labelledby="acoustics-legend">
            <div className="acoustics-diagram" aria-hidden>
              <span className="acoustics-source" />
              <span className="acoustics-floor" />
              <span className="acoustics-contours">
                <i className="contour-inner" />
                <i className="contour-middle" />
                <i className="contour-outer" />
              </span>
              <span className="acoustics-meter meter-a">P1</span>
              <span className="acoustics-meter meter-b">P2</span>
              <span className="acoustics-meter meter-c">P3</span>
              <span className="acoustics-wave">
                <Activity size={79} strokeWidth={1} />
              </span>
            </div>
            <figcaption id="acoustics-legend">
              <span lang="zh-CN">测点与等声级线示意</span>
              <span lang="en">Measurement points and sound level contours</span>
            </figcaption>
          </figure>
        </div>
      </div>
      <div className="ed-wrap ed-body acoustics-index">
        <div className="acoustics-tools">
          <form
            className="ed-search"
            onSubmit={(event) => {
              event.preventDefault();
              void navigate(e.href('contents', { q: query.trim() }));
            }}
          >
            <Search size={16} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('检索本刊', 'Search this journal')}
              placeholder={t('检索本刊', 'Search this journal')}
            />
          </form>
          <TemplateDownload e={e} track="measurement" />
        </div>
        <Latest e={e} heading={t('最新刊期', 'Latest issue')} />
        <aside className="acoustics-issues">
          <h2>{t('刊期目录', 'Issue index')}</h2>
          {[...new Set(e.articles.map((a) => a.issue))].slice(0, 6).map((issue) => (
            <Link key={issue} to={e.href('contents', { issue })}>
              {issueLabel(issue, e.lang)}
            </Link>
          ))}
          {!e.articles.length && <p className="ed-empty">{t('暂无刊期。', 'No issues yet.')}</p>}
        </aside>
      </div>
    </>
  );
}

function ArchivesHome({ e }: { e: Edition }) {
  const { tx: t } = e;
  const design = visual(e.profile.id)!;
  return (
    <div className="ed-wrap ed-body archival-home">
      <aside className="archival-sidebar">
        <h2>{t('馆藏与刊务', 'Journal and holdings')}</h2>
        <SectionLink e={e} to="about" />
        <SectionLink e={e} to="contents" />
        <SectionLink e={e} to="archives" />
        <SectionLink e={e} to="authors" />
      </aside>
      <div className="archival-main">
        <section className="archival-feature">
          <div>
            <p className="ed-label">{t('辑考征稿', 'Call for archival studies')}</p>
            <h1>{t(...design.headline)}</h1>
            <p>{t(...design.call)}</p>
            <SectionLink e={e} to="authors">
              {t('档案辑录、考订与投稿', 'Editions, source criticism and submissions')}
            </SectionLink>
          </div>
          <figure>
            <img
              src={archivePlate}
              alt={t('《嘉靖大理府志》云龙州图', 'Map of Yunlong from the Jiajing Dali gazetteer')}
            />
            <figcaption>
              <a
                href="https://commons.wikimedia.org/wiki/File:NLC892-0899-206550_嘉靖大理府志-08-雲龍州圖.jpg"
                rel="noreferrer"
              >
                {t('《嘉靖大理府志》云龙州图', 'Map of Yunlong, Jiajing Dali gazetteer')}
              </a>
            </figcaption>
          </figure>
        </section>
        <section className="archival-series">
          <h2>{t('栏目', 'Sections')}</h2>
          <TrackList e={e} />
        </section>
        <Latest e={e} heading={t('刊载目录', 'Recent publications')} />
      </div>
    </div>
  );
}

function RecallHome({ e }: { e: Edition }) {
  const { tx: t } = e;
  const design = visual(e.profile.id)!;
  return (
    <>
      <section className="recall-feature">
        <div className="ed-wrap recall-split">
          <div>
            <p className="ed-label">
              {t('专题征稿 · 保持间隔与提取', 'Call for papers · Retention and retrieval')}
            </p>
            <h1>{t(...design.headline)}</h1>
            <p>{t(...design.call)}</p>
            <SectionLink e={e} to="authors" />
          </div>
          <div
            className="recall-sequence"
            aria-label={t('学习、间隔、提取', 'Encoding, delay and retrieval')}
          >
            <span>{t('学习', 'Encoding')}</span>
            <i aria-hidden />
            <span>{t('间隔', 'Delay')}</span>
            <i aria-hidden />
            <span>{t('提取', 'Retrieval')}</span>
          </div>
        </div>
      </section>
      <div className="ed-wrap ed-body recall-index">
        <section>
          <h2>{t('两种投稿路径', 'Two routes to publication')}</h2>
          <TrackList e={e} downloads />
        </section>
        <Latest e={e} heading={t('最新论文', 'Latest articles')} />
      </div>
    </>
  );
}

function CommaHome({ e }: { e: Edition }) {
  const { tx: t } = e;
  const design = visual(e.profile.id)!;
  return (
    <div className="ed-wrap comma-home">
      <section className="comma-feature">
        <figure>
          <img
            src={folio}
            alt={t(
              '莎士比亚《第一对开本》书名页，1623',
              'Title page of Shakespeare’s First Folio, 1623',
            )}
          />
          <figcaption>
            <a
              href="https://commons.wikimedia.org/wiki/File:Title_Page_-_Shakespeare_First_Folio_(1623),_title_page_-_BL.jpg"
              rel="noreferrer"
            >
              {t('《第一对开本》，1623 · 大英图书馆', 'First Folio, 1623 · British Library')}
            </a>
          </figcaption>
        </figure>
        <div className="comma-feature-text">
          <p className="ed-label">{t('专题征稿', 'Call for papers')}</p>
          <h1>{t(...design.headline)}</h1>
          <p>{t(...design.call)}</p>
          <SectionLink e={e} to="authors" />
        </div>
      </section>
      <div className="comma-contents">
        <Latest e={e} heading={t('刊期目录', 'Table of contents')} />
        <aside className="comma-note">
          <h2>{t('版本与尾注', 'Editions and endnotes')}</h2>
          <p>
            {t(
              '注明使用的底本、书卷和页叶。首引给出完整出处，并让尾注按正文顺序连续编号。',
              'Identify the copy, volume and leaf used. Give full details at first citation and number endnotes consecutively.',
            )}
          </p>
          <TemplateDownload e={e} track="article" />
        </aside>
      </div>
    </div>
  );
}

export function VenueHome({ e }: { e: Edition }) {
  switch (e.profile.id) {
    case 'wall-acoustics':
      return <AcousticsHome e={e} />;
    case 'archival-evidence':
      return <ArchivesHome e={e} />;
    case 'subject-to-recall':
      return <RecallHome e={e} />;
    case 'spare-comma':
      return <CommaHome e={e} />;
    default:
      return <MeetingHome e={e} />;
  }
}
