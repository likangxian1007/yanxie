import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { EmbeddedPublishing, Link } from './embed';
import {
  type PublicationSummary,
  type PublishingVenue,
  type PublishingVenueProfile,
  publishingVenue,
  publishingVenueBatch,
  publishingVenueBatches,
  publishingVenueProfiles,
  publishingVenueWindow,
} from '@srh/shared';
import { ChevronLeft } from 'lucide-react';
import { api } from '@/lib/api';
import { getLang } from '@/lib/i18n';
import { PublicationHead } from './press/PublicationHead';
import { Article } from './press/Article';
import { Directory } from './press/Directory';
import { PressGuide } from './press/PressGuide';
import { usePressGuide } from './press/press-guide';
import { AuthorGuidelines, LibrarySection, SiteFooter } from './press/PressParts';
import { VenueHome, VenueMast } from './press/VenueHomes';
import {
  editionName,
  sections,
  sourceIntent,
  visual,
  withQuery,
  type Edition,
  type Lang,
  type Section,
} from './press/catalogue';
import './press/press.css';

function Venue({
  profile,
  imprint,
  id,
  lang,
}: {
  profile: PublishingVenueProfile;
  imprint: PublishingVenue;
  id?: string;
  lang: Lang;
}) {
  const [params] = useSearchParams();
  const tx = (zh: string, en: string) => (lang === 'en' ? en : zh);
  const selected = params.get('view');
  const legacy = imprint.id !== profile.id;
  const section = legacy
    ? (sections(profile).find((s) => s === selected && !['home', 'authors', 'about'].includes(s)) ??
      'contents')
    : (sections(profile).find((s) => s === selected) ?? 'home');
  const intent = id ? {} : sourceIntent(params);
  const q = useQuery({
    queryKey: ['press', imprint.id],
    queryFn: ({ signal }) =>
      api.get<PublicationSummary[]>('/publishing/venues/' + imprint.id + '/articles', {
        signal,
        referrerPolicy: 'no-referrer',
      }),
    enabled: !id && section !== 'authors' && section !== 'about',
  });
  const data = q.data ?? [];
  const isMeeting = !legacy && profile.kind !== 'journal';
  const now = new Date();
  const instant = now.toISOString();
  const { current, next } = isMeeting ? publishingVenueWindow(profile.id, now) : {};
  const intake = current ?? next;
  const selectedBatch = isMeeting
    ? publishingVenueBatch(profile.id, params.get('edition') ?? undefined)
    : undefined;
  const batch = selectedBatch ?? intake;
  const meeting = batch
    ? {
        batch,
        intake,
        otherBatches: [
          ...new Set([
            batch.id,
            ...publishingVenueBatches(profile.id, now).map((value) => value.id),
            ...data.flatMap((record) =>
              record.program?.batchId && publishingVenueBatch(profile.id, record.program.batchId)
                ? [record.program.batchId]
                : [],
            ),
          ]),
        ]
          .sort()
          .reverse(),
        hasOpened: batch.opensAt <= instant,
        acceptsNew: batch.id === current?.id,
        acceptsCommitment:
          !!batch.commitOpensAt &&
          !!batch.commitDueAt &&
          batch.commitOpensAt <= instant &&
          instant < batch.commitDueAt,
      }
    : undefined;

  function href(view: Section, query?: Record<string, string>) {
    return withQuery('/press/' + imprint.id, {
      ...intent,
      edition: batch?.id,
      ...query,
      lang,
      view: view !== 'home' ? view : undefined,
    });
  }
  const e: Edition = {
    profile,
    venue: imprint,
    lang,
    tx,
    section,
    meeting,
    articles: batch
      ? data.filter((record) => (record.program?.batchId ?? record.issue) === batch.id)
      : data,
    pending: q.isPending,
    error: q.error?.message ?? '',
    retry: () => void q.refetch(),
    href,
    submit: (route, type) =>
      withQuery('/submit/' + profile.id + (route ? '/' + route : ''), {
        ...intent,
        lang,
        type,
      }),
  };
  return (
    <>
      {!id && (
        <PublicationHead
          venue={imprint}
          lang={lang}
          title={[legacy ? imprint.name : editionName(profile, tx), selectedBatch?.id]
            .filter(Boolean)
            .join(' · ')}
          canonicalPath={withQuery('/press/' + imprint.id, { edition: selectedBatch?.id })}
        />
      )}
      <VenueMast e={e} legacy={legacy} />
      {id ? (
        <Article key={id} e={e} id={id} />
      ) : (
        <main key={section} id="press-content">
          {legacy ? (
            <LibrarySection e={e} legacy />
          ) : section === 'home' ? (
            <VenueHome e={e} />
          ) : section === 'authors' || section === 'about' ? (
            <AuthorGuidelines e={e} />
          ) : (
            <LibrarySection e={e} />
          )}
        </main>
      )}
      <SiteFooter e={e} legacy={legacy} />
    </>
  );
}

