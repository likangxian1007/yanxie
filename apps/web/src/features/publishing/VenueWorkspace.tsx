import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from './embed';
import { useQueryClient } from '@tanstack/react-query';
import {
  publishingVenueProfile,
  publishingVenueBatch,
  type CitationCheck,
  type PublishingAuthorInput,
  type PublishingDraft,
  type PublishingIssue,
  type PublishingSubmission,
} from '@srh/shared';
import { Button, Markdown, Textarea } from '@/components/ui';
import { ApiRequestError, api } from '@/lib/api';
import { AuthorEditor } from './AuthorEditor';
import { FileDownload } from './ManuscriptFile';
import { ProofPreview } from './ProofPreview';
import { VenueDraft, type VenueDraftSection } from './VenueDraft';
import { VenueFiles } from './VenueFiles';
import { TokenDiscussion, VenueRecord } from './VenueWorkflow';
import {
  authorOffices,
  authorVenueHref,
  officeStage,
  officeText,
  type AuthorVenueId,
  venueDate,
} from './author-venues';

type Section =
  | VenueDraftSection
  | 'files'
  | 'authors'
  | 'check'
  | 'letters'
  | 'reviews'
  | 'versions'
  | 'proof'
  | 'discussion';
type Step = readonly [id: Section, title: string];
type Actions =
  | 'approve-roster'
  | 'approve-change'
  | 'cancel-change'
  | 'submit'
  | 'resubmit'
  | 'respond'
  | 'prepare-proof'
  | 'approve-proof'
  | 'publish'
  | 'withdraw'
  | 'official-comment'
  | 'close-response';

const officeSteps: Record<AuthorVenueId, readonly Step[]> = {
  'wall-acoustics': [
    ['metadata', '稿件信息'],
    ['methods', '测量条件与校准'],
    ['files', 'Word、测点图与声级文件'],
    ['references', '来源登记'],
    ['authors', '署名确认'],
    ['check', '核对并送稿'],
    ['letters', '处理记录'],
    ['reviews', '审稿意见'],
    ['versions', '留档版本'],
    ['proof', '核对校样'],
  ],
  'archival-evidence': [
    ['metadata', '卷首'],
    ['methods', '著录、调阅与异文'],
    ['references', '卷页与底本'],
    ['files', '匿名卷、署名页与影像'],
    ['authors', '署名登记'],
    ['check', '核卷送审'],
    ['letters', '卷宗批复'],
    ['reviews', '匿名审读'],
    ['versions', '卷宗留档'],
    ['proof', '公开清样'],
  ],
  'subject-to-recall': [
    ['metadata', 'Article Type and Abstract'],
    ['methods', 'Design and Protocol'],
    ['stage2', 'Stage 2 Report'],
    ['references', 'References'],
    ['authors', 'Authors'],
    ['files', 'Attach Files and Approve PDF'],
    ['check', 'Approve Submission'],
    ['letters', 'Editorial Correspondence'],
    ['reviews', 'Reviewer Reports'],
    ['versions', 'Submission History'],
    ['proof', 'Production Proof'],
  ],
  'spare-comma': [
    ['metadata', 'Type, Title & Abstract'],
    ['files', 'File Upload & Designations'],
    ['methods', 'Editions, Endnotes & Rights'],
    ['references', 'Sources'],
    ['authors', 'Authors & Institutions'],
    ['check', 'Review & Submit'],
    ['letters', 'Decision Letters'],
    ['reviews', 'Reviewer Reports'],
    ['versions', 'Revision History'],
    ['proof', 'Author Proof'],
  ],
  'token-gesture': [
    ['metadata', 'Paper Profile'],
    ['methods', 'Research Checklist'],
    ['files', 'PDF and Supplementary Material'],
    ['references', 'References'],
    ['authors', 'Author List'],
    ['check', 'Submit to Review Round'],
    ['discussion', 'Official Reviews and Discussion'],
    ['letters', 'Notifications'],
    ['versions', 'Revisions'],
    ['proof', 'Camera-ready'],
  ],
  'street-history': [
    ['metadata', '题名与议程摘要'],
    ['program', '人员与分报告'],
    ['methods', '材料与现场安排'],
    ['body', '已交提案原文'],
    ['files', '展示与佐证材料'],
    ['references', '来源清单'],
    ['authors', '署名与确认'],
    ['check', '核对并提交提案'],
    ['letters', '程序委员会来信'],
    ['versions', '历次提交'],
    ['proof', '议程与展示校样'],
  ],
};

