import { ArrowDownToLine, ArrowRight, ArrowUpRight, Search } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { Link } from '../embed';
import type { PublicationSummary, PublishingVenueBatch, PublishingVenueField } from '@srh/shared';
import { Button } from '@/components/ui';
import { resolveApiUrl } from '@/lib/api';
import { useImeSafeInput } from '@/lib/use-ime-safe-input';
import {
  articleCategory,
  calendarDate,
  calendarDeadline,
  calendarZone,
  editionName,
  issueLabel,
  publicArticlePath,
  sectionName,
  sections,
  visual,
  withQuery,
  type Edition,
  type Section,
} from './catalogue';
import { fieldText, fileText, trackText } from './guidelines';

export function VenueNav({ e }: { e: Edition }) {
  return (
    <nav className="edition-nav" aria-label={e.tx('刊会导航', 'Publication navigation')}>
      <div className="ed-wrap">
        {sections(e.profile).map((s) => (
          <Link key={s} aria-current={e.section === s ? 'page' : undefined} to={e.href(s)}>
            {sectionName(s, e)}
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function Submit({
  e,
  route,
  type,
  children,
}: {
  e: Edition;
  route?: string;
  type?: string;
  children?: React.ReactNode;
}) {
  if (e.meeting && !e.meeting.acceptsNew && (route !== 'commit' || !e.meeting.acceptsCommitment))
    return null;
  return (
    <Link className="ed-action" to={e.submit(route, type)}>
      {children ??
        (e.profile.kind === 'forum'
          ? e.tx('提交提案', 'Submit proposal')
          : e.tx('作者投稿', 'Submit manuscript'))}{' '}
      <ArrowUpRight size={16} aria-hidden />
    </Link>
  );
}

export function TemplateDownload({ e, track }: { e: Edition; track: string }) {
  const t = e.tx;
  const fileType =
    e.profile.kind === 'conference'
      ? t('LaTeX 模板（ZIP）', 'LaTeX template (ZIP)')
      : t('Word 模板', 'Word template');
  return (
    <a
      className="ed-download"
      href={resolveApiUrl(withQuery('/publishing/venues/' + e.profile.id + '/template', { track }))}
      download
    >
      <ArrowDownToLine size={16} aria-hidden /> {fileType}
    </a>
  );
}

export function SectionLink({
  e,
  to,
  children,
}: {
  e: Edition;
  to: Section;
  children?: React.ReactNode;
}) {
  return (
    <Link className="ed-link" to={e.href(to)}>
      {children ?? sectionName(to, e)} <ArrowRight size={15} aria-hidden />
    </Link>
  );
}

export function SiteFooter({ e, legacy }: { e: Edition; legacy: boolean }) {
  const t = e.tx;
  return (
    <footer className="ed-footer">
      <div className="ed-wrap">
        <strong>{legacy ? e.venue.name : editionName(e.profile, t)}</strong>
        <div>
          {legacy ? (
            <Link to={withQuery('/press/' + e.profile.id, { lang: e.lang })}>
              {t('现行刊会官网', 'Current venue website')}
            </Link>
          ) : (
            <>
              <Link to={e.href('authors')}>{sectionName('authors', e)}</Link>
              <Link to={withQuery('/press/' + e.profile.legacyId, { lang: e.lang })}>
                {t('历年存档', 'Earlier publications')}
              </Link>
            </>
          )}
        </div>
      </div>
    </footer>
  );
}

export function MeetingAvailability({ e }: { e: Edition }) {
  const { tx: t, meeting } = e;
  if (!meeting || meeting.acceptsNew) return null;
  const { batch, intake, hasOpened } = meeting;
  return (
    <div className="meeting-availability">
      <p>
        {hasOpened
          ? t('本届征稿已结束。', 'Submissions for this edition have closed.')
          : t('本届征稿尚未开放。', 'Submissions for this edition have yet to open.')}
      </p>
      {intake && intake.id !== batch.id && (
        <Link className="ed-link" to={e.href('home', { edition: intake.id })}>
          {t('查看当前投稿届次', 'View the current submission edition')}{' '}
          <ArrowRight size={15} aria-hidden />
        </Link>
      )}
    </div>
  );
}

export function DateSchedule({ e, batch }: { e: Edition; batch: PublishingVenueBatch }) {
  const t = e.tx;
  const dates = [
    [t('开放投稿', 'Submissions open'), batch.opensAt],
    [
      e.profile.kind === 'forum'
        ? t('提案截止', 'Proposal deadline')
        : t('全文截止', 'Paper deadline'),
      batch.submissionDueAt,
    ],
    ...(e.profile.kind === 'conference'
      ? [
          [t('预计最迟收到评审意见', 'Reviews expected by'), batch.reviewsAt],
          [t('作者回复截止', 'Author response deadline'), batch.responseDueAt],
          [t('预计最迟收到综合评审', 'Meta-review expected by'), batch.metaReviewAt],
          [t('承诺窗口开放', 'Commitment opens'), batch.commitOpensAt],
          [t('承诺投稿截止', 'Commitment deadline'), batch.commitDueAt],
        ]
      : []),
    [t('预计最迟公布决定', 'Decisions expected by'), batch.decisionAt],
    [
      e.profile.kind === 'forum'
        ? t('议程核对截止', 'Program confirmation')
        : t('终稿截止', 'Camera-ready deadline'),
      batch.finalDueAt,
    ],
    [t('会议日期', 'Meeting date'), batch.meetingAt],
  ];
  return (
    <>
      <p className="ed-date-zone">{calendarZone(batch.timeZone, t)}</p>
      <dl className="ed-schedule">
        {dates.map(
          ([label, date]) =>
            date && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <time dateTime={date}>
                    {date === batch.meetingAt
                      ? calendarDate(date, e.lang, batch.timeZone)
                      : calendarDeadline(date, e.lang, batch.timeZone)}
                  </time>
                </dd>
              </div>
            ),
        )}
      </dl>
    </>
  );
}

export function TrackList({ e, downloads = false }: { e: Edition; downloads?: boolean }) {
  return (
    <ul className="ed-tracks">
      {e.profile.tracks.map((track) => {
        const { name, description } = trackText(track, e);
        return (
          <li key={track.id}>
            <h3>{name}</h3>
            <p>{description}</p>
            {downloads && (
              <div className="track-actions">
                <Submit e={e} route="new" type={track.id}>
                  {e.profile.kind === 'forum'
                    ? e.tx('提交提案', 'Submit proposal')
                    : e.tx('提交稿件', 'Submit manuscript')}
                </Submit>
                <TemplateDownload e={e} track={track.id} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function RuleConditions({ rule, e }: { rule: PublishingVenueField; e: Edition }) {
  const t = e.tx;
  const phaseLabels = {
    stage1: t('第一阶段', 'Stage 1'),
    stage2: t('第二阶段', 'Stage 2'),
    revision: t('修回', 'Revision'),
    proof: t('校样', 'Proof'),
  };
  const parts = [
    ...e.profile.tracks
      .filter((track) => rule.tracks?.includes(track.id))
      .map((track) => trackText(track, e).name),
    ...(rule.phase ? [phaseLabels[rule.phase]] : []),
    ...(rule.anonymity === 'double' ? [t('双匿名', 'Double-anonymous review')] : []),
    ...(!rule.required ? [t('选附', 'Optional')] : []),
  ];
  return parts.length ? <small>{parts.join(' · ')}</small> : null;
}

export function AuthorGuidelines({ e }: { e: Edition }) {
  const { profile: v, tx: t } = e;
  const design = visual(v.id);
  const batch = e.meeting?.batch;
  const isAuthors = e.section === 'authors';
  const reviewing =
    v.id === 'wall-acoustics'
      ? t(
          '单盲审稿。请在 DOCX 正文保留作者和单位，并附中英文摘要。',
          'Single-anonymous review. Keep names and affiliations in the DOCX, with Chinese and English abstracts.',
        )
      : v.id === 'subject-to-recall'
        ? t(
            '可选单盲或双匿名。注册报告第一阶段先审方案，原则性接收后以同一稿号提交第二阶段，核对方案和实际偏差。',
            'Choose single- or double-anonymous review. Stage 1 evaluates the protocol. After in-principle acceptance, use the same manuscript number for Stage 2 and account for deviations.',
          )
        : v.kind === 'forum'
          ? t(
              '署名提案由程序委员会评议。入选后核对公开议程及展示材料。',
              'The program committee reviews named proposals. Confirm public program details and presentation materials after acceptance.',
            )
          : v.kind === 'conference'
            ? t(
                '双匿名全文评审。按期回复三位审稿人，收到综合评审后在承诺窗口提交已评审版本。录用后提交终稿。',
                'Double-anonymous full-paper review. Respond to three reviews, then commit the reviewed version after the meta-review during the commitment window. Accepted papers submit a camera-ready version.',
              )
            : t(
                '双匿名审稿。主稿隐藏作者身份，另附署名页。',
                'Double-anonymous review. Anonymize the manuscript and upload a separate title page.',
              );
  const language =
    v.language === 'en'
      ? t('英文', 'English')
      : v.language === 'zh'
        ? t('中文', 'Chinese')
        : t('中文或英文', 'Chinese or English');
  return (
    <div className="ed-wrap ed-body ed-layout">
      <div>
        <header className="ed-section-head">
          <p className="ed-label">{editionName(v, t)}</p>
          <h1>{sectionName(e.section, e)}</h1>
          <p>{design && t(...design.call)}</p>
        </header>
        <section>
          <h2>
            {v.kind === 'forum'
              ? t('提案类型', 'Proposal types')
              : t('稿件类型', 'Manuscript types')}
          </h2>
          <TrackList e={e} downloads={isAuthors} />
        </section>
        {isAuthors && (
          <>
            <section aria-labelledby="review-process">
              <h2 id="review-process">{t('评审与语言', 'Review and language')}</h2>
              <p>{reviewing}</p>
              <p>
                {t('投稿语言', 'Submission language')} · {language}
              </p>
            </section>
            <section aria-labelledby="manuscript-material">
              <h2 id="manuscript-material">
                {v.kind === 'forum'
                  ? t('提案材料', 'Proposal materials')
                  : t('来稿材料', 'Submission materials')}
              </h2>
              <dl className="ed-checklist">
                {v.files.map((rule) => {
                  const { name, description } = fileText(rule, e);
                  return (
                    <div key={rule.id}>
                      <dt>
                        {name} <span>{rule.format}</span>
                      </dt>
                      <dd>
                        {description}
                        <RuleConditions rule={rule} e={e} />
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
            <section aria-labelledby="manuscript-records">
              <h2 id="manuscript-records">{t('稿件需说明', 'What to report')}</h2>
              <dl className="ed-checklist">
                {v.fields.map((rule) => {
                  const { name, description } = fieldText(rule, e);
                  return (
                    <div key={rule.id + (rule.phase ?? '')}>
                      <dt>{name}</dt>
                      <dd>
                        {description}
                        <RuleConditions rule={rule} e={e} />
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          </>
        )}
      </div>
      <aside className="ed-rail">
        {(!e.meeting || e.meeting.acceptsNew || e.meeting.acceptsCommitment) && (
          <h2>{t('作者投稿', 'Author submissions')}</h2>
        )}
        <Submit e={e} />
        {v.id === 'token-gesture' && (
          <Submit e={e} route="commit">
            {t('提交已评审版本', 'Commit a reviewed paper')}
          </Submit>
        )}
        {!isAuthors && <SectionLink e={e} to="authors" />}
        {batch && (
          <>
            <h2>
              {t('征稿日程', 'Submission dates')} · {batch.id}
            </h2>
            <DateSchedule e={e} batch={batch} />
          </>
        )}
      </aside>
    </div>
  );
}

function publicationLink(e: Edition, article: PublicationSummary, poster = false) {
  return (
    withQuery(publicArticlePath(e.venue.id, article.id), { lang: e.lang }) +
    (poster ? '#poster' : '')
  );
}

export function Listing({
  e,
  items = e.articles,
  empty,
  expanded = false,
}: {
  e: Edition;
  items?: PublicationSummary[];
  empty?: string;
  expanded?: boolean;
}) {
  const t = e.tx;
  if (e.pending) return <p role="status">{t('正在载入目录…', 'Loading publications…')}</p>;
  if (e.error)
    return (
      <div role="alert">
        {t('目录暂时无法载入。', 'The publication list is unavailable.')}{' '}
        <Button size="sm" onClick={e.retry}>
          {t('重试', 'Retry')}
        </Button>
      </div>
    );
  if (!items.length)
    return (
      <p className="ed-empty">
        {empty ?? t('暂无已出版作品。', 'No works have been published yet.')}
      </p>
    );
  return (
    <ul className="ed-articles">
      {items.map((a) => {
        const v = e.venue;
        const poster = a.presentation === 'poster';
        const journal = v.kind === 'journal';
        const label = journal
          ? articleCategory(a, e)
          : poster
            ? t('个人海报', 'Individual poster')
            : v.kind === 'forum'
              ? t('专题', 'Session')
              : t('会议论文', 'Conference paper');
        const path = publicationLink(e, a, !!a.hasPoster);
        return (
          <li key={a.id}>
            <div className="ed-record-meta">
              <span>{label}</span>
              <time dateTime={a.publishedAt}>{a.publishedAt.slice(0, 10)}</time>
            </div>
            <h3>
              <Link to={path}>{a.title}</Link>
            </h3>
            {a.authors.length > 0 && (
              <p>{a.authors.map((x) => x.name).join(e.lang === 'zh' ? '，' : ', ')}</p>
            )}
            {expanded ? (
              <p>{a.abstract}</p>
            ) : (
              a.abstract &&
              journal && (
                <details>
                  <summary>{t('摘要', 'Abstract')}</summary>
                  <p>{a.abstract}</p>
                </details>
              )
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function RecordSearch({
  e,
  query,
  setQuery,
}: {
  e: Edition;
  query: string;
  setQuery: (value: string) => void;
}) {
  const input = useImeSafeInput(query, setQuery);
  return (
    <label className="ed-search">
      <Search size={16} aria-hidden />
      <input
        type="search"
        {...input.inputProps}
        placeholder={e.tx('检索题名、摘要、作者', 'Search title, abstract or author')}
        aria-label={e.tx('检索作品', 'Search publications')}
      />
    </label>
  );
}

export function LibrarySection({ e, legacy = false }: { e: Edition; legacy?: boolean }) {
  const { tx: t, section: s } = e;
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const issue = e.meeting ? '' : (params.get('issue') ?? '');
  const issues = [...new Set(e.articles.map((a) => a.issue))];
  const setValue = (key: 'q' | 'issue', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const list = e.articles.filter(
    (a) =>
      (s !== 'posters' || a.hasPoster || a.presentation === 'poster') &&
      (!issue || a.issue === issue) &&
      [a.title, a.abstract, ...a.authors.map((b) => b.name)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const title = legacy ? t('历年存档', 'Publication archive') : sectionName(s, e);
  const meeting = e.meeting?.batch;
  if (s === 'archives' && !legacy)
    return (
      <div className="ed-wrap ed-body">
        <header className="ed-section-head">
          <h1>{title}</h1>
        </header>
        <p>
          {t(
            '旧刊已发表的作品可按原刊名与期次查询。',
            'Browse earlier publications under their original title and issue.',
          )}
        </p>
        <Link className="ed-link" to={withQuery('/press/' + e.profile.legacyId, { lang: e.lang })}>
          {t('访问旧刊档案', 'Browse the earlier title')} <ArrowRight size={15} aria-hidden />
        </Link>
      </div>
    );
  return (
    <div className="ed-wrap ed-body">
      <header className="ed-section-head">
        <p className="ed-label">{legacy ? e.venue.name : editionName(e.profile, t)}</p>
        <h1>{title}</h1>
      </header>
      {meeting && (
        <div className="ed-program-date">
          <strong>{meeting.id}</strong>
          <time dateTime={meeting.meetingAt}>
            {calendarDate(meeting.meetingAt, e.lang, meeting.timeZone)}
          </time>
          <span>{calendarZone(meeting.timeZone, t)}</span>
        </div>
      )}
      <div className="ed-filters">
        <RecordSearch e={e} query={query} setQuery={(value) => setValue('q', value)} />
        {!meeting && issues.length > 0 && (
          <select
            aria-label={t('期次或届次', 'Issue or edition')}
            value={issue}
            onChange={(event) => setValue('issue', event.target.value)}
          >
            <option value="">{t('全部期次', 'All editions')}</option>
            {issues.map((i) => (
              <option key={i} value={i}>
                {issueLabel(i, e.lang)}
              </option>
            ))}
          </select>
        )}
      </div>
      {s === 'program' && !e.pending && !e.error && list.length ? (
        <ul className="ed-program-list">
          {list.map((a) => (
            <li key={a.id}>
              {a.program?.meetingAt && (
                <time dateTime={a.program.meetingAt}>
                  {calendarDate(a.program.meetingAt, e.lang, a.program.timeZone)}
                </time>
              )}
              <h2>
                <Link to={publicationLink(e, a)}>{a.program?.sessionTitle || a.title}</Link>
              </h2>
              {a.program?.organizer && (
                <p>
                  {t('组织者', 'Organizer')} · {a.program.organizer}
                </p>
              )}
              {a.program?.chair && (
                <p>
                  {t('主持', 'Chair')} · {a.program.chair}
                </p>
              )}
              {a.program?.presenter && (
                <p>
                  {t('报告人', 'Presenter')} · {a.program.presenter}
                </p>
              )}
              {a.program?.presentations?.length ? (
                <ul>
                  {a.program.presentations.map((item, index) => (
                    <li key={index}>
                      <strong>{item.title}</strong> <span>{item.presenters.join(', ')}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{a.abstract}</p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Listing
          e={e}
          items={list}
          expanded={s === 'abstracts'}
          empty={
            query || issue
              ? t('没有符合条件的作品。', 'No matching works.')
              : s === 'program'
                ? t('议程尚未公布。', 'The program has not been announced.')
                : s === 'posters'
                  ? t('暂无公开海报。', 'No posters have been published.')
                  : s === 'abstracts'
                    ? t('摘要集尚未刊出。', 'The abstract book has not been published.')
                    : e.profile.kind === 'conference' && !legacy
                      ? t('论文集尚未刊出。', 'Proceedings have not been published.')
                      : t('暂无已出版作品。', 'No works have been published yet.')
          }
        />
      )}
    </div>
  );
}
