import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { Link, Navigate } from './embed';
import { useNavigate } from './publishing-href';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  publishingVenue,
  type CitationCheck,
  type PublishingAction,
  type PublishingAuthorInput,
  type PublishingDraft,
  type PublishingIssue,
  type PublishingSubmission,
  type ReviewFinding,
} from '@srh/shared';
import { Button, Select, Textarea } from '@/components/ui';
import { api, ApiRequestError } from '@/lib/api';
import { tr, trServer } from '@/lib/i18n';
import { useMe } from '@/lib/session';
import { AuthorEditor } from './AuthorEditor';
import { ProofPreview } from './ProofPreview';
import { DraftEditor, type DraftSection } from './DraftEditor';
import { AuthorAssistant, EditorialRecord } from './EditorialRecord';
import {
  displayManuscriptNumber,
  manuscriptFieldName,
  presentationName,
  stageName,
} from './labels';
import {
  authorManuscriptHref,
  authorOffices,
  authorVenue,
  legacyAuthorVenue,
} from './author-venues';
import './private.css';
import { ChevronRight } from 'lucide-react';

const actionName: Record<PublishingAction, string> = {
  'approve-roster': tr('确认我的署名'),
  'approve-change': tr('同意署名变更'),
  'cancel-change': tr('取消署名变更'),
  'register-abstract': tr('登记会议摘要'),
  submit: tr('提交匿名稿'),
  respond: tr('发送逐点答复'),
  'prepare-proof': tr('生成最终校样'),
  'approve-proof': tr('确认这版校样'),
  publish: tr('确认公开出版'),
  withdraw: tr('撤回此稿'),
  resubmit: tr('重新投稿'),
  commit: tr('承诺向本会投稿'),
  'official-comment': tr('发送正式评论'),
  'close-response': tr('结束作者讨论'),
};
type Checks = { issues: PublishingIssue[]; references: CitationCheck[] };
const metadataName: Record<CitationCheck['metadata'], string> = {
  matched: tr('书目匹配'),
  mismatch: tr('书目不一致'),
  unverified: tr('书目未核验'),
};
function printField(value: PublishingDraft[keyof PublishingDraft]) {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
type DeskSection =
  DraftSection | 'authors' | 'workflow' | 'preflight' | 'letters' | 'reports' | 'history' | 'proof';
const sections = [
  { id: 'metadata', label: tr('题名与摘要') },
  { id: 'text', label: tr('正文') },
  { id: 'sources', label: tr('参考文献') },
  { id: 'attachments', label: tr('稿件与附件') },
  { id: 'authors', label: tr('作者与贡献') },
  { id: 'preflight', label: tr('投稿前检查') },
  { id: 'workflow', label: tr('稿件操作') },
  { id: 'letters', label: tr('编辑部来信') },
  { id: 'reports', label: tr('评审意见') },
  { id: 'history', label: tr('版本与回信') },
  { id: 'proof', label: tr('校样') },
] as const;
function startingSection(stage: PublishingSubmission['stage']): DeskSection {
  if (stage === 'draft') return 'metadata';
  if (stage === 'proof' || stage === 'accepted') return 'proof';
  if (stage === 'revision' || stage === 'response' || stage === 'rolling_ready') return 'workflow';
  return 'letters';
}
export function SubmissionPage() {
  const { id = '' } = useParams(),
    me = useMe();
  const path = '/publishing/submissions/' + encodeURIComponent(id);
  const q = useQuery({
    queryKey: ['publishing', 'detail', me.data?.user.id, id],
    queryFn: ({ signal }) => api.get<PublishingSubmission>(path, { signal }),
    refetchInterval: (query) =>
      ['reviewing', 'reassessing', 'screening'].includes(query.state.data?.stage ?? '')
        ? 60_000
        : false,
  });
  if (q.isPending)
    return (
      <main className="au-page" role="status">
        {tr('加载中')}
      </main>
    );
  if (q.error && !q.data)
    return (
      <main className="au-page" role="alert">
        {q.error.message} <Button onClick={() => void q.refetch()}>{tr('重试')}</Button>
      </main>
    );
  if (!q.data || !me.data) return null;
  if (authorVenue(q.data.venue)) return <Navigate to={authorManuscriptHref(q.data)} replace />;
  return (
    <Workspace
      key={id + me.data.user.id}
      s={q.data}
      path={path}
      userId={me.data.user.id}
      refresh={() => void q.refetch()}
    />
  );
}
function Workspace({
  s,
  path,
  userId,
  refresh,
}: {
  s: PublishingSubmission;
  path: string;
  userId: string;
  refresh: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [section, setSection] = useState<DeskSection>(() => startingSection(s.stage));
  const pendingField = useRef('');
  useEffect(() => {
    const focusField = pendingField.current;
    if (!focusField) return;
    const ids = focusField.split('.');
    const el =
      document.getElementById('pub-' + focusField) ??
      document.getElementById('pub-' + ids.slice(0, 2).join('.')) ??
      document.getElementById('pub-' + ids[0]);
    el?.focus();
    el?.scrollIntoView?.({ block: 'center' });
    pendingField.current = '';
  }, [section]);

  const [edit, setEdit] = useState<{
    draft: PublishingDraft;
    original: PublishingDraft;
    version: number;
  } | null>(null);
  const [authorDirty, setAuthorDirty] = useState(false);
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [checks, setChecks] = useState<{ result: Checks; revision: number } | null>(null);
  const [reply, setReply] = useState('');
  const [newEvidence, setNewEvidence] = useState('');
  const [confirm, setConfirm] = useState<PublishingAction | null>(null);
  const [found, setFound] = useState<{ finding: ReviewFinding; version: number } | null>(null);
  const venue = publishingVenue(s.venue)!;
  const me = s.authors.find((a) => a.userId === userId),
    contact = Boolean(me?.contact);
  const draft = edit?.draft ?? s.draft;
  const editable =
    Boolean(me) &&
    (['draft', 'revision', 'accepted', 'proof'].includes(s.stage) ||
      (s.stage === 'response' && venue.kind === 'journal'));
  const adoption =
    s.stage === 'draft' && !s.versions.length && !s.manuscriptNumber && contact
      ? legacyAuthorVenue(s.venue)
      : undefined;
  const [adopt, setAdopt] = useState(false);
  const finished = ['rejected', 'withdrawn', 'published', 'transfer_offered'].includes(s.stage);
  const changed = Boolean(edit) || authorDirty;
  useEffect(() => {
    if (!changed && !reply.trim() && !newEvidence.trim()) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [changed, reply, newEvidence]);
  function report(err: unknown) {
    setError(err instanceof Error ? err.message : tr('操作失败'));
    if (err instanceof ApiRequestError && err.code === 'version_conflict') refresh();
    const issues = err instanceof ApiRequestError ? err.details?.issues : null;
    if (
      Array.isArray(issues) &&
      issues.every((v) => typeof v?.field === 'string' && typeof v?.message === 'string')
    )
      setChecks({
        revision: s.revision,
        result: { issues: issues as PublishingIssue[], references: [] },
      });
  }
  async function run(job: () => Promise<void>) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await job();
      return true;
    } catch (err) {
      report(err);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function receive(next: PublishingSubmission) {
    if (next.stage !== s.stage) setSection(startingSection(next.stage));
    qc.setQueryData(['publishing', 'detail', userId, s.id], next);
    if (next.letters.length)
      void qc.invalidateQueries({ queryKey: ['publishing', 'detail', userId, s.id] });
    void qc.invalidateQueries({ queryKey: ['publishing', 'list'] });
  }
  const staleEdit = edit && edit.version !== s.revision;
  const modifiedFields = edit
    ? (Object.keys(edit.draft) as (keyof PublishingDraft)[]).filter(
        (key) => JSON.stringify(edit.draft[key]) !== JSON.stringify(edit.original[key]),
      )
    : [];
  function reapplyDraft() {
    if (!edit) return;
    const changed = Object.fromEntries(modifiedFields.map((key) => [key, edit.draft[key]]));
    setEdit({ draft: { ...s.draft, ...changed }, original: s.draft, version: s.revision });
    setError('');
  }
  function saveDraft() {
    if (!edit) return;
    void run(async () => {
      const next = await api.put<PublishingSubmission>(path + '/draft', {
        baseVersion: edit.version,
        draft: edit.draft,
      });
      receive(next);
      setEdit(null);
      setNotice(tr('稿件已保存。'));
    });
  }
  function saveAuthors(authors: PublishingAuthorInput[], version: number) {
    return run(async () => {
      receive(
        await api.put<PublishingSubmission>(path + '/authors', { baseVersion: version, authors }),
      );
      setNotice(tr('署名更新已提交。'));
    });
  }
  function uploadAsset(slot: 'main' | number, file: File) {
    return run(async () => {
      const data = new FormData();
      data.append('file', file);
      const next = await api.post<PublishingSubmission>(path + '/assets', data, {
        query: { baseVersion: s.revision, slot },
      });
      receive(next);
      setNotice(tr('稿件原件已保存。'));
    });
  }
  function preflight() {
    void run(async () => {
      const result = await api.post<Checks>(path + '/preflight', {});
      setChecks({ result, revision: s.revision });
    });
  }
  function act(action: PublishingAction) {
    void run(async () => {
      const next = await api.post<PublishingSubmission>(path + '/actions', {
        baseVersion: s.revision,
        action,
        newEvidence:
          action === 'respond' && venue.kind === 'conference' && newEvidence.trim()
            ? newEvidence.trim()
            : undefined,
        text:
          action === 'respond' || (action === 'submit' && s.stage === 'revision')
            ? reply
            : undefined,
      });
      receive(next);
      setConfirm(null);
      if (action === 'respond' || action === 'submit') {
        setReply('');
        setNewEvidence('');
      }
      setNotice(tr('操作已完成。'));
      if (action === 'publish' || action === 'withdraw')
        void qc.invalidateQueries({ queryKey: ['press', s.venue] });
    });
  }
  function actionButton(action: PublishingAction, disabled = false) {
    return (
      <Button
        key={action}
        disabled={busy || changed || disabled}
        variant={
          action === 'withdraw'
            ? 'ghost'
            : ['approve-proof', 'prepare-proof', 'submit', 'respond', 'publish'].includes(action)
              ? 'primary'
              : 'secondary'
        }
        onClick={() => {
          if (['withdraw', 'publish', 'cancel-change'].includes(action)) setConfirm(action);
          else act(action);
        }}
      >
        {action === 'submit' && s.stage === 'revision' ? tr('提交修订稿') : actionName[action]}
      </Button>
    );
  }
  function go(field: string) {
    const area = field.split('.')[0];
    const target: DeskSection =
      area === 'authors'
        ? 'authors'
        : area === 'references'
          ? 'sources'
          : area === 'body'
            ? 'text'
            : ['supplements', 'poster', 'mainFile'].includes(area ?? '')
              ? 'attachments'
              : 'metadata';
    pendingField.current = field;
    setSection(target);
  }
  const result = !edit && checks?.revision === s.revision ? checks.result : null;
  const citations = result?.references ?? s.references;
  const version = found ? s.versions.find((v) => v.number === found.version) : null;
  const sourceFields: Record<string, string> = version
    ? Object.fromEntries([
        ['title', version.draft.title],
        ['abstract', version.draft.abstract],
        ['body', version.draft.body],
        ...version.draft.supplements.map((x, i) => ['supplements.' + i, x.title + '\n' + x.text]),
        ...version.draft.references.map((r, i) => [
          'references.' + i,
          [r.title, r.authors, r.year, r.locator, r.doi, r.excerpt].join('\n'),
        ]),
      ])
    : {};
  const findText = found ? sourceFields[found.finding.field] : undefined;
  const index = findText && found ? findText.indexOf(found.finding.quote) : -1;
  const menu = sections.filter(
    (v) => v.id !== 'proof' || ['proof', 'accepted', 'published'].includes(s.stage),
  );
  const confidentialActions = s.stage !== 'withdrawn' && contact;
  const draftSection =
    section === 'metadata' ||
    section === 'text' ||
    section === 'sources' ||
    section === 'attachments'
      ? section
      : null;
  const selectSection = (next: DeskSection) => {
    setSection(next);
    setFound(null);
    setConfirm(null);
  };
  const actionSection = section === 'workflow';
  const nav = (
    <nav className="au-steps" aria-label={tr('稿件导航')}>
      {menu.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-current={section === id ? 'page' : undefined}
          onClick={() => selectSection(id)}
        >
          <span>{label}</span>
          {id === 'letters' && s.letters.length > 0 ? (
            <small>{s.letters.length}</small>
          ) : id === 'reports' && s.reviews.length > 0 ? (
            <small>{s.reviews.length}</small>
          ) : null}
        </button>
      ))}
    </nav>
  );
  return (
    <main
      className="au-page au-desk"
      data-office={venue.kind === 'journal' ? 'journal' : 'conference'}
    >
      <div className="au-casehead">
        <div>
          <Link to="/publishing">{tr('我的稿件')}</Link>
          {s.projectId && (
            <>
              {' '}
              / <Link to={'/p/' + s.projectId + '/publishing'}>{tr('课题稿件')}</Link>
            </>
          )}{' '}
          / <Link to={'/press/' + s.venue}>{venue.name}</Link>
        </div>
        <code>{displayManuscriptNumber(s)}</code>
      </div>
      <div className="au-title">
        <div>
          <h1>{s.draft.title || tr('未命名')}</h1>
          <div className="au-status">
            <b>{stageName[s.stage]}</b>
            <span>{presentationName(s.presentation)}</span>
            {s.dueAt && (
              <time>
                {tr('计划处理时间')} {new Date(s.dueAt).toLocaleString()}
              </time>
            )}
          </div>
        </div>
        <div className="pub-actions">
          {section !== 'workflow' &&
            ['draft', 'revision', 'response', 'rolling_ready'].includes(s.stage) &&
            contact && (
              <Button variant="primary" onClick={() => selectSection('workflow')}>
                {s.stage === 'revision'
                  ? tr('提交修订稿')
                  : s.stage === 'response'
                    ? tr('回复评审')
                    : s.stage === 'rolling_ready'
                      ? actionName.commit
                      : tr('提交匿名稿')}
              </Button>
            )}
          {section === 'workflow' && s.stage === 'revision' && editable && (
            <Button onClick={() => selectSection('metadata')}>{tr('编辑修订稿')}</Button>
          )}
          <Button disabled={busy} onClick={refresh}>
            {tr('刷新')}
          </Button>
          {s.stage === 'published' && (
            <Link className="pub-link" to={'/press/' + s.venue + '/' + s.id}>
              {tr('查看公开作品')}
            </Link>
          )}
        </div>
      </div>
      <div className="au-layout">
        <aside className="au-rail">
          <h2>{venue.kind === 'journal' ? tr('稿件档案') : tr('投稿论坛')}</h2>
          {nav}
          <label className="au-mobile-menu">
            {tr('稿件导航')}
            <Select value={section} onChange={(e) => selectSection(e.target.value as DeskSection)}>
              {menu.map(({ id, label }) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
        </aside>
        <div className="au-content" id="au-desk-content">
          <div
            aria-live="polite"
            className="pub-statebar pub-actions"
            hidden={!error && !notice && !changed && !busy}
          >
            {error && <span role="alert">{error}</span>}
            {notice && <span>{notice}</span>}
            {busy && <span>{tr('正在处理…')}</span>}
            {changed && <span>{tr('有未保存的修改')}</span>}
            {authorDirty && section !== 'authors' && (
              <Button onClick={() => selectSection('authors')}>{tr('查看署名')}</Button>
            )}
            {edit && (
              <>
                <Button
                  onClick={saveDraft}
                  disabled={busy || Boolean(staleEdit) || !editable}
                  variant="primary"
                >
                  {tr('保存稿件')}
                </Button>
                <Button disabled={busy} onClick={() => setEdit(null)}>
                  {tr('放弃本次稿件修改')}
                </Button>
              </>
            )}
          </div>
          {staleEdit && edit && (
            <section className="pub-section">
              <h2>{tr('服务器上的稿件已有更新')}</h2>
              <p>
                {tr(
                  '对照已保存内容后，可将本地改动合入最新版，再保存稿件。未编辑的字段会采用服务器版本。',
                )}
              </p>
              {modifiedFields.map((key) => (
                <details key={key}>
                  <summary>{manuscriptFieldName(key)}</summary>
                  <div className="pub-twocol">
                    <div>
                      <h3>{tr('服务器版本')}</h3>
                      <pre className="pub-source">{printField(s.draft[key])}</pre>
                    </div>
                    <div>
                      <h3>{tr('本地修改')}</h3>
                      <pre className="pub-source">{printField(edit.draft[key])}</pre>
                    </div>
                  </div>
                </details>
              ))}
              <div>
                <Button disabled={busy || !editable} onClick={reapplyDraft}>
                  {tr('将这些改动合入最新稿件')}
                </Button>
              </div>
            </section>
          )}
          {section === 'proof' && (
            <>
              {['accepted', 'proof'].includes(s.stage) && (
                <div className="au-proof-actions">
                  <span>
                    {tr('校样确认')} {s.authors.filter((a) => a.proofApproved).length} /{' '}
                    {s.authors.length}
                  </span>
                  {s.stage === 'accepted' && contact && actionButton('prepare-proof')}
                  {s.stage === 'proof' &&
                    me &&
                    !me.proofApproved &&
                    actionButton('approve-proof', Boolean(s.pendingAuthors))}
                  {s.stage === 'proof' && contact && (
                    <Button
                      disabled={
                        !s.authors.every((a) => a.proofApproved) ||
                        Boolean(s.pendingAuthors) ||
                        changed ||
                        busy
                      }
                      onClick={() => {
                        setSection('workflow');
                        setConfirm('publish');
                      }}
                    >
                      {actionName.publish}
                    </Button>
                  )}
                </div>
              )}
              <ProofPreview s={s} />
            </>
          )}
          {actionSection && (
            <section className="pub-section">
              <h2>{tr('稿件操作')}</h2>
              {adoption && (
                <div className="pub-alert">
                  {adopt ? (
                    <>
                      <p>
                        {tr(
                          '稿件地址、正文、原件和署名将保留。改用 {venue} 的投稿规则后，你可以补齐该刊会要求的材料。',
                          { venue: authorOffices[adoption].name },
                        )}
                      </p>
                      <Button
                        disabled={busy || changed}
                        onClick={() =>
                          void run(async () => {
                            const next = await api.post<PublishingSubmission>(
                              path + '/adopt-venue',
                              { baseVersion: s.revision },
                            );
                            receive(next);
                            navigate(authorManuscriptHref(next), { replace: true });
                          })
                        }
                      >
                        {tr('确认更新稿件')}
                      </Button>{' '}
                      <Button disabled={busy} onClick={() => setAdopt(false)}>
                        {tr('取消')}
                      </Button>
                    </>
                  ) : (
                    <Button disabled={busy || changed} onClick={() => setAdopt(true)}>
                      {tr('改投 {venue}', { venue: authorOffices[adoption].name })}
                    </Button>
                  )}
                </div>
              )}
              <div className="pub-actions">
                {s.pendingAuthors &&
                  !s.rosterApprovals.includes(userId) &&
                  actionButton('approve-change')}
                {s.pendingAuthors && contact && actionButton('cancel-change')}
                {me &&
                  !me.approved &&
                  !s.pendingAuthors &&
                  !finished &&
                  actionButton('approve-roster')}
                {s.stage === 'proof' &&
                  me &&
                  !me.proofApproved &&
                  actionButton('approve-proof', Boolean(s.pendingAuthors))}
                {contact && (
                  <>
                    {venue.kind === 'conference' &&
                      s.stage === 'draft' &&
                      !s.abstractRegistered &&
                      actionButton('register-abstract')}
                    {['draft', 'revision'].includes(s.stage) &&
                      actionButton(
                        'submit',
                        Boolean(s.pendingAuthors) ||
                          !s.authors.every((a) => a.approved) ||
                          (s.stage === 'revision' && !reply.trim()) ||
                          (venue.kind === 'conference' && !s.abstractRegistered),
                      )}
                    {s.stage === 'response' && actionButton('respond', !reply.trim())}
                    {s.stage === 'rolling_ready' && actionButton('commit')}
                    {s.stage === 'accepted' && actionButton('prepare-proof')}
                    {s.stage === 'proof' &&
                      actionButton('publish', !s.authors.every((a) => a.proofApproved))}
                    {['withdrawn', 'rejected', 'transfer_offered'].includes(s.stage) &&
                      actionButton('resubmit')}
                    {confidentialActions && section === 'workflow' && actionButton('withdraw')}
                  </>
                )}
              </div>
              {confirm && (
                <div className="pub-alert" role="group">
                  <p>
                    {confirm === 'publish'
                      ? tr('将公开校样全文、署名、选中的补充材料与海报。任何访客均可阅读。')
                      : confirm === 'withdraw'
                        ? tr('将撤回稿件，并从公开目录中移除已出版作品。')
                        : tr('现有署名变更及待接受的邀请将失效。')}
                  </p>
                  <div className="pub-actions">
                    <Button disabled={busy || changed} onClick={() => act(confirm)}>
                      {actionName[confirm]}
                    </Button>
                    <Button onClick={() => setConfirm(null)}>{tr('取消')}</Button>
                  </div>
                </div>
              )}
              <dl className="au-ledger">
                <dt>{tr('署名确认')}</dt>
                <dd>
                  {s.authors.filter((a) => a.approved).length} / {s.authors.length}
                </dd>
                {s.stage === 'proof' && (
                  <>
                    <dt>{tr('校样确认')}</dt>
                    <dd>
                      {s.authors.filter((a) => a.proofApproved).length} / {s.authors.length}
                    </dd>
                  </>
                )}
              </dl>

              {['response', 'revision'].includes(s.stage) && contact && (
                <label className="pub-field">
                  {s.stage === 'revision' ? tr('修订说明（必填）') : tr('给编辑部的逐点答复')}
                  <Textarea
                    rows={6}
                    maxLength={18000}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                </label>
              )}
              {s.stage === 'response' && venue.kind === 'conference' && contact && (
                <label className="pub-field">
                  {tr('答辩期新材料（选填）')}
                  <Textarea
                    rows={4}
                    maxLength={18000}
                    value={newEvidence}
                    onChange={(e) => setNewEvidence(e.target.value)}
                  />
                </label>
              )}
            </section>
          )}
          {(section === 'authors' || authorDirty) && (
            <div hidden={section !== 'authors'}>
              <AuthorEditor
                s={s}
                editable={
                  contact &&
                  ['draft', 'revision', 'response', 'accepted', 'proof'].includes(s.stage)
                }
                busy={busy || Boolean(edit)}
                onSave={saveAuthors}
                onDirty={setAuthorDirty}
              />
            </div>
          )}
          {section === 'preflight' && (
            <section className="pub-section">
              <h2>{tr('匿名预检与来源核对')}</h2>

              <div>
                <Button disabled={busy || changed} onClick={preflight}>
                  {tr('运行稿件预检')}
                </Button>
              </div>
              {result && (
                <div aria-live="polite">
                  {!result.issues.length ? (
                    <p>{tr('本次预检未发现格式或匿名问题。')}</p>
                  ) : (
                    result.issues.map((issue, i) => (
                      <div className="pub-row" key={i}>
                        <span>{trServer(issue.message)}</span>
                        <Button onClick={() => go(issue.field)}>{tr('定位问题')}</Button>
                      </div>
                    ))
                  )}
                </div>
              )}
              {citations.map((c) => (
                <div className="pub-row" key={c.index}>
                  <div>
                    [{c.index + 1}] {metadataName[c.metadata]} ·{' '}
                    {c.source === 'located' ? tr('已有作者提供的定位') : tr('原文未核验')}
                    <p className="pub-note">{trServer(c.note)}</p>
                  </div>
                  <Button onClick={() => go('references.' + c.index)}>{tr('查看来源')}</Button>
                </div>
              ))}
            </section>
          )}
          {draftSection && (
            <section className="pub-section">
              <h2>{sections.find((i) => i.id === section)?.label}</h2>
              <DraftEditor
                section={draftSection}
                canUpload={!changed && !busy}
                onUpload={uploadAsset}
                draft={draft}
                englishAbstract={s.venue === 'limited-observations'}
                editable={editable && !busy && !authorDirty}
                path={path}
                onChange={(d) =>
                  setEdit({
                    draft: d,
                    original: edit?.original ?? s.draft,
                    version: edit?.version ?? s.revision,
                  })
                }
              />
              {draftSection === 'text' && <AuthorAssistant path={path} />}
            </section>
          )}
          {(section === 'letters' || section === 'reports' || section === 'history') && (
            <div id="pub-editorial">
              <EditorialRecord
                section={section}
                s={s}
                path={path}
                locate={(finding, version) => {
                  setFound({ finding, version });
                  requestAnimationFrame(() => document.getElementById('pub-location')?.focus());
                }}
              />
            </div>
          )}
          {found && (
            <section id="pub-location" tabIndex={-1} className="pub-section">
              <h2>
                {tr('送审原文定位')} · v{found.version}
              </h2>
              <p>{manuscriptFieldName(found.finding.field)}</p>
              {findText && index >= 0 ? (
                <pre className="pub-source">
                  {findText.slice(Math.max(0, index - 220), index)}
                  <mark>{found.finding.quote}</mark>
                  {findText.slice(
                    index + found.finding.quote.length,
                    index + found.finding.quote.length + 220,
                  )}
                </pre>
              ) : (
                <p>{tr('未能在此版本匹配引文，请对照版本原文核对。')}</p>
              )}
              <div>
                <Button onClick={() => setFound(null)}>{tr('关闭')}</Button>
              </div>
            </section>
          )}
          {draftSection && (
            <div className="au-next">
              <Button
                onClick={() => selectSection(menu[menu.findIndex((v) => v.id === section) + 1]!.id)}
              >
                {tr('下一项')} <ChevronRight size={14} />
              </Button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