function defaultSection(s: PublishingSubmission, venue: AuthorVenueId): Section {
  if (s.stage === 'draft') return 'metadata';
  if (s.stage === 'in_principle') return 'stage2';
  if (['accepted', 'proof', 'published'].includes(s.stage)) return 'proof';
  if (venue === 'token-gesture' && ['response', 'reassessing', 'rolling_ready'].includes(s.stage))
    return 'discussion';
  if (s.stage === 'revision' || s.stage === 'response') return 'check';
  return 'letters';
}

function changedDraft(original: PublishingDraft, edited: PublishingDraft, remote: PublishingDraft) {
  const updated = { ...remote };
  const differ = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  for (const key of Object.keys(edited) as (keyof PublishingDraft)[]) {
    if (key !== 'venueData' && differ(original[key], edited[key]))
      Object.assign(updated, { [key]: edited[key] });
  }
  if (original.venueData && edited.venueData && remote.venueData) {
    const from = original.venueData;
    const to = edited.venueData;
    const current = remote.venueData;
    updated.venueData = {
      ...current,
      anonymity: from.anonymity === to.anonymity ? current.anonymity : to.anonymity,
      fields: {
        ...current.fields,
        ...Object.fromEntries(
          Object.entries(to.fields).filter(([key, value]) => from.fields[key] !== value),
        ),
      },
      ...(differ(from.program, to.program) && to.program ? { program: to.program } : {}),
    };
  }
  return updated;
}

function sectionForIssue(field: string, office: AuthorVenueId): Section {
  if (field.includes('program')) return 'program';
  if (
    field.startsWith('files') ||
    field.startsWith('packet') ||
    field === 'mainFile' ||
    field.startsWith('supplements')
  )
    return 'files';
  if (field.startsWith('authors') || field.startsWith('roster')) return 'authors';
  if (field.startsWith('references')) return 'references';
  if (field === 'body') return office === 'street-history' ? 'metadata' : 'files';
  if (field === 'poster') return office === 'street-history' ? 'body' : 'files';
  if (office === 'street-history' && field.endsWith('publicAbstract')) return 'metadata';
  if (
    /^venueData\.fields\.(?:deviations|results|stage2Materials)$/.test(field) &&
    office === 'subject-to-recall' &&
    !field.endsWith('.results')
  )
    return 'stage2';
  if (field.startsWith('venueData.fields')) return 'methods';
  return 'metadata';
}

