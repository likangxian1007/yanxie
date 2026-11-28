import { useRef, useState } from 'react';
import { Link } from './embed';
import { useNavigate } from './publishing-href';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  publishingVenueBatch,
  publishingVenueBatches,
  publishingVenueWindow,
  type PublishingSubmission,
  type PublishingVenueBatch,
} from '@srh/shared';
import { Button, Markdown, Select, Textarea } from '@/components/ui';
import { api, resolveApiUrl } from '@/lib/api';
import {
  venueDate,
  authorManuscriptHref,
  authorOffices,
  authorVenueHref,
  officeText,
  type AuthorVenueId,
} from './author-venues';
import { FileDownload } from './ManuscriptFile';

export function VenueCalendar({
  venue,
  commitment = false,
}: {
  venue: AuthorVenueId;
  commitment?: boolean;
}) {
  const now = new Date();
  const instant = now.toISOString();
  const token = venue === 'token-gesture';
  const { current, next } = publishingVenueWindow(venue, now);
  const activeCommit = publishingVenueBatches(venue, now).find(
    (item) =>
      item.commitOpensAt &&
      item.commitDueAt &&
      item.commitOpensAt <= instant &&
      instant < item.commitDueAt,
  );
  const primary = commitment ? activeCommit : current;
  const future = commitment
    ? publishingVenueBatches(venue, now).find(
        (item) => item.commitOpensAt && item.commitOpensAt > instant,
      )
    : next;
  const selected = primary ?? future;
  if (!selected) return null;
  const entries: [string, string | undefined][] = commitment
    ? [
        ['Commitment opens', selected.commitOpensAt],
        ['Commitment deadline', selected.commitDueAt],
        ['Decision', selected.decisionAt],
        ['Camera-ready deadline', selected.finalDueAt],
      ]
    : token
      ? [
          ['Submissions open', selected.opensAt],
          ['Full-paper deadline', selected.submissionDueAt],
          ['Reviews released', selected.reviewsAt],
          ['Author discussion closes', selected.responseDueAt],
        ]
      : [
          ['提案开放', selected.opensAt],
          ['提案截止', selected.submissionDueAt],
          ['提案决定', selected.decisionAt],
          ['议程校样截止', selected.finalDueAt],
          ['会议日期', selected.meetingAt],
        ];
  return (
    <section className="va-calendar">
      <div>
        <h2>{selected.label}</h2>
        <p>
          {selected.timeZone} ·{' '}
          {primary ? (token ? 'Open now' : '开放中') : token ? 'Upcoming' : '即将开放'}
        </p>
      </div>
      <dl>
        {entries.map(
          ([label, date]) =>
            date && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <time dateTime={date}>{venueDate(venue, date)}</time>
                </dd>
              </div>
            ),
        )}
      </dl>
    </section>
  );
}

function commitWindowOpen(round: PublishingVenueBatch | undefined, now: string) {
  return Boolean(
    round?.commitOpensAt &&
    round.commitDueAt &&
    round.commitOpensAt <= now &&
    now < round.commitDueAt,
  );
}

export function TokenCommitForm({ id, userId }: { id: string; userId: string }) {
  const path = '/publishing/submissions/' + encodeURIComponent(id);
  const key = ['publishing', 'detail', userId, id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.get<PublishingSubmission>(path, { signal }),
  });
  const [version, setVersion] = useState('');
  const [batchId, setBatch] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const lock = useRef(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const submission = query.data;
  const batch = publishingVenueBatch('token-gesture', submission?.editorial?.batchId);
  const reviewed = submission?.editorial?.reviewedVersion;
  const ready = Boolean(
    submission?.venue === 'token-gesture' &&
    submission.stage === 'rolling_ready' &&
    batch &&
    reviewed,
  );
  const canSubmit =
    ready &&
    version === String(reviewed) &&
    batchId === batch?.id &&
    confirmed &&
    commitWindowOpen(batch, new Date().toISOString());
  const commit = useMutation({
    mutationFn: () =>
      api.post<PublishingSubmission>(path + '/actions', {
        baseVersion: submission?.revision,
        action: 'commit',
        batchId,
        reviewedVersion: Number(version),
      }),
    onSuccess: (next) => {
      qc.setQueryData(key, next);
      void qc.invalidateQueries({ queryKey: ['publishing', 'list'] });
      navigate(authorManuscriptHref(next), { replace: true });
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  if (query.isPending) return <p role="status">Loading review details…</p>;
  if (query.error && !submission)
    return (
      <p role="alert">
        {query.error.message} <Button onClick={() => void query.refetch()}>Try again</Button>
      </p>
    );
  if (!ready || !submission || !batch)
    return <p>Reviews and a meta-review are required before commitment.</p>;
  const contact = submission.authors.some((author) => author.userId === userId && author.contact);
  return (
    <form
      className="va-form va-rule-panel"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit && contact && !lock.current) {
          lock.current = true;
          commit.mutate();
        }
      }}
    >
      <label>
        Reviewed version
        <Select value={version} onChange={(event) => setVersion(event.target.value)}>
          <option value="">Select a reviewed version</option>
          <option value={String(reviewed)}>Version {reviewed} · reviews and meta-review</option>
        </Select>
      </label>
      <label>
        Conference edition
        <Select value={batchId} onChange={(event) => setBatch(event.target.value)}>
          <option value="">Select an edition</option>
          <option value={batch.id}>Token Gesture · {batch.id.replace(/^TG-/, '')}</option>
        </Select>
      </label>
      <p>
        {batch.commitOpensAt && venueDate('token-gesture', batch.commitOpensAt)} –{' '}
        {batch.commitDueAt && venueDate('token-gesture', batch.commitDueAt)} {batch.timeZone}
      </p>
      {!commitWindowOpen(batch, new Date().toISOString()) && (
        <p role="status">Commitment for this edition is outside its submission window.</p>
      )}
      {!contact && <p>The submitting contact must confirm this commitment.</p>}
      <label className="va-choice">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        Send this frozen version and its reviews to the Token Gesture program committee.
      </label>
      {commit.error && <p role="alert">{commit.error.message}</p>}
      <div className="va-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={!contact || !canSubmit}
          loading={commit.isPending}
        >
          Commit reviewed version
        </Button>
        <Link className="va-link" to={authorManuscriptHref(submission)}>
          Open manuscript record
        </Link>
      </div>
    </form>
  );
}

