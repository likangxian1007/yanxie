import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { EmbeddedPublishing, Link, Navigate } from './embed';
import { useNavigate, usePublishingHref } from './publishing-href';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronRight, FileText } from 'lucide-react';
import {
  accessAtLeast,
  publishingVenueBatch,
  publishingVenueProfile,
  type PublishingSubmission,
  type SubmissionSummary,
} from '@srh/shared';
import { Button, Input, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { clientId } from '@/lib/client-id';
import { canWrite } from '@/lib/project';
import { authHref, isUnauthorized, useMe, type MeResponse } from '@/lib/session';
import { useDocs } from '@/features/docs/list/use-docs';
import {
  authorManuscriptHref,
  authorOffices,
  authorQueueIndex,
  authorVenue,
  authorVenueHref,
  officeStage,
  officeText,
  type AuthorVenueId,
  submissionStartingFields,
  type StartingAuthorDraft,
} from './author-venues';
import { VenueWorkspace } from './VenueWorkspace';
import { VenueIntake } from './VenueIntake';
import { TokenCommitForm, VenueCalendar } from './VenueWorkflow';
import './private.css';
import './venue-author.css';

type VenueProps = { venue: AuthorVenueId; session: MeResponse };

function VenueDoor({
  children,
  operation,
}: {
  children: (props: VenueProps) => ReactNode;
  operation: 'home' | 'new' | 'manuscript' | 'commit';
}) {
  const { venue: venueParam } = useParams();
  const venue = authorVenue(venueParam ?? '');
  const me = useMe();
  const location = useLocation();
  const [params] = useSearchParams();
  const office = venue ? authorOffices[venue] : null;
  useEffect(() => {
    if (!office) return;
    const previous = document.title;
    document.title = office.name + ' · ' + office.office;
    return () => {
      document.title = previous;
    };
  }, [office]);
  if (!office || !venue || (operation === 'commit' && venue !== 'token-gesture'))
    return (
      <main className="va-missing">
        <h1>投稿入口不存在</h1>
        <Link to="/press">返回期刊与会议</Link>
      </main>
    );
  const next = location.pathname + location.search + location.hash;
  const home = authorVenueHref(venue, '', params);
  const zh = office.lang === 'zh';
  const title =
    operation === 'new'
      ? officeText(office, '提交原稿', 'Submit an original')
      : operation === 'commit'
        ? 'Conference Commitment'
        : office.office;
  return (
    <div className="va-shell" data-venue={office.kind} lang={office.lang}>
      <header className="va-header">
        <div className="va-header-inner">
          <Link className="va-brand" to={home}>
            <span className="va-mark" aria-hidden>
              {office.mark}
            </span>
            <span>
              {office.name}
              <small>{office.office}</small>
            </span>
          </Link>
          <nav aria-label={officeText(office, '作者站导航', 'Author navigation')}>
            {operation !== 'home' && (
              <Link to={home}>{officeText(office, '作者站', 'Author Home')}</Link>
            )}
            <Link to={'/press/' + venue}>{officeText(office, '刊会首页', 'Publication')}</Link>
            {me.data && (
              <Link to="/publishing">
                {officeText(office, '我的全部稿件', 'All my submissions')}
              </Link>
            )}
          </nav>
        </div>
      </header>
      <main className="va-page" key={venue + (me.data?.user.id ?? '')}>
        {me.isPending ? (
          <p role="status">{zh ? '加载中…' : 'Loading…'}</p>
        ) : me.data ? (
          children({ venue, session: me.data })
        ) : isUnauthorized(me.error) ? (
          <section className="va-door">
            <div>
              <h1>{title}</h1>
              <p>
                {officeText(
                  office,
                  '使用研协账号登录，继续当前投稿。',
                  'Sign in with your Thinkloft account to continue.',
                )}
              </p>
              <div className="va-actions">
                <Link className="va-primary" to={authHref('/login', next)}>
                  {officeText(office, '登录后继续', 'Sign in to continue')}{' '}
                  <ArrowRight aria-hidden size={16} />
                </Link>
                <Link className="va-link" to={authHref('/register', next)}>
                  {officeText(office, '注册账号', 'Create an account')}
                </Link>
              </div>
            </div>
            {operation === 'home' && <TrackChoices venue={venue} search={params} />}
          </section>
        ) : (
          <p role="alert">
            {me.error?.message}{' '}
            <Button onClick={() => void me.refetch()}>
              {officeText(office, '重试', 'Try again')}
            </Button>
          </p>
        )}
      </main>
    </div>
  );
}

function useVenueList({ venue, session }: VenueProps) {
  return useQuery({
    queryKey: ['publishing', 'list', session.user.id, 'venue', venue],
    queryFn: ({ signal }) =>
      api.get<SubmissionSummary[]>('/publishing/submissions', { signal, query: { venue } }),
    select: (rows) => rows.filter((row) => row.venue === venue),
  });
}

function TrackChoices({ venue, search }: { venue: AuthorVenueId; search: URLSearchParams }) {
  const office = authorOffices[venue];
  return (
    <div className="va-tracks">
      {office.tracks.map((track) => {
        const params = new URLSearchParams(search);
        params.set('type', track.id);
        return (
          <Link key={track.id} to={authorVenueHref(venue, '/new', params)}>
            <span>
              <strong>{track.name}</strong>
              <small>{track.note}</small>
            </span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        );
      })}
    </div>
  );
}

function ManuscriptLinks({ venue, rows }: { venue: AuthorVenueId; rows: SubmissionSummary[] }) {
  const office = authorOffices[venue];
  if (!rows.length)
    return <p className="va-muted">{officeText(office, '暂无稿件', 'No submissions')}</p>;
  return (
    <ul className="va-manuscripts">
      {rows.map((row) => (
        <li key={row.id}>
          <Link to={authorManuscriptHref(row)}>
            <span>
              {row.manuscriptNumber && <small>{row.manuscriptNumber}</small>}
              <strong>{row.title || officeText(office, '未命名', 'Untitled')}</strong>
            </span>
            <span>
              {officeStage(office, row.stage)}
              {row.dueAt && (
                <time dateTime={row.dueAt}>
                  {new Date(row.dueAt).toLocaleDateString(office.lang)}
                </time>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function VenueHome(props: VenueProps) {
  const { venue } = props;
  const office = authorOffices[venue];
  const list = useVenueList(props);
  const [search] = useSearchParams();
  const [queue, setQueue] = useState(0);
  const rows = list.data ?? [];
  const groups = office.queues.map((_, index) =>
    rows.filter((row) => authorQueueIndex(row.stage) === index),
  );
  const tracks = <TrackChoices venue={venue} search={search} />;
  const loading = list.isPending ? (
    <p role="status">{officeText(office, '稿件加载中…', 'Loading submissions…')}</p>
  ) : list.error ? (
    <p role="alert">
      {list.error.message}{' '}
      <Button onClick={() => void list.refetch()}>{officeText(office, '重试', 'Try again')}</Button>
    </p>
  ) : null;
  const queueSections = office.queues.map((name, index) => (
    <section className="va-queue-group" key={name}>
      <h2>
        {name} <small>{groups[index]!.length}</small>
      </h2>
      <ManuscriptLinks venue={venue} rows={groups[index]!} />
    </section>
  ));
  if (office.kind === 'wall')
    return (
      <>
        <div className="va-heading">
          <h1>稿件处理记录</h1>
          {tracks}
        </div>
        {loading ?? (
          <>
            <nav className="va-queue-tabs" aria-label="稿件状态">
              {office.queues.map((name, index) => (
                <Button key={name} aria-pressed={queue === index} onClick={() => setQueue(index)}>
                  {name} {groups[index]!.length}
                </Button>
              ))}
            </nav>
            <section className="va-rule-panel">
              <h2>{office.queues[queue]}</h2>
              <ManuscriptLinks venue={venue} rows={groups[queue]!} />
            </section>
          </>
        )}
      </>
    );
  if (office.kind === 'archive')
    return (
      <div className="va-dossier-home">
        <aside className="va-rule-panel">
          <h2>立卷</h2>
          {tracks}
        </aside>
        <div>
          <h1>卷宗目录</h1>
          {loading ?? <div className="va-dossiers">{queueSections}</div>}
        </div>
      </div>
    );
  if (office.kind === 'recall')
    return (
      <>
        <div className="va-heading">
          <h1>Author Main Menu</h1>
        </div>
        <div className="va-recall-home">
          <div>
            {loading ?? (
              <div className="va-editorial-list">
                {[queueSections[2], queueSections[0], queueSections[1], queueSections[3]]}
              </div>
            )}
          </div>
          <section className="va-rule-panel">
            <h2>Submit a manuscript</h2>
            {tracks}
          </section>
        </div>
      </>
    );
  if (office.kind === 'comma')
    return (
      <>
        <div className="va-heading">
          <h1>Author Dashboard</h1>
          {tracks}
        </div>
        {loading ?? (
          <div className="va-comma-home">
            <div className="va-dispositions">
              {[2, 0, 1, 3].map((index) => (
                <button
                  type="button"
                  key={index}
                  aria-pressed={queue === index}
                  onClick={() => setQueue(index)}
                >
                  <b>{groups[index]!.length}</b> {office.queues[index]}
                </button>
              ))}
            </div>
            {queueSections[queue]}
          </div>
        )}
      </>
    );
  if (office.kind === 'token') {
    const rounds = [...new Set(rows.map((row) => row.editorial?.batchId))].sort((a, b) =>
      (b ?? '').localeCompare(a ?? ''),
    );
    return (
      <>
        <div className="va-heading">
          <h1>Author Console</h1>
          <Link className="va-link" to={authorVenueHref(venue, '/commit')}>
            Conference Commitment
          </Link>
        </div>
        <VenueCalendar venue={venue} />
        {tracks}
        {loading ??
          (rows.length ? (
            <div className="va-rounds">
              {rounds.map((round) => (
                <section className="va-queue-group" key={round ?? 'drafts'}>
                  <h2>{publishingVenueBatch(venue, round)?.label ?? 'Incomplete submissions'}</h2>
                  <ManuscriptLinks
                    venue={venue}
                    rows={rows.filter((row) => row.editorial?.batchId === round)}
                  />
                </section>
              ))}
            </div>
          ) : (
            <p className="va-muted">No submissions.</p>
          ))}
      </>
    );
  }
  return (
    <>
      <div className="va-heading">
        <h1>提交与管理年会提案</h1>
      </div>
      <VenueCalendar venue={venue} />
      {tracks}
      {loading ?? <div className="va-program-home">{queueSections}</div>}
    </>
  );
}

function BeginSubmission({ venue, session }: VenueProps) {
  const office = authorOffices[venue];
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search] = useSearchParams();
  const type = search.get('type');
  const track = type
    ? office.tracks.find((v) => v.id === type)
    : office.tracks.length === 1
      ? office.tracks[0]
      : undefined;
  const start = useRef(false);
  const priorAttempt = useRef<{ id: string; metadata: string; file: File | null } | null>(null);
  const [draft, setDraft] = useState<StartingAuthorDraft>({});
  const [useSource, setUseSource] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const project = session.projects.find((p) => p.id === search.get('projectId'));
  const docId = search.get('docId');
  const canAttach = Boolean(project && canWrite(project.role));
  const docs = useDocs(canAttach && docId ? (project?.id ?? '') : '');
  const doc = docs.data?.find(
    (d) => d.id === docId && !d.archivedAt && (!d.access || accessAtLeast(d.access, 'edit')),
  );
  const zh = office.lang === 'zh';
  const proposal = venue === 'street-history';
  const maxBytes = 12 * 1024 * 1024;
  const includeSource = Boolean(useSource && doc);
  const fileRule = publishingVenueProfile(venue)?.files.find((item) => item.id === 'main');
  const accepts = fileRule?.format
    .split(' / ')
    .flatMap((ext) => (ext === 'TeX' ? ['.tex', '.zip'] : ['.' + ext.toLowerCase()]))
    .join(',');
  const fileTooLarge = Boolean(file && file.size > maxBytes && !includeSource);
  const length = (value?: string) => Array.from(value?.trim() ?? '').length;
  const hasProposal =
    Math.max(length(draft.fields?.publicAbstract), length(draft.abstract)) >= 30 &&
    (track?.id === 'poster'
      ? length(draft.fields?.posterPlan) >= 8
      : Boolean(
          length(draft.fields?.sessionPlan) >= 8 ||
          draft.program?.presentations?.some((item) => item.title.trim() && item.abstract.trim()),
        ));
  const canContinue = proposal ? hasProposal : Boolean(includeSource || (file && !fileTooLarge));
  const create = useMutation({
    mutationFn: () => {
      const metadata = {
        track: track?.id,
        projectId: canAttach ? project?.id : undefined,
        docId: includeSource ? doc?.id : undefined,
        title: draft.title?.trim() || undefined,
        starting: submissionStartingFields(draft),
      };
      const path = '/publishing/venues/' + venue + '/intake';
      const json = JSON.stringify(metadata);
      const original = proposal || includeSource ? null : file;
      const previous = priorAttempt.current;
      const id =
        previous?.metadata === json && previous.file === original ? previous.id : clientId();
      priorAttempt.current = { id, metadata: json, file: original };
      const options = { headers: { 'Idempotency-Key': id } };
      if (!original) return api.post<PublishingSubmission>(path, metadata, options);
      const form = new FormData();
      form.append('metadata', json);
      form.append('file', original);
      return api.post<PublishingSubmission>(path, form, options);
    },
    onSuccess: (next) => {
      void qc.invalidateQueries({ queryKey: ['publishing', 'list'] });
      navigate(authorManuscriptHref(next), { replace: true });
    },
    onSettled: () => {
      start.current = false;
    },
  });
  if (!track)
    return (
      <section className="va-start">
        <h1>{zh ? '选择稿件类型' : 'Select an article type'}</h1>
        <TrackChoices venue={venue} search={search} />
      </section>
    );
  const original = !proposal && (
    <section className="va-intake-original va-form">
      <label>
        {officeText(office, '主稿原件', 'Original manuscript')}
        <small id="intake-file-format">
          {fileRule?.format} · {officeText(office, '单个文件不超过 12 MiB', 'Up to 12 MiB')}
        </small>
        <Input
          type="file"
          accept={accepts}
          aria-describedby="intake-file-format"
          disabled={includeSource || create.isPending}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      {fileTooLarge && (
        <p role="alert">
          {officeText(office, '原稿超过 12 MiB。', 'The manuscript exceeds 12 MiB.')}
        </p>
      )}
    </section>
  );
  const source = docId && search.get('projectId') && (
    <section className="va-source">
      <h2>{zh ? '来源文档' : 'Source document'}</h2>
      {doc && (
        <>
          <p>
            <FileText aria-hidden size={16} /> {project?.name} / {doc.title}
          </p>
          <label className="va-choice">
            <input
              type="checkbox"
              checked={includeSource}
              disabled={create.isPending}
              onChange={(event) => setUseSource(event.target.checked)}
            />
            {officeText(
              office,
              proposal ? '将此文档随提案导入' : '将此文档用作主稿原件',
              proposal
                ? 'Include this document with the proposal'
                : 'Use this document as the manuscript',
            )}
          </label>
        </>
      )}
      {canAttach && docs.isPending && (
        <p role="status">{officeText(office, '正在核对来源…', 'Checking source access…')}</p>
      )}
      {(!canAttach || (!docs.isPending && !doc)) && (
        <p role="status">
          {officeText(office, '无法导入此文档。', 'This document is unavailable for import.')}
        </p>
      )}
      {docs.error && (
        <Button onClick={() => void docs.refetch()}>
          {officeText(office, '重新核对', 'Retry source check')}
        </Button>
      )}
    </section>
  );
  return (
    <section className="va-start va-start-intake">
      <form
        className="va-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canContinue || start.current) return;
          start.current = true;
          create.mutate();
        }}
      >
        <VenueIntake
          venue={venue}
          track={track}
          draft={draft}
          onChange={setDraft}
          contact={session.user.name}
          disabled={create.isPending}
          original={
            <>
              {original}
              {source}
            </>
          }
        />
        {create.error && <p role="alert">{create.error.message}</p>}
        <div className="va-actions">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={create.isPending}
            disabled={!canContinue}
          >
            {officeText(office, '继续核对', 'Continue to submission details')}
          </Button>
          <Link className="va-link" to={authorVenueHref(venue, '', search)}>
            {zh ? '返回作者站' : 'Back to Author Home'}
          </Link>
        </div>
      </form>
    </section>
  );
}

function VenueDetail({ venue, session }: VenueProps) {
  const { id, submissionId } = useParams();
  const location = useLocation();
  const publishingHref = usePublishingHref();
  const manuscriptId = submissionId ?? id ?? '';
  const office = authorOffices[venue];
  const path = '/publishing/submissions/' + encodeURIComponent(manuscriptId);
  const q = useQuery({
    queryKey: ['publishing', 'detail', session.user.id, manuscriptId],
    queryFn: ({ signal }) => api.get<PublishingSubmission>(path, { signal }),
    refetchInterval: (query) =>
      ['screening', 'reviewing', 'response', 'reassessing'].includes(query.state.data?.stage ?? '')
        ? 60_000
        : false,
  });
  if (q.isPending)
    return <p role="status">{officeText(office, '正在打开稿件…', 'Opening manuscript…')}</p>;
  if (q.error && !q.data)
    return (
      <p role="alert">
        {q.error.message}{' '}
        <Button onClick={() => void q.refetch()}>{officeText(office, '重试', 'Try again')}</Button>
      </p>
    );
  if (!q.data) return null;
  // 课题里打开时地址带 /p/:projectId 前缀，比对时用同一套换算，否则会一直重定向
  const href = publishingHref(authorManuscriptHref(q.data));
  if (location.pathname !== href)
    return <Navigate replace to={href + location.search + location.hash} />;
  return (
    <VenueWorkspace
      key={manuscriptId}
      submission={q.data}
      venue={venue}
      userId={session.user.id}
      path={path}
      refresh={() => void q.refetch()}
    />
  );
}

function Commitment(props: VenueProps) {
  const list = useVenueList(props);
  const [search, setSearch] = useSearchParams();
  const rows = list.data?.filter((row) => row.stage === 'rolling_ready') ?? [];
  const requested = search.get('id');
  const id = rows.find((row) => row.id === requested)?.id ?? rows[0]?.id ?? '';
  return (
    <section className="va-start">
      <h1>Conference Commitment</h1>
      <VenueCalendar venue={props.venue} commitment />
      {list.isPending ? (
        <p role="status">Loading eligible submissions…</p>
      ) : list.error ? (
        <p role="alert">
          {list.error.message} <Button onClick={() => void list.refetch()}>Try again</Button>
        </p>
      ) : rows.length ? (
        <div className="va-form">
          <label>
            Reviewed manuscript
            <Select value={id} onChange={(e) => setSearch({ id: e.target.value })}>
              {rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.manuscriptNumber ? row.manuscriptNumber + ' · ' : ''}
                  {row.title || 'Untitled'}
                </option>
              ))}
            </Select>
          </label>
          <TokenCommitForm key={id} id={id} userId={props.session.user.id} />
        </div>
      ) : (
        <p>No manuscript is ready for commitment.</p>
      )}
    </section>
  );
}

export function VenueAuthorHomePage() {
  return <VenueDoor operation="home">{(props) => <VenueHome {...props} />}</VenueDoor>;
}
export function VenueSubmissionPage() {
  const { search } = useLocation();
  return (
    <VenueDoor operation="new">{(props) => <BeginSubmission key={search} {...props} />}</VenueDoor>
  );
}
export function VenueManuscriptPage() {
  return <VenueDoor operation="manuscript">{(props) => <VenueDetail {...props} />}</VenueDoor>;
}
export function VenueCommitPage() {
  return <VenueDoor operation="commit">{(props) => <Commitment {...props} />}</VenueDoor>;
}

/** 课题外壳里的投稿页（/p/:projectId/submit/...），侧栏保留。 */
export function EmbeddedVenueAuthorHomePage() {
  return (
    <EmbeddedPublishing>
      <VenueAuthorHomePage />
    </EmbeddedPublishing>
  );
}
export function EmbeddedVenueSubmissionPage() {
  return (
    <EmbeddedPublishing>
      <VenueSubmissionPage />
    </EmbeddedPublishing>
  );
}
export function EmbeddedVenueManuscriptPage() {
  return (
    <EmbeddedPublishing>
      <VenueManuscriptPage />
    </EmbeddedPublishing>
  );
}
export function EmbeddedVenueCommitPage() {
  return (
    <EmbeddedPublishing>
      <VenueCommitPage />
    </EmbeddedPublishing>
  );
}
