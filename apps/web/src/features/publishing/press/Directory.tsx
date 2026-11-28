import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Link } from '../embed';
import { ArrowUpRight, CircleHelp, Search } from 'lucide-react';
import { tr } from '@/lib/i18n';
import {
  publishingVenueProfiles,
  publishingVenueWindow,
  type PublishingVenueProfile,
} from '@srh/shared';
import {
  calendarDate,
  editionName,
  sourceIntent,
  visual,
  withQuery,
  type Lang,
  type Translate,
} from './catalogue';
import { JournalMark } from './VenueHomes';
import { trackText } from './guidelines';

function meetingBatch(id: string) {
  const { current, next } = publishingVenueWindow(id);
  return current ?? next;
}

function MeetingWindow({
  venue,
  lang,
  t,
}: {
  venue: PublishingVenueProfile;
  lang: Lang;
  t: Translate;
}) {
  const { current, next } = publishingVenueWindow(venue.id);
  const batch = current ?? next;
  if (!batch) return null;
  const date = current ? current.submissionDueAt : batch.opensAt;
  const status =
    venue.kind === 'conference'
      ? current
        ? t('开放轮次', 'Open review round')
        : t('下一轮次', 'Next review round')
      : current
        ? t('开放届次', 'Open meeting cycle')
        : t('下一届次', 'Next meeting cycle');
  return (
    <p className="dir-window">
      <strong>
        {status} · {batch.id}
      </strong>{' '}
      <span>
        {current ? t('截止', 'Closes') : t('开放', 'Opens')}{' '}
        <time dateTime={date}>{calendarDate(date, lang, batch.timeZone)}</time>
      </span>
    </p>
  );
}

export function Directory({
  t,
  lang,
  onGuide,
}: {
  t: Translate;
  lang: Lang;
  /** 再看一遍新手指导 */
  onGuide?: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const filter = params.get('type');
  const intent = sourceIntent(params);
  const groups = [
    {
      key: 'journal',
      label: t('学术期刊', 'Journals'),
      test: (v: PublishingVenueProfile) => v.kind === 'journal',
    },
    {
      key: 'meeting',
      label: t('学术会议', 'Conferences'),
      test: (v: PublishingVenueProfile) => v.kind !== 'journal',
    },
  ];
  return (
    <main className="ed-wrap dir-main" id="press-content">
      <header className="dir-intro">
        <div className="dir-title">
          <h1>{t('期刊与会议', 'Journals and Conferences')}</h1>
          {onGuide && (
            <button type="button" className="dir-guide" onClick={onGuide}>
              <CircleHelp size={15} strokeWidth={1.75} aria-hidden />
              {tr('使用指南')}
            </button>
          )}
        </div>
        <label className="dir-search">
          <Search size={18} aria-hidden />
          <input
            type="search"
            aria-label={t('检索期刊与会议', 'Find journals and conferences')}
            placeholder={t('检索刊名、专题或栏目', 'Search titles, themes or tracks')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </header>
      {intent.docId && (
        <p className="dir-intent">
          {t(
            '选择刊会后，在投稿页确认导入文档。',
            'Choose a venue, then confirm document import in its submission portal.',
          )}
        </p>
      )}
      <nav className="dir-tabs" aria-label={t('刊会类型', 'Publication types')}>
        {[{ key: 'all', label: t('全部', 'All') }, ...groups].map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={(filter ?? 'all') === key}
            onClick={() => {
              const next = new URLSearchParams(params);
              if (key === 'all') next.delete('type');
              else next.set('type', key);
              setParams(next);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {groups
        .filter(({ key }) => !filter || filter === key || !['journal', 'meeting'].includes(filter))
        .map(({ key, label, test }) => {
          const entries = publishingVenueProfiles.filter((v) => {
            const design = visual(v.id);
            return (
              test(v) &&
              [
                v.name,
                v.brief,
                ...(design?.name ?? []),
                ...(design?.field ?? []),
                ...(design?.headline ?? []),
                ...v.tracks.flatMap((track) => [
                  trackText(track, { lang: 'zh' }).name,
                  trackText(track, { lang: 'en' }).name,
                ]),
              ]
                .join(' ')
                .toLowerCase()
                .includes(query.toLowerCase().trim())
            );
          });
          return (
            <section key={key} className="dir-section">
              <h2>{label}</h2>
              {entries.length ? (
                <ul className="dir-grid">
                  {entries.map((v) => {
                    const design = visual(v.id);
                    return (
                      <li key={v.id} className={'dir-entry ed-' + design?.className}>
                        <JournalMark id={v.id} />
                        <div>
                          <h3>
                            <Link
                              to={withQuery('/press/' + v.id, {
                                ...intent,
                                edition: meetingBatch(v.id)?.id,
                                lang: params.has('lang') ? lang : undefined,
                              })}
                            >
                              {editionName(v, t)} <ArrowUpRight size={17} aria-hidden />
                            </Link>
                          </h3>
                          <p className="dir-field">{design && t(...design.field)}</p>
                          {design && (
                            <p className="dir-theme">
                              <span>
                                {v.kind === 'journal'
                                  ? t('专题征稿', 'Call theme')
                                  : t('大会主题', 'Meeting theme')}
                              </span>
                              {' · '}
                              {t(...design.headline)}
                            </p>
                          )}
                          {v.kind === 'journal' ? (
                            <p className="dir-tracks">
                              {v.tracks.map((track) => trackText(track, { lang }).name).join(' / ')}
                            </p>
                          ) : (
                            <MeetingWindow venue={v} lang={lang} t={t} />
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="ed-empty">{t('没有匹配的刊会。', 'No matching publications.')}</p>
              )}
            </section>
          );
        })}
    </main>
  );
}
