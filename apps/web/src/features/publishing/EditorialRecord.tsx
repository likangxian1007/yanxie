import { useState } from 'react';
import { Link } from './embed';
import { useMutation } from '@tanstack/react-query';
import { publishingVenue } from '@srh/shared';
import type {
  PublishingLetter,
  PublishingReview,
  PublishingSubmission,
  PublishingVersion,
  ReviewFinding,
} from '@srh/shared';
import { FileDownload } from './ManuscriptFile';
import { Button, Markdown, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { displayManuscriptNumber, manuscriptFieldName } from './labels';
import { tr } from '@/lib/i18n';
import { authorVenue, authorVenueHref, legacyAuthorVenue } from './author-venues';

const recommendation = (v: PublishingReview['recommendation']) =>
  ({ accept: tr('录用'), minor: tr('小修'), major: tr('大修'), reject: tr('退稿') })[v];
const reviewerNames: Record<string, string> = {
  contribution: tr('贡献评审'),
  method: tr('方法评审'),
  evidence: tr('证据评审'),
  materials: tr('材料评审'),
  programme: tr('议程评审'),
  presentation: tr('展示评审'),
};
function Translation({ path }: { path: string }) {
  const [language, setLanguage] = useState<'zh' | 'en'>('zh');
  const translated = useMutation({
    mutationFn: () => api.post<{ text: string }>(path, { language }),
  });
  return (
    <>
      <div className="pub-actions au-translation">
        <Select
          aria-label={tr('译文语言')}
          value={language}
          disabled={translated.isPending}
          onChange={(e) => {
            setLanguage(e.target.value === 'en' ? 'en' : 'zh');
            translated.reset();
          }}
        >
          <option value="zh">{tr('中文')}</option>
          <option value="en">{tr('英文')}</option>
        </Select>
        <Button loading={translated.isPending} onClick={() => translated.mutate()}>
          {tr('译文')}
        </Button>
      </div>
      {translated.error && <p role="alert">{translated.error.message}</p>}
      {translated.data && (
        <div>
          <Markdown>{translated.data.text}</Markdown>
        </div>
      )}
    </>
  );
}
function Letter({
  letter,
  path,
  s,
}: {
  letter: PublishingLetter;
  path: string;
  s: PublishingSubmission;
}) {
  const venue = publishingVenue(s.venue)!;
  const target = letter.suggestedVenue ? publishingVenue(letter.suggestedVenue) : undefined;
  const submitTo = target && (authorVenue(target.id) ?? legacyAuthorVenue(target.id));
  const signatory = venue.kind === 'journal' ? tr('编辑部') : tr('程序委员会');
  return (
    <article className="au-letter">
      <header>
        <h3>{venue.name}</h3>
      </header>
      <dl className="au-letter-meta">
        <dt>{tr('稿号')}</dt>
        <dd>
          {displayManuscriptNumber(s)} · v{letter.version}
        </dd>
        <dt>{tr('日期')}</dt>
        <dd>
          <time>{letter.createdAt.slice(0, 10)}</time>
        </dd>
        <dt>{tr('收件人')}</dt>
        <dd>{s.authors.find((a) => a.contact)?.name ?? s.authors.map((a) => a.name).join(', ')}</dd>
      </dl>
      <h4>{letter.subject}</h4>
      <Markdown>{letter.body}</Markdown>
      {target && (
        <p className="pub-actions">
          <Link to={'/press/' + target.id + '?view=authors'}>
            {target.name} · {tr('投稿须知')}
          </Link>
          {submitTo && <Link to={authorVenueHref(submitTo)}>{tr('前往建议刊会投稿')}</Link>}
        </p>
      )}
      <footer>
        {letter.signature ? (
          <strong>{letter.signature}</strong>
        ) : (
          <>
            <strong>{venue.name}</strong>
            <span>{signatory}</span>
          </>
        )}
      </footer>
      <div className="au-letter-controls">
        <Translation path={path + '/letters/' + encodeURIComponent(letter.id) + '/translate'} />
        {letter.delivery && (
          <small>
            {
              { pending: tr('邮件待发送'), retrying: tr('邮件正在重试'), sent: tr('邮件已发送') }[
                letter.delivery
              ]
            }
          </small>
        )}
      </div>
    </article>
  );
}
function Snapshot({ version: v, path }: { version: PublishingVersion; path: string }) {
  return (
    <details className="pub-divider">
      <summary>
        v{v.number} ·{' '}
        {{ submission: tr('送审稿'), revision: tr('修订稿'), proof: tr('最终校样') }[v.kind]} ·{' '}
        {v.createdAt.slice(0, 10)}
      </summary>
      <div className="pub-group">
        <h3>{v.draft.title}</h3>
        {v.draft.mainFile && <FileDownload path={path} asset={v.draft.mainFile} />}
        {v.draft.supplements.map(
          (item, i) => item.file && <FileDownload key={i} path={path} asset={item.file} />,
        )}
        <p>{v.authors.map((a) => a.name).join(' · ')}</p>
        <p>{v.draft.abstract}</p>
        <pre className="pub-source">{v.draft.body}</pre>
        {v.draft.poster && <pre className="pub-source">{v.draft.poster}</pre>}
      </div>
    </details>
  );
}
export function EditorialRecord({
  s,
  path,
  locate,
  section,
}: {
  s: PublishingSubmission;
  path: string;
  section: 'letters' | 'reports' | 'history';
  locate: (finding: ReviewFinding, version: number) => void;
}) {
  const [letterId, setLetterId] = useState('');
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const selectedReview =
    reviewIndex !== null && reviewIndex < s.reviews.length ? reviewIndex : s.reviews.length - 1;
  const letters = s.letters.slice().reverse();
  const letter = letters.find((l) => l.id === letterId) ?? letters[0];
  if (section === 'letters')
    return (
      <section className="pub-section">
        <div className="au-section-head">
          <h2>{tr('编辑部来信')}</h2>
          {letters.length > 1 && (
            <Select
              aria-label={tr('信件')}
              value={letter?.id}
              onChange={(e) => setLetterId(e.target.value)}
            >
              {letters.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.createdAt.slice(0, 10)} · {l.subject}
                </option>
              ))}
            </Select>
          )}
        </div>
        {letter ? (
          <Letter key={letter.id} letter={letter} path={path} s={s} />
        ) : (
          <p className="pub-note">{tr('暂无来信')}</p>
        )}
      </section>
    );
  if (section === 'reports')
    return (
      <section className="pub-section">
        <h2>
          {publishingVenue(s.venue)?.kind === 'conference'
            ? tr('匿名评审与评分变化')
            : tr('匿名评审报告')}
        </h2>
        {!s.reviews.length && <p className="pub-note">{tr('尚无评审报告。')}</p>}
        {s.reviews.length > 1 && (
          <div className="au-review-index" aria-label={tr('评审席位')}>
            {s.reviews.map((r, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={i === selectedReview}
                onClick={() => setReviewIndex(i)}
              >
                {reviewerNames[r.seat] ?? r.seat} · v{r.version}
              </button>
            ))}
          </div>
        )}
        {s.reviews.map((r, i) => {
          if (i !== selectedReview) return null;
          const previous = s.reviews
            .slice(0, i)
            .reverse()
            .find((v) => v.seat === r.seat);
          return (
            <article className="au-review" key={i}>
              <h3>
                {reviewerNames[r.seat] ?? r.seat} · v{r.version} ·{' '}
                {recommendation(r.recommendation)}
              </h3>
              {publishingVenue(s.venue)?.kind === 'conference' && (
                <p>
                  {tr('评分')}{' '}
                  {previous && previous.score !== r.score ? <>{previous.score} → </> : null}
                  {r.score}/5 · {tr('置信度')} {r.confidence}/5
                </p>
              )}
              <p>{r.claim}</p>
              <p>{r.reason}</p>
              {r.citations?.map((c, n) => (
                <div className="pub-group pub-divider" key={n}>
                  <h4>
                    {tr('关键引文核验')} · [{c.index + 1}] ·{' '}
                    {
                      {
                        supports: tr('支持论文主张'),
                        contradicts: tr('与论文主张矛盾'),
                        uncertain: tr('支持程度不确定'),
                      }[c.verdict]
                    }
                  </h4>
                  <dl>
                    <dt>{tr('稿件中的主张')}</dt>
                    <dd>
                      <blockquote>{c.claimQuote}</blockquote>
                    </dd>
                    <dt>{tr('来源原文摘录')}</dt>
                    <dd>
                      <blockquote>{c.sourceQuote}</blockquote>
                    </dd>
                  </dl>
                  <p>{c.reason}</p>
                </div>
              ))}

              {r.findings.map((f, n) => (
                <div className="pub-group pub-divider" key={n}>
                  <h4>
                    {
                      { major: tr('主要问题'), minor: tr('次要问题'), question: tr('问题') }[
                        f.severity
                      ]
                    }{' '}
                    · {manuscriptFieldName(f.field)}
                  </h4>
                  <blockquote>{f.quote}</blockquote>
                  <p>{f.effect}</p>
                  <p>{f.request}</p>
                  <div>
                    <Button onClick={() => locate(f, r.version)}>{tr('定位送审原文')}</Button>
                  </div>
                </div>
              ))}
              <Translation path={path + '/reviews/' + i + '/translate'} />
            </article>
          );
        })}
      </section>
    );
  return (
    <section className="pub-section">
      <h2>{tr('作者回信与稿件版本')}</h2>
      {s.registeredAbstract && (
        <details className="pub-divider">
          <summary>
            {tr('摘要登记回执')} · {s.registeredAbstract.registeredAt.slice(0, 10)}
          </summary>
          <h3>{s.registeredAbstract.title}</h3>
          <p>{s.registeredAbstract.text}</p>
        </details>
      )}

      {s.responses.map((r, i) => (
        <details className="pub-divider" key={i}>
          <summary>
            {tr('逐点答复')} · v{r.version} · {r.at.slice(0, 10)}
          </summary>
          <Markdown>{r.text}</Markdown>
          {r.newEvidence && (
            <section>
              <h3>{tr('答辩期新材料')}</h3>
              <Markdown>{r.newEvidence}</Markdown>
            </section>
          )}
        </details>
      ))}
      {s.versions
        .slice()
        .reverse()
        .map((v) => (
          <Snapshot key={v.number} version={v} path={path} />
        ))}
      {!s.versions.length && <p className="pub-note">{tr('首次正式提交后生成送审版本。')}</p>}
    </section>
  );
}
export function AuthorAssistant({ path }: { path: string }) {
  const [question, setQuestion] = useState('');
  const assist = useMutation({
    mutationFn: () => api.post<{ text: string }>(path + '/assist', { question }),
  });
  return (
    <section className="pub-section">
      <details>
        <summary>{tr('写作建议')}</summary>
        <form
          className="pub-form pub-divider"
          onSubmit={(e) => {
            e.preventDefault();
            assist.mutate();
          }}
        >
          <label>
            {tr('问题')}
            <Textarea
              required
              maxLength={1800}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <div>
            <Button type="submit" loading={assist.isPending}>
              {tr('获得写作建议')}
            </Button>
          </div>
        </form>
        {assist.error && <p role="alert">{assist.error.message}</p>}
        {assist.data && <Markdown>{assist.data.text}</Markdown>}
      </details>
    </section>
  );
}