function VenueProof({
  s,
  path,
  venue,
}: {
  s: PublishingSubmission;
  path: string;
  venue: AuthorVenueId;
}) {
  if (venue !== 'street-history')
    return <ProofPreview s={s} language={authorOffices[venue].lang} />;
  const frozen = ['proof', 'published'].includes(s.stage)
    ? s.versions
        .slice()
        .reverse()
        .find((v) => v.kind === 'proof')
    : undefined;
  const draft = frozen?.draft ?? s.draft;
  const program = draft.venueData?.program;
  const batch = publishingVenueBatch(s.venue, s.editorial?.batchId);
  const session = draft.venueData?.track === 'session';
  const poster = (frozen?.fileEntries ?? s.files?.entries)?.find(
    (entry) => entry.role === 'poster',
  );
  return (
    <article className="va-program-proof">
      <header>
        <p>
          {batch?.label ?? '议程预览'}
          {frozen && ' · v' + frozen.number}
        </p>
        <h3>{draft.title || '未命名提案'}</h3>
        {batch && (
          <p>
            会议日期 <time dateTime={batch.meetingAt}>{venueDate(venue, batch.meetingAt)}</time> ·{' '}
            {batch.timeZone}
          </p>
        )}
      </header>
      <p>{draft.venueData?.fields.publicAbstract}</p>
      {session ? (
        <>
          <dl className="au-ledger">
            <dt>组织者</dt>
            <dd>{program?.organizer}</dd>
            <dt>主席／主持人</dt>
            <dd>{program?.chair}</dd>
          </dl>
          <ol className="va-program-items">
            {program?.presentations?.map((item, index) => (
              <li key={index}>
                <h4>{item.title}</h4>
                <p>{item.presenters.join('、')}</p>
                <p>{item.abstract}</p>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <p>展示者 · {program?.presenter}</p>
          {draft.poster && <Markdown>{draft.poster}</Markdown>}
          {poster && (
            <FileDownload
              asset={poster.asset}
              path={path}
              downloadPath={path + '/files/' + poster.asset.id}
            />
          )}
        </>
      )}
    </article>
  );
}

function WorkflowAction({
  id,
  label,
  disabled,
  primary,
  onAction,
}: {
  id: Actions;
  label: string;
  disabled: boolean;
  primary: boolean;
  onAction: (id: Actions) => void;
}) {
  return (
    <Button
      variant={primary ? 'primary' : 'secondary'}
      disabled={disabled}
      onClick={() => onAction(id)}
    >
      {label}
    </Button>
  );
}

export function VenueWorkspace({
  submission: s,
  venue,
  userId,
  path,
  refresh,
}: {
  submission: PublishingSubmission;
  venue: AuthorVenueId;
  userId: string;
  path: string;
  refresh: () => void;
}) {
  const office = authorOffices[venue];
  const text = (zh: string, en: string) => officeText(office, zh, en);
  const qc = useQueryClient();
  const detailKey = ['publishing', 'detail', userId, s.id];
  const [selected, select] = useState<Section | undefined>();
  const [edit, setEdit] = useState<{
    baseVersion: number;
    original: PublishingDraft;
    draft: PublishingDraft;
  } | null>(null);
  const [rosterDirty, setRosterDirty] = useState(false);
  const [reply, setReply] = useState('');
  const [confirm, setConfirm] = useState<Actions>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [checks, setChecks] = useState<{
    revision: number;
    issues: PublishingIssue[];
    references?: CitationCheck[];
  }>();
  const [focus, setFocus] = useState<{ field: string; section: Section }>();
  const lock = useRef(false);
  const record = useRef(s);
  const draft = edit?.draft ?? s.draft;
  const rrStage2 = s.stage === 'in_principle' || s.editorial?.rrStage === 2;
  const author = s.authors.find((item) => item.userId === userId);
  const contact = Boolean(author?.contact);
  const canRevise =
    Boolean(author) &&
    (['draft', 'revision', 'in_principle', 'accepted', 'proof'].includes(s.stage) ||
      (s.stage === 'response' && office.kind !== 'token' && office.kind !== 'street'));
  const authorLock = busy || rosterDirty;
  const stale = Boolean(edit && edit.baseVersion !== s.revision);
  const finalPhase = ['accepted', 'proof', 'published'].includes(s.stage);
  const posterText = finalPhase && draft.venueData?.track === 'poster';
  const priorProposal =
    venue === 'street-history' &&
    !s.intakeFingerprint &&
    Boolean(draft.body.trim()) &&
    draft.body !== publishingVenueProfile(venue)?.template;
  const steps = officeSteps[venue]
    .filter(
      ([id]) =>
        (id !== 'stage2' || rrStage2) &&
        (id !== 'proof' || finalPhase) &&
        (id !== 'body' || priorProposal || posterText),
    )
    .map(([id, label]): Step => [id, id === 'body' && posterText ? '海报展示文字' : label]);
  const section =
    selected && steps.some(([id]) => id === selected) ? selected : defaultSection(s, venue);
  const phaseTitle = steps.find(([id]) => id === section)?.[1];
  const frozen = s.versions.filter((v) => v.kind !== 'proof').at(-1);
  const batch = publishingVenueBatch(venue, s.editorial?.batchId);
  const track = office.tracks.find((item) => item.id === draft.venueData?.track);
  const disabled = authorLock || Boolean(edit);
  useEffect(() => {
    record.current = s;
  }, [s]);
  useEffect(() => {
    if (!edit && !rosterDirty && !reply.trim()) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [edit, rosterDirty, reply]);
  useEffect(() => {
    if (!focus || focus.section !== section) return;
    const element =
      document.getElementById('va-field-' + focus.field) ??
      document.getElementById('pub-' + focus.field) ??
      document.getElementById('va-active-step');
    element?.focus();
    element?.scrollIntoView?.({ block: 'center' });
  }, [focus, section]);

  function report(cause: unknown) {
    setError(cause instanceof Error ? cause.message : text('操作失败', 'The operation failed.'));
    if (!(cause instanceof ApiRequestError)) return;
    if (cause.code === 'version_conflict') refresh();
    const candidate = cause.details?.issues;
    if (
      Array.isArray(candidate) &&
      candidate.every(
        (item) => item && typeof item.field === 'string' && typeof item.message === 'string',
      )
    ) {
      setChecks({ revision: record.current.revision, issues: candidate as PublishingIssue[] });
      select('check');
    }
  }

  function receive(next: PublishingSubmission) {
    if (next.stage !== record.current.stage) select(defaultSection(next, venue));
    record.current = next;
    qc.setQueryData(detailKey, next);
    void qc.invalidateQueries({ queryKey: ['publishing', 'list'] });
  }

  async function run(job: () => Promise<void>) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await qc.cancelQueries({ queryKey: detailKey, exact: true });
      await job();
      return true;
    } catch (cause) {
      report(cause);
      return false;
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  async function saveDraft() {
    if (!edit) return record.current;
    const next = await api.put<PublishingSubmission>(path + '/draft', {
      baseVersion: edit.baseVersion,
      draft: edit.draft,
    });
    setEdit(null);
    receive(next);
    setNotice(text('投稿资料已保存', 'Submission details saved'));
    return next;
  }

  async function beforeFileChange() {
    if (rosterDirty) throw new Error(text('请先保存署名修改。', 'Save byline changes first.'));
    if (!edit) {
      await qc.cancelQueries({ queryKey: detailKey, exact: true });
      return record.current;
    }
    let saved: PublishingSubmission | undefined;
    const ok = await run(async () => {
      saved = await saveDraft();
    });
    if (!ok || !saved)
      throw new Error(
        text('请先解决资料保存问题。', 'Resolve the submission details error first.'),
      );
    return saved;
  }

  function submitAction(action: Actions, values: { text?: string; seat?: string } = {}) {
    return run(async () => {
      const next = await api.post<PublishingSubmission>(path + '/actions', {
        baseVersion: record.current.revision,
        action,
        ...values,
      });
      receive(next);
      setConfirm(undefined);
      if (action === 'respond' || action === 'submit') setReply('');
      setNotice(text('操作已完成', 'Action completed'));
      if (action === 'publish' || action === 'withdraw')
        void qc.invalidateQueries({ queryKey: ['press'] });
    });
  }

  function requestAction(id: Actions) {
    if (['publish', 'withdraw', 'cancel-change', 'close-response'].includes(id)) {
      setConfirm(id);
      return;
    }
    const needsReply = id === 'respond' || (id === 'submit' && s.stage === 'revision');
    void submitAction(id, needsReply ? { text: reply.trim() } : {});
  }
  const action = (id: Actions, label: string, stop = false, primary = false) => (
    <WorkflowAction
      key={id}
      id={id}
      label={label}
      disabled={disabled || stop}
      primary={primary}
      onAction={requestAction}
    />
  );

  const pendingRosterUser = Boolean(
    s.pendingAuthors?.some((item) => item.userId === userId) || author,
  );
  const approvals = (
    <div className="va-actions">
      {s.pendingAuthors &&
        pendingRosterUser &&
        !s.rosterApprovals.includes(userId) &&
        action('approve-change', text('同意署名变更', 'Approve byline change'))}
      {s.pendingAuthors &&
        contact &&
        action('cancel-change', text('取消署名变更', 'Cancel byline change'))}
      {author &&
        !author.approved &&
        !s.pendingAuthors &&
        ['draft', 'revision', 'in_principle'].includes(s.stage) &&
        action('approve-roster', text('确认我的署名', 'Confirm my byline'))}
    </div>
  );
  const sectionLink = (id: Section, label: string) => (
    <Button
      onClick={() => {
        select(id);
        setConfirm(undefined);
      }}
    >
      {label}
    </Button>
  );
  function focusIssue(field: string) {
    let target = sectionForIssue(field, venue);
    if (venue === 'subject-to-recall' && rrStage2 && field.endsWith('.results')) target = 'stage2';
    select(target);
    const key = field.includes('program.presentations')
      ? 'program'
      : field.startsWith('references')
        ? 'references'
        : field.split('.').at(-1);
    setFocus({
      field: field === 'body' && target === 'metadata' ? 'abstract' : (key ?? field),
      section: target,
    });
  }

  const sentTitle =
    s.stage === 'in_principle'
      ? 'Submit Stage 2'
      : s.stage === 'revision'
        ? text('提交修订稿', 'Submit revision')
        : venue === 'street-history'
          ? '正式提交提案'
          : venue === 'token-gesture'
            ? 'Submit to review round'
            : venue === 'wall-acoustics'
              ? '正式投稿'
              : text('正式投稿', 'Submit manuscript');

  const responseBox = (s.stage === 'revision' ||
    (s.stage === 'response' && office.kind !== 'token' && office.kind !== 'street')) &&
    contact && (
      <label>
        {venue === 'spare-comma'
          ? 'Response to the decision letter'
          : text('逐点答复', 'Point-by-point response')}
        {venue === 'spare-comma' && (
          <small>
            Quote each request, then give the response and page or endnote number in the revised
            document.
          </small>
        )}
        <Textarea
          value={reply}
          maxLength={18_000}
          rows={6}
          onChange={(event) => setReply(event.target.value)}
        />
      </label>
    );

  const confirmation = confirm && (
    <div className="va-alert" role="group">
      <p>
        {confirm === 'publish'
          ? text(
              '将公开此校样和已勾选公开的材料。',
              'This will publish the approved proof and selected public files.',
            )
          : confirm === 'withdraw'
            ? text(
                '此稿将撤回，已公开的作品将从刊会撤下。',
                'This withdraws the manuscript and removes the published article.',
              )
            : confirm === 'close-response'
              ? 'Close author discussion and send the replies for reassessment?'
              : text(
                  '拟采用的署名及相关待接受邀请将失效。',
                  'This will cancel the proposed byline and its pending invitations.',
                )}
      </p>
      <div className="va-actions">
        <Button disabled={disabled} onClick={() => void submitAction(confirm)}>
          {text('确认', 'Confirm')}
        </Button>
        <Button disabled={busy} onClick={() => setConfirm(undefined)}>
          {text('取消', 'Cancel')}
        </Button>
      </div>
    </div>
  );

  let panel: ReactNode;
  if (section === 'authors') panel = approvals;
  else if (section === 'files')
    panel = (
      <VenueFiles
        submission={s}
        editable={canRevise && !authorLock}
        onUpdate={receive}
        onBeforeChange={beforeFileChange}
      />
    );
  else if (section === 'letters' || section === 'reviews' || section === 'versions')
    panel = <VenueRecord s={s} venue={venue} section={section} path={path} />;
  else if (section === 'discussion')
    panel = (
      <TokenDiscussion
        s={s}
        canReply={s.stage === 'response' && contact}
        disabled={disabled}
        onReply={(seat, text) => submitAction('official-comment', { seat, text })}
        onClose={() => setConfirm('close-response')}
      />
    );
  else if (section === 'proof')
    panel = (
      <>
        <div className="va-actions">
          <p>
            {text('校样确认', 'Proof approvals')}{' '}
            {s.authors.filter((item) => item.proofApproved).length} / {s.authors.length}
          </p>
          {s.stage === 'accepted' &&
            contact &&
            action(
              'prepare-proof',
              venue === 'street-history'
                ? '生成议程与展示校样'
                : text('生成最终校样', 'Prepare final proof'),
              Boolean(s.pendingAuthors),
              true,
            )}
          {s.stage === 'proof' &&
            author &&
            !author.proofApproved &&
            action(
              'approve-proof',
              text('确认这版校样', 'Approve this proof'),
              Boolean(s.pendingAuthors),
              true,
            )}
          {s.stage === 'proof' &&
            contact &&
            action(
              'publish',
              venue === 'street-history'
                ? '发布议程'
                : text('确认公开出版', 'Publish approved proof'),
              Boolean(s.pendingAuthors) || !s.authors.every((item) => item.proofApproved),
            )}
          {s.stage === 'published' && (
            <Link className="va-link" to={'/press/' + venue + '/' + encodeURIComponent(s.id)}>
              {text('查看公开作品', 'View published work')}
            </Link>
          )}
        </div>
        <VenueProof s={s} path={path} venue={venue} />
      </>
    );
  else if (section === 'check')
    panel = (
      <div className="va-form">
        {s.stage === 'revision' &&
          sectionLink('letters', text('查阅修回要求', 'Read revision requirements'))}
        {s.stage === 'in_principle' && sectionLink('stage2', 'Edit Stage 2 report')}
        {contact &&
          ['draft', 'revision', 'in_principle'].includes(s.stage) &&
          !s.files?.packet?.approvedAt &&
          sectionLink(
            'files',
            text('核对文件并批准送审版', 'Review files and approve the submission PDF'),
          )}
        {responseBox}
        <div className="va-actions">
          <Button
            disabled={disabled}
            onClick={() =>
              void run(async () => {
                const result = await api.post<{
                  issues: PublishingIssue[];
                  references?: CitationCheck[];
                }>(path + '/preflight', {});
                setChecks({ revision: s.revision, ...result });
              })
            }
          >
            {text('检查稿件', 'Run submission checks')}
          </Button>
          {contact &&
            ['draft', 'revision', 'in_principle'].includes(s.stage) &&
            action(
              'submit',
              sentTitle,
              Boolean(s.pendingAuthors) ||
                !s.authors.every((item) => item.approved) ||
                (s.stage === 'revision' && !reply.trim()),
              true,
            )}
          {contact &&
            s.stage === 'response' &&
            office.kind !== 'token' &&
            office.kind !== 'street' &&
            action('respond', text('发送答复', 'Send response'), !reply.trim(), true)}
          {contact && venue === 'token-gesture' && s.stage === 'rolling_ready' && (
            <Link
              className="va-link"
              to={authorVenueHref('token-gesture', '/commit') + '?id=' + encodeURIComponent(s.id)}
            >
              Choose version and commit
            </Link>
          )}
          {contact &&
            ['withdrawn', 'rejected', 'transfer_offered', 'rolling_ready'].includes(s.stage) &&
            action(
              'resubmit',
              venue === 'token-gesture'
                ? 'Prepare a new review round'
                : text('重新投稿', 'Resubmit'),
            )}
          {contact && s.stage !== 'withdrawn' && action('withdraw', text('撤回此稿', 'Withdraw'))}
        </div>
        {approvals}
        <p>
          {text('署名确认', 'Confirmed bylines')} {s.authors.filter((item) => item.approved).length}{' '}
          / {s.authors.length}
        </p>
        {checks && checks.revision === s.revision && !edit && (
          <div className="va-check-results" aria-live="polite">
            {checks.issues.length === 0 ? (
              <p>{text('稿件预检通过。', 'Submission checks passed.')}</p>
            ) : (
              checks.issues.map((issue, index) => (
                <div key={index} className="va-check-issue" data-level={issue.level}>
                  <span>{issue.message}</span>
                  <Button onClick={() => focusIssue(issue.field)}>
                    {text('定位', 'Open field')}
                  </Button>
                </div>
              ))
            )}
            {checks.references?.map((reference) => (
              <p className="va-muted" key={reference.index}>
                [{reference.index + 1}] {reference.note}
              </p>
            ))}
          </div>
        )}
      </div>
    );
  else
    panel = (
      <VenueDraft
        venue={venue}
        submission={s}
        section={section}
        draft={draft}
        disabled={!canRevise || authorLock}
        onChange={(next) =>
          setEdit({
            original: edit?.original ?? s.draft,
            draft: next,
            baseVersion: edit?.baseVersion ?? s.revision,
          })
        }
      />
    );

  const selectStep = (id: Section) => {
    select(id);
    setFocus(undefined);
    setConfirm(undefined);
  };
  const next = steps[steps.findIndex(([id]) => id === section) + 1];
  return (
    <div className="au-page va-workspace">
      <div className="va-record-header">
        <div>
          <p className="va-record-number">
            {s.manuscriptNumber ?? text('尚未正式投稿', 'Submission incomplete')}
            {frozen && ' · v' + frozen.number}
          </p>
          <h1>{s.draft.title || text('未命名稿件', 'Untitled manuscript')}</h1>
          <p>
            {track?.name}{' '}
            <span className="va-stage" data-stage={s.stage}>
              {venue === 'token-gesture' &&
              s.stage === 'reassessing' &&
              s.editorial?.committedVersion
                ? 'Awaiting conference decision'
                : officeStage(office, s.stage)}
            </span>
          </p>
        </div>
        <div className="va-record-actions">
          {batch && (
            <p>
              {batch.label}
              {s.editorial?.committedVersion && ' · committed v' + s.editorial.committedVersion}
            </p>
          )}
          {s.dueAt && (
            <time dateTime={s.dueAt}>
              {venueDate(venue, s.dueAt)} {batch?.timeZone ?? 'UTC+08:00'}
            </time>
          )}
          <Button onClick={refresh} disabled={busy}>
            {text('刷新状态', 'Refresh status')}
          </Button>
        </div>
      </div>
      {venue === 'subject-to-recall' && draft.venueData?.track === 'registered-report' && (
        <ol className="va-protocol" aria-label="Registered Report stages">
          <li aria-current={!rrStage2 ? 'step' : undefined}>Stage 1 · Protocol</li>
          <li aria-current={s.stage === 'in_principle' ? 'step' : undefined}>
            In-principle acceptance{' '}
            {s.editorial?.acceptedProtocolVersion && ' · v' + s.editorial.acceptedProtocolVersion}
          </li>
          <li aria-current={rrStage2 && s.stage !== 'in_principle' ? 'step' : undefined}>
            Stage 2 · Results and deviations
          </li>
        </ol>
      )}
      <div className="va-layout">
        <nav className="va-steps" aria-label={text('稿件栏目', 'Manuscript sections')}>
          {steps.map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-current={id === section ? 'step' : undefined}
              onClick={() => selectStep(id)}
            >
              {id === 'program' && draft.venueData?.track === 'poster' ? '个人展示者' : label}
            </button>
          ))}
        </nav>
        <div className="va-body">
          {(error || notice || edit || rosterDirty || busy) && (
            <div className="va-alert" aria-live="polite">
              {error && <p role="alert">{error}</p>}
              {notice && <p>{notice}</p>}
              {busy && <p>{text('正在处理…', 'Working…')}</p>}
              {rosterDirty &&
                section !== 'authors' &&
                sectionLink('authors', text('有未保存的署名修改', 'Unsaved byline changes'))}
              {edit && (
                <>
                  <p>{text('有未保存的投稿资料', 'Unsaved submission details')}</p>
                  <div className="va-actions">
                    <Button
                      variant="primary"
                      disabled={authorLock || stale || !canRevise}
                      onClick={() =>
                        void run(async () => {
                          await saveDraft();
                        })
                      }
                    >
                      {text('保存投稿资料', 'Save submission details')}
                    </Button>
                    <Button disabled={busy} onClick={() => setEdit(null)}>
                      {text('放弃本次修改', 'Discard local changes')}
                    </Button>
                  </div>
                  {stale && (
                    <div className="va-actions">
                      <p>
                        {text(
                          '服务器上的稿件已有更新。可保留本次编辑的字段，其余字段采用服务器版本。',
                          'A newer version of these submission details is available. You can apply your changed fields to it.',
                        )}
                      </p>
                      <Button
                        disabled={authorLock || !canRevise}
                        onClick={() =>
                          setEdit({
                            baseVersion: s.revision,
                            original: s.draft,
                            draft: changedDraft(edit.original, edit.draft, s.draft),
                          })
                        }
                      >
                        {text('将本次修改合入最新版', 'Apply changes to the latest version')}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          <section className="va-panel">
            <h2 id="va-active-step" tabIndex={-1}>
              {section === 'program' && draft.venueData?.track === 'poster'
                ? '个人展示者'
                : phaseTitle}
            </h2>
            {panel}
            {confirmation}
            {(section === 'authors' || rosterDirty) && (
              <div hidden={section !== 'authors'}>
                <AuthorEditor
                  s={s}
                  language={office.lang}
                  editable={
                    contact &&
                    !(venue === 'token-gesture' && s.stage === 'response') &&
                    ['draft', 'revision', 'response', 'in_principle', 'accepted', 'proof'].includes(
                      s.stage,
                    )
                  }
                  busy={busy || Boolean(edit)}
                  onDirty={setRosterDirty}
                  onSave={(authors: PublishingAuthorInput[], baseVersion: number) =>
                    run(async () =>
                      receive(
                        await api.put<PublishingSubmission>(path + '/authors', {
                          baseVersion,
                          authors,
                        }),
                      ),
                    )
                  }
                />
              </div>
            )}
            {next &&
              canRevise &&
              [
                'metadata',
                'methods',
                'body',
                'program',
                'stage2',
                'references',
                'files',
                'authors',
              ].includes(section) && (
                <div className="va-next">{sectionLink(next[0], next[1] + ' →')}</div>
              )}
          </section>
        </div>
      </div>
    </div>
  );
}
