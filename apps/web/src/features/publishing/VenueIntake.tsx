import type { ReactNode } from 'react';
import { publishingVenueProfile } from '@srh/shared';
import { Input, Select, Textarea } from '@/components/ui';
import { authorOffices, type AuthorVenueId, type StartingAuthorDraft } from './author-venues';
import { ProgramEditor } from './VenueDraft';
import { VenueCalendar } from './VenueWorkflow';

type Track = (typeof authorOffices)[AuthorVenueId]['tracks'][number];

export function VenueIntake({
  venue,
  track,
  draft,
  onChange,
  contact,
  disabled,
  original,
}: {
  venue: AuthorVenueId;
  track: Track;
  draft: StartingAuthorDraft;
  onChange: (draft: StartingAuthorDraft) => void;
  contact: string;
  disabled: boolean;
  original: ReactNode;
}) {
  const office = authorOffices[venue];
  const profile = publishingVenueProfile(venue);
  const en = office.lang === 'en';
  const title = (label = en ? 'Title' : '题名') => (
    <label>
      {label}
      <Input
        value={draft.title ?? ''}
        maxLength={500}
        onChange={(e) => onChange({ ...draft, title: e.target.value })}
      />
    </label>
  );
  const abstract = (label = en ? 'Abstract' : '摘要') => (
    <label>
      {label}
      <Textarea
        rows={4}
        maxLength={6000}
        value={draft.abstract ?? ''}
        onChange={(e) => onChange({ ...draft, abstract: e.target.value })}
      />
    </label>
  );
  const field = (id: string, rows = 3) => {
    const rule = profile?.fields.find(
      (item) => item.id === id && (!item.tracks || item.tracks.includes(track.id)),
    );
    if (!rule) return null;
    const inputId = 'intake-' + id;
    return (
      <label key={id}>
        {rule.label}
        <small id={inputId + '-help'}>{rule.help}</small>
        <Textarea
          id={inputId}
          aria-describedby={inputId + '-help'}
          rows={rows}
          maxLength={5000}
          value={draft.fields?.[id] ?? ''}
          onChange={(e) =>
            onChange({ ...draft, fields: { ...draft.fields, [id]: e.target.value } })
          }
        />
      </label>
    );
  };
  const packet = (roles: string[], heading: string) => (
    <aside className="va-intake-files">
      <h2>{heading}</h2>
      <dl>
        {roles.map((role) => {
          const file = profile?.files.find((item) => item.id === role);
          return (
            file && (
              <div key={role}>
                <dt>{file.label}</dt>
                <dd>{file.format}</dd>
              </div>
            )
          );
        })}
      </dl>
    </aside>
  );

  if (venue === 'wall-acoustics') {
    return (
      <fieldset
        disabled={disabled}
        aria-labelledby="venue-intake-title"
        className="va-intake va-intake-wall"
      >
        <header>
          <h1 id="venue-intake-title">声学实测登记</h1>
        </header>
        {original}
        <div className="va-intake-split">
          <div className="va-intake-panel va-form">
            {title('实测稿题名')}
            <section className="va-form">
              <h2>现场记录</h2>
              <div className="va-intake-grid">
                {field('samplingLocations')}
                {field('instrumentCalibration')}
              </div>
              <div className="va-intake-grid">
                {field('measurementPeriod')}
                {field('soundLevels')}
              </div>
            </section>
          </div>
          {packet(['main', 'plate', 'measurement'], '需附材料')}
        </div>
      </fieldset>
    );
  }
  if (venue === 'archival-evidence') {
    return (
      <fieldset
        disabled={disabled}
        aria-labelledby="venue-intake-title"
        className="va-intake va-intake-archive"
      >
        <header>
          <h1 id="venue-intake-title">立卷 · {track.name}</h1>
        </header>
        {original}
        <div className="va-intake-dossier">
          <section className="va-intake-panel va-form">
            <h2>卷首登记</h2>
            {title('卷内稿件题名')}
            {field('archiveLocator', 3)}
          </section>
          <section className="va-intake-panel va-form">
            <h2>卷内材料</h2>
            {field(track.id === 'edition' ? 'transcription' : 'textualVariants', 3)}
            {field('accessAndRights', 3)}
          </section>
        </div>
        {packet(['main', 'title-page', 'evidence'], '送审文件')}
      </fieldset>
    );
  }
  if (venue === 'subject-to-recall') {
    const registered = track.id === 'registered-report';
    return (
      <fieldset
        disabled={disabled}
        aria-labelledby="venue-intake-title"
        className="va-intake va-intake-recall"
      >
        <header>
          <h1 id="venue-intake-title">{track.name}</h1>
          <p>
            {registered
              ? 'Stage 1: protocol and outcome data status'
              : 'Completed study: target, design and results'}
          </p>
        </header>
        {original}
        <div className="va-intake-split">
          <section className="va-intake-panel va-form">
            <h2>Article Details</h2>
            {title()}
            {abstract()}
            {field('replicationTarget')}
            {registered ? field('preDataDeclaration') : field('results')}
          </section>
          <aside className="va-intake-panel va-form">
            <fieldset className="va-form">
              <legend>Review Model</legend>
              {profile?.anonymity.map((item) => (
                <label className="va-choice" key={item.id}>
                  <input
                    type="radio"
                    name="new-recall-anonymity"
                    checked={(draft.anonymity ?? profile.anonymity[0]?.id) === item.id}
                    onChange={() => onChange({ ...draft, anonymity: item.id })}
                  />
                  {item.label.split(' / ').at(-1)}
                </label>
              ))}
            </fieldset>
            <p className="va-muted">
              Next, check the files and authors, then open and approve the review PDF.
            </p>
          </aside>
        </div>
      </fieldset>
    );
  }
  if (venue === 'spare-comma') {
    return (
      <fieldset
        disabled={disabled}
        aria-labelledby="venue-intake-title"
        className="va-intake va-intake-comma"
      >
        <header>
          <h1 id="venue-intake-title">Type, Title &amp; Abstract</h1>
        </header>
        {original}
        <div className="va-intake-split">
          <section className="va-intake-panel va-form">
            <dl className="au-ledger">
              <dt>Manuscript type</dt>
              <dd>{track.name}</dd>
            </dl>
            {title()}
            {abstract()}
            {field('editions', 3)}
          </section>
          <div className="va-intake-designations">
            {packet(['main', 'title-page'], 'File Designations')}
            <p className="va-muted">
              Keep the byline on its own page. Retain an editable DOCX or TeX source for revision
              and production.
            </p>
          </div>
        </div>
      </fieldset>
    );
  }
  if (venue === 'token-gesture') {
    const limit = track.id === 'long' ? 8 : 4;
    return (
      <fieldset
        disabled={disabled}
        aria-labelledby="venue-intake-title"
        className="va-intake va-intake-token"
      >
        <header>
          <h1 id="venue-intake-title">{track.name}</h1>
          <p>Up to {limit} pages of main text in the review PDF.</p>
        </header>
        {original}
        <VenueCalendar venue={venue} />
        <section className="va-intake-panel va-form">
          <h2>Paper Profile</h2>
          {title('Paper title')}
          {abstract('Abstract for this review round')}
          {field('researchArea', 2)}
        </section>
      </fieldset>
    );
  }
  const poster = track.id === 'poster';
  return (
    <fieldset
      disabled={disabled}
      aria-labelledby="venue-intake-title"
      className="va-intake va-intake-street"
    >
      <header>
        <h1 id="venue-intake-title">{poster ? '个人海报提案' : '专题整场提案'}</h1>
      </header>
      {original}
      <section className="va-intake-panel va-form">
        <h2>{poster ? '展示信息' : '议程信息'}</h2>
        <div className="va-intake-grid">
          {title(poster ? '海报题名' : '专题名称')}
          <label>
            提案语言
            <Select
              value={draft.language ?? 'zh'}
              onChange={(e) =>
                onChange({ ...draft, language: e.target.value === 'en' ? 'en' : 'zh' })
              }
            >
              <option value="zh">中文</option>
              <option value="en">English</option>
            </Select>
          </label>
        </div>
        {abstract('提案摘要（供委员会审阅，至少 30 字）')}
        {field('publicAbstract')}
        {field(poster ? 'posterPlan' : 'sessionPlan')}
      </section>
      <section className="va-intake-panel va-form">
        <h2>{poster ? '展示者' : '组织者、主席与分报告'}</h2>
        <ProgramEditor
          track={track.id}
          program={
            draft.program ??
            (poster ? undefined : { presentations: [{ title: '', presenters: [], abstract: '' }] })
          }
          contact={contact}
          disabled={disabled}
          onChange={(program) => onChange({ ...draft, program })}
        />
      </section>
    </fieldset>
  );
}