export function TokenDiscussion({
  s,
  canReply,
  disabled,
  onReply,
  onClose,
}: {
  s: PublishingSubmission;
  canReply: boolean;
  disabled: boolean;
  onReply: (seat: string, text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const latestVersion =
    s.editorial?.reviewedVersion ?? s.versions.filter((v) => v.kind !== 'proof').at(-1)?.number;
  const batch = publishingVenueBatch(s.venue, s.editorial?.batchId);
  const instant = new Date().toISOString();
  const canRespond = Boolean(canReply && batch?.responseDueAt && instant < batch.responseDueAt);
  const grouped = [...new Set(s.reviews.map((review) => review.version))].sort((a, b) => b - a);
  return (
    <div className="va-thread">
      {batch && <h2>{batch.label}</h2>}
      {canReply && batch?.responseDueAt && (
        <p className="va-muted">
          Author discussion closes {venueDate('token-gesture', batch.responseDueAt)}{' '}
          {batch.timeZone}.
        </p>
      )}
      {s.editorial?.metaReviews
        .slice()
        .reverse()
        .map((review) => (
          <article className="va-meta-review" key={review.version}>
            <h2>Meta-review · v{review.version}</h2>
            <Markdown>{review.text}</Markdown>
          </article>
        ))}
      {grouped.map((version) => (
        <section className="va-review-version" key={version}>
          <h2>Official reviews · v{version}</h2>
          {s.reviews
            .filter((review) => review.version === version)
            .map((review) => {
              const initial = s.editorial?.reviewUpdates.find(
                (update) => update.version === version && update.seat === review.seat,
              );
              const final = Boolean(
                initial || s.editorial?.metaReviews.some((item) => item.version === version),
              );
              const key = version + ':' + review.seat;
              const comments = (s.editorial?.comments ?? []).filter(
                (comment) => comment.version === version && comment.seat === review.seat,
              );
              return (
                <article className="va-official-review" key={key}>
                  <header>
                    <h3>{review.seat}</h3>
                    <span>
                      Initial {initial?.previous.score ?? review.score}/5{' '}
                      {final && <> · Final {review.score}/5</>}
                    </span>
                  </header>
                  <p>{review.claim}</p>
                  <p>{review.reason}</p>
                  {initial && (
                    <p className="va-muted">
                      Score change: {review.score - initial.previous.score > 0 ? '+' : ''}
                      {review.score - initial.previous.score} · {initial.reason}
                    </p>
                  )}
                  {review.findings.map((finding, index) => (
                    <div className="va-finding" key={index}>
                      <blockquote>{finding.quote}</blockquote>
                      <p>{finding.effect}</p>
                      <p>{finding.request}</p>
                    </div>
                  ))}
                  {comments.map((comment, index) => (
                    <div className="va-official-reply" key={index}>
                      <h4>Author official comment</h4>
                      <Markdown>{comment.text}</Markdown>
                    </div>
                  ))}
                  {canRespond && latestVersion === version && comments.length < 2 && (
                    <form
                      className="va-form va-official-reply"
                      onSubmit={async (event) => {
                        event.preventDefault();
                        if (drafts[key]?.trim() && (await onReply(review.seat, drafts[key]))) {
                          setDrafts((previous) => ({ ...previous, [key]: '' }));
                        }
                      }}
                    >
                      <label>
                        Reply to {review.seat}
                        <Textarea
                          value={drafts[key] ?? ''}
                          maxLength={18_000}
                          rows={3}
                          onChange={(event) =>
                            setDrafts((previous) => ({ ...previous, [key]: event.target.value }))
                          }
                        />
                      </label>
                      <div>
                        <Button type="submit" disabled={disabled || !drafts[key]?.trim()}>
                          Post official comment
                        </Button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
        </section>
      ))}
      {canRespond && (
        <Button disabled={disabled} onClick={onClose}>
          Close author discussion
        </Button>
      )}
      {s.stage === 'rolling_ready' && (
        <Link
          className="va-primary"
          to={authorVenueHref('token-gesture', '/commit') + '?id=' + encodeURIComponent(s.id)}
        >
          Choose version and commit
        </Link>
      )}
      {!s.reviews.length && <p>No official reviews yet.</p>}
    </div>
  );
}

export function VenueRecord({
  s,
  venue,
  section,
  path,
}: {
  s: PublishingSubmission;
  venue: AuthorVenueId;
  section: 'letters' | 'reviews' | 'versions';
  path: string;
}) {
  const office = authorOffices[venue];
  const text = (zh: string, en: string) => officeText(office, zh, en);
  if (section === 'letters')
    return s.letters.length ? (
      s.letters
        .slice()
        .reverse()
        .map((letter, index) => (
          <details key={letter.id} open={index === 0}>
            <summary>
              {letter.subject} ·{' '}
              <time dateTime={letter.createdAt}>{venueDate(venue, letter.createdAt)}</time>
            </summary>
            <div className="va-correspondence">
              <Markdown>{letter.body}</Markdown>
              {letter.signature && <p className="va-letter-signature">{letter.signature}</p>}
              {letter.suggestedVenue && (
                <Link
                  className="va-link"
                  to={'/submit/' + encodeURIComponent(letter.suggestedVenue)}
                >
                  {text('前往建议刊会', 'Open suggested venue')}
                </Link>
              )}
            </div>
          </details>
        ))
    ) : (
      <p className="va-muted">{text('暂无来信。', 'No correspondence yet.')}</p>
    );
  if (section === 'reviews') {
    if (venue === 'street-history')
      return <p className="va-muted">提案决定与可公开给作者的意见见「程序委员会来信」。</p>;
    return s.reviews.length ? (
      s.reviews
        .slice()
        .reverse()
        .map((review, index) => (
          <details key={review.seat + review.version + index} open={index === 0}>
            <summary>
              {review.seat} · v{review.version}
            </summary>
            <div className="va-correspondence">
              <p>{review.claim}</p>
              <p>{review.reason}</p>
              {review.findings.map((finding, item) => (
                <div className="va-finding" key={item}>
                  <blockquote>{finding.quote}</blockquote>
                  <p>{finding.effect}</p>
                  <p>{finding.request}</p>
                  <details>
                    <summary>{text('查阅本版送审原文', 'View reviewed version')}</summary>
                    <pre className="pub-source">
                      {s.versions.find((version) => version.number === review.version)?.draft.body}
                    </pre>
                  </details>
                </div>
              ))}
            </div>
          </details>
        ))
    ) : (
      <p className="va-muted">{text('暂无评审意见。', 'No reviewer reports yet.')}</p>
    );
  }
  return (
    <div className="va-form">
      {s.versions
        .slice()
        .reverse()
        .map((version) => (
          <details key={version.number}>
            <summary>
              {version.number === s.editorial?.acceptedProtocolVersion
                ? 'Accepted protocol'
                : text('冻结版本', 'Frozen version')}{' '}
              · v{version.number} · {venueDate(venue, version.createdAt)}
            </summary>
            <div className="va-correspondence">
              <h3>{version.draft.title}</h3>
              <p>{version.draft.abstract}</p>
              <pre className="pub-source">{version.draft.body}</pre>
              {version.draft.mainFile && (
                <FileDownload asset={version.draft.mainFile} path={path} />
              )}
              {version.packet && (
                <a
                  className="va-link"
                  href={resolveApiUrl(
                    path + '/packet/' + encodeURIComponent(version.packet.fingerprint),
                  )}
                  target="_blank"
                  rel="noreferrer"
                >
                  {text('查看此版审稿 PDF', 'Open version PDF')}
                </a>
              )}
              {version.fileEntries?.map(({ asset, role }) => (
                <FileDownload
                  asset={asset}
                  path={path}
                  key={role + asset.id}
                  downloadPath={path + '/files/' + asset.id}
                />
              ))}
            </div>
          </details>
        ))}
      {s.responses.map((reply, index) => (
        <details key={reply.at + index}>
          <summary>
            {text('逐点回信', 'Response letter')} · v{reply.version}
          </summary>
          <Markdown>{reply.text}</Markdown>
        </details>
      ))}
      {!s.versions.length && (
        <p className="va-muted">
          {text('正式提交后生成冻结记录。', 'Frozen versions appear after submission.')}
        </p>
      )}
    </div>
  );
}
