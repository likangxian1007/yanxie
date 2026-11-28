import { ArrowRight, Brackets, CalendarDays, MapPin } from 'lucide-react';
import { Link } from '../embed';
import { useNavigate } from '../publishing-href';
import { calendarDate, editionName, visual, withQuery, type Edition } from './catalogue';
import {
  DateSchedule,
  Listing,
  MeetingAvailability,
  SectionLink,
  Submit,
  VenueNav,
} from './PressParts';
import shanghai from './art/shanghai-1903.webp';

export function MeetingMast({ e }: { e: Edition }) {
  const { profile: v, tx: t } = e;
  const design = visual(v.id);
  const token = v.kind === 'conference';
  const Logo = token ? Brackets : MapPin;
  const navigate = useNavigate();
  const meeting = e.meeting;
  return (
    <header className="meeting-header">
      <div className="ed-wrap meeting-mast">
        <Link className="meeting-identity" to={e.href('home')}>
          <Logo size={30} aria-hidden />
          <span>
            <strong>{editionName(v, t)}</strong>
            <small>{design && t(...design.field)}</small>
          </span>
        </Link>
        {(!meeting || meeting.acceptsNew) && (
          <Link className="meeting-author-link" to={e.submit()}>
            {t('投稿入口', 'Submission portal')} <ArrowRight size={15} aria-hidden />
          </Link>
        )}
      </div>
      {meeting && (
        <div className="ed-wrap meeting-edition">
          <label>
            <span>{t('会议届次', 'Edition')}</span>
            <select
              value={meeting.batch.id}
              onChange={(event) =>
                void navigate(e.href(e.section, { edition: event.target.value }))
              }
            >
              {meeting.otherBatches.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <Link
            className="ed-link"
            to={withQuery('/press/' + v.id, {
              edition: meeting.batch.id,
              lang: e.lang,
              view: e.section === 'home' ? undefined : e.section,
            })}
          >
            {t('本届固定链接', 'Edition permalink')}
          </Link>
          {e.section !== 'home' && <MeetingAvailability e={e} />}
        </div>
      )}
      <VenueNav e={e} />
    </header>
  );
}

function TokenHome({ e }: { e: Edition }) {
  const { tx: t } = e;
  const design = visual(e.profile.id)!;
  const batch = e.meeting?.batch;
  return (
    <>
      <section className="token-feature">
        <div className="ed-wrap token-grid">
          <div>
            <p className="ed-label">{t('大会征稿', 'Main conference call')}</p>
            <h1>{t(...design.headline)}</h1>
            <p>{t(...design.call)}</p>
            <SectionLink e={e} to="authors">
              {t('全文征稿与格式', 'Call for papers and formatting')}
            </SectionLink>
          </div>
          <div className="token-plate" aria-hidden>
            <div>
              <span>token</span>
              <span>izer</span>
              <span>’</span>
              <span>s</span>
            </div>
            <div>
              <span>to</span>
              <span>ken</span>
              <span>izer</span>
              <span>’s</span>
            </div>
            <div>
              <span>tokenizer</span>
              <span>’s</span>
            </div>
          </div>
        </div>
      </section>
      <div className="ed-wrap ed-body token-content">
        <section className="token-author">
          <h2>{t('投稿与承诺', 'Submission and commitment')}</h2>
          <MeetingAvailability e={e} />
          {e.meeting?.acceptsNew && (
            <div>
              <h3>{t('全文滚动评审', 'Rolling review')}</h3>
              <p>
                {t(
                  '为首次送审准备匿名长文或短文。稿件在同一轮内收取评审意见、作者答复与综合评审。',
                  'Enter a long or short paper for anonymous review. Receive reviews, respond and obtain a meta-review in the same round.',
                )}
              </p>
              <Submit e={e}>{t('提交全文进入评审', 'Submit a paper for review')}</Submit>
            </div>
          )}
          {(e.meeting?.acceptsNew || e.meeting?.acceptsCommitment) && (
            <div>
              <h3>{t('已评审稿件', 'Reviewed papers')}</h3>
              <p>
                {t(
                  '在承诺窗口选择已收到综合评审的版本，由大会作最终决定。',
                  'During the commitment window, select a version with a completed meta-review for a conference decision.',
                )}
              </p>
              <Submit e={e} route="commit">
                {t('提交已评审版本', 'Commit a reviewed paper')}
              </Submit>
            </div>
          )}
          <div className="ed-rule-heading">
            <h2>{t('论文集', 'Proceedings')}</h2>
            <SectionLink e={e} to="contents" />
          </div>
          <Listing
            e={e}
            items={e.articles.slice(0, 3)}
            empty={t('论文集尚未刊出。', 'Proceedings have not been published.')}
          />
        </section>
        {batch && (
          <aside className="token-schedule">
            <div>
              <CalendarDays size={22} aria-hidden />
              <h2>{t('征稿日程', 'Submission dates')}</h2>
            </div>
            <p className="ed-label">{batch.id}</p>
            <DateSchedule e={e} batch={batch} />
          </aside>
        )}
      </div>
    </>
  );
}

function StreetHome({ e }: { e: Edition }) {
  const { tx: t } = e;
  const design = visual(e.profile.id)!;
  const batch = e.meeting?.batch;
  return (
    <>
      <section className="street-feature">
        <div className="ed-wrap street-bill">
          <div>
            <p className="ed-label">
              {t('公共史年会 · 征集提案', 'Annual meeting · Call for proposals')}
            </p>
            <h1>{t(...design.headline)}</h1>
            <p>{t(...design.call)}</p>
            <SectionLink e={e} to="authors" />
          </div>
          <figure>
            <img
              src={shanghai}
              alt={t('1903 年上海街景明信片', 'Postcard of a Shanghai street in 1903')}
            />
            <figcaption>
              <a
                href="https://commons.wikimedia.org/wiki/File:Chinesische_Strassen_Szene_in_Shanghai_1903.jpg"
                rel="noreferrer"
              >
                {t('上海街景，1903 年明信片', 'Shanghai street scene, postcard, 1903')}
              </a>
            </figcaption>
          </figure>
        </div>
      </section>
      <div className="ed-wrap ed-body street-index">
        <section className="street-program">
          <h2>{t('公开节目', 'Public program')}</h2>
          {batch && (
            <p className="ed-label">
              <time dateTime={batch.meetingAt}>
                {calendarDate(batch.meetingAt, e.lang, batch.timeZone)}
              </time>
            </p>
          )}
          <SectionLink e={e} to="program" />
          <SectionLink e={e} to="abstracts" />
          <SectionLink e={e} to="posters" />
        </section>
        <section className="street-proposal">
          <h2>{t('专题与海报提案', 'Sessions and poster proposals')}</h2>
          <MeetingAvailability e={e} />
          {e.meeting?.acceptsNew && (
            <>
              <div>
                <h3>{t('专题', 'Thematic session')}</h3>
                <p>
                  {t(
                    '组织者提交整组报告，列明主席、各分报告题目与报告人。',
                    'The organizer submits a panel with a chair, talk titles and named speakers.',
                  )}
                </p>
                <Submit e={e} route="new" type="session">
                  {t('提交专题', 'Propose a session')}
                </Submit>
              </div>
              <div>
                <h3>{t('个人海报', 'Individual poster')}</h3>
                <p>
                  {t(
                    '一位报告人围绕已有史料提出展示构想。入选后提交公开海报。',
                    'One presenter proposes a display based on existing sources. Submit the final poster after acceptance.',
                  )}
                </p>
                <Submit e={e} route="new" type="poster">
                  {t('提交个人海报', 'Propose a poster')}
                </Submit>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}

export function MeetingHome({ e }: { e: Edition }) {
  return e.profile.kind === 'conference' ? <TokenHome e={e} /> : <StreetHome e={e} />;
}