export function PressPage({ embedded = false }: { embedded?: boolean }) {
  const { venue, article } = useParams();
  const [p, set] = useSearchParams();
  const profile = publishingVenueProfiles.find((v) => v.id === venue || v.legacyId === venue);
  const imprint = venue ? (publishingVenue(venue) ?? profile) : undefined;
  const requested = p.get('lang');
  const lang =
    requested === 'en' || requested === 'zh'
      ? requested
      : profile?.language === 'en'
        ? 'en'
        : venue
          ? 'zh'
          : getLang();
  const t = (zh: string, en: string) => (lang === 'en' ? en : zh);
  const intent = article ? {} : sourceIntent(p);
  // 新手指导只在目录页自动弹出；进入具体刊会不弹
  const guide = usePressGuide(!venue);
  return (
    <div
      className={
        'press-site ed-' +
        (profile ? visual(profile.id)?.className : 'directory') +
        (embedded ? ' press-embedded' : '')
      }
      lang={lang === 'en' ? 'en' : 'zh-CN'}
    >
      {!embedded && (
        <a className="ed-skip" href="#press-content">
          {t('跳到正文', 'Skip to content')}
        </a>
      )}
      {!profile && (
        <PublicationHead
          lang={lang}
          title={
            venue
              ? t('未找到刊会', 'Publication not found')
              : t('期刊与会议 | 研协', 'Journals and Conferences | Thinkloft')
          }
          {...(!venue && { canonicalPath: '/press' })}
        />
      )}
      <div className="ed-bar">
        <div className="ed-wrap">
          {embedded ? (
            // 课题里顶栏已经写着「期刊与会议」，这里只在刊会内给一个回目录的入口
            venue ? (
              <Link to={withQuery('/press', { ...intent, lang })} className="ed-back">
                <ChevronLeft size={15} aria-hidden />
                {t('全部刊会', 'All venues')}
              </Link>
            ) : (
              <span />
            )
          ) : (
            <Link to={withQuery('/press', { ...intent, lang })} className="ed-network">
              {t('期刊与会议', 'Journals and Conferences')}
            </Link>
          )}
          <div className="ed-utilities">
            <Link to="/publishing">{t('我的稿件', 'My manuscripts')}</Link>
            <button
              type="button"
              onClick={() => {
                const next = new URLSearchParams(p);
                next.set('lang', lang === 'en' ? 'zh' : 'en');
                set(next, { preventScrollReset: true });
              }}
            >
              {lang === 'en' ? '中文' : 'English'}
            </button>
          </div>
        </div>
      </div>
      {!venue ? (
        <Directory t={t} lang={lang} onGuide={guide.show} />
      ) : profile && imprint ? (
        <Venue
          key={imprint.id}
          profile={profile}
          imprint={imprint}
          {...(article ? { id: article } : {})}
          lang={lang}
        />
      ) : (
        <main className="ed-wrap ed-body" id="press-content">
          <h1>{t('未找到刊会', 'Publication not found')}</h1>
          <Link className="ed-link" to={withQuery('/press', { lang })}>
            {t('返回目录', 'Back to directory')}
          </Link>
        </main>
      )}
      <PressGuide open={guide.open} onClose={guide.close} />
    </div>
  );
}

/** 课题外壳里的期刊与会议（/p/:projectId/press），侧栏保留。 */
export function EmbeddedPressPage() {
  return (
    <EmbeddedPublishing>
      <PressPage embedded />
    </EmbeddedPublishing>
  );
}
