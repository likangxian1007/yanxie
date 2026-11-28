import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Link, Navigate } from './embed';
import { useQuery } from '@tanstack/react-query';
import type { SubmissionSummary } from '@srh/shared';
import { Button, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';
import { useMe } from '@/lib/session';
import { displayManuscriptNumber, stageName } from './labels';
import {
  authorManuscriptHref,
  authorVenue,
  authorVenueHref,
  legacyAuthorVenue,
  publishingVenueName,
} from './author-venues';
import './private.css';
import { ChevronRight, Search } from 'lucide-react';

const queues = [
  { id: 'all', title: tr('全部稿件') },
  { id: 'draft', title: tr('未提交的稿件') },
  { id: 'author', title: tr('等待作者操作') },
  { id: 'review', title: tr('编辑处理中') },
  { id: 'closed', title: tr('已归档') },
] as const;
type Queue = (typeof queues)[number]['id'];
const rowAction: Partial<Record<SubmissionSummary['stage'], string>> = {
  draft: tr('继续编辑'),
  revision: tr('提交修订稿'),
  transfer_offered: tr('查看转刊建议'),
  response: tr('回复评审'),
  accepted: tr('生成最终校样'),
  in_principle: tr('提交第二阶段报告'),
  proof: tr('核对校样'),
};
function queueFor(stage: SubmissionSummary['stage']): Queue {
  if (stage === 'draft') return 'draft';
  if (
    [
      'revision',
      'response',
      'proof',
      'accepted',
      'rolling_ready',
      'transfer_offered',
      'in_principle',
    ].includes(stage)
  )
    return 'author';
  if (['published', 'rejected', 'withdrawn'].includes(stage)) return 'closed';
  return 'review';
}
/** `all`：课题外壳里打开账号下的全部稿件（顶层 /publishing 的课题内版本），不按课题过滤。 */
export function ManuscriptsPage({ scope = 'project' }: { scope?: 'project' | 'all' }) {
  const routeParams = useParams();
  const projectId = scope === 'all' ? undefined : routeParams.projectId;
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const requested = params.get('venue');
  const venue = requested ? (authorVenue(requested) ?? legacyAuthorVenue(requested)) : undefined;
  const q = useQuery({
    queryKey: ['publishing', 'list', me.data?.user.id, projectId ?? null],
    queryFn: ({ signal }) =>
      api.get<SubmissionSummary[]>('/publishing/submissions', { signal, query: { projectId } }),
    enabled: Boolean(me.data && !venue),
  });
  const stageParam = params.get('stage');
  const stage =
    stageParam && Object.hasOwn(stageName, stageParam)
      ? (stageParam as SubmissionSummary['stage'])
      : null;
  const queue =
    queues.find((v) => v.id === params.get('queue'))?.id ?? (stage ? queueFor(stage) : 'all');
  const setQueue = (next: Queue) =>
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.delete('stage');
      if (next === 'all') updated.delete('queue');
      else updated.set('queue', next);
      return updated;
    });

  const [searchText, setSearchText] = useState('');
  const submissions = (q.data ?? []).filter(
    (item) => !authorVenue(item.venue) || item.stage !== 'draft' || item.manuscriptNumber,
  );
  const query = searchText.trim().toLocaleLowerCase();
  const rows = submissions.filter(
    (s) =>
      (!stage || stage === s.stage) &&
      (queue === 'all' || queueFor(s.stage) === queue) &&
      [displayManuscriptNumber(s), s.title, publishingVenueName(s.venue)]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query),
  );
  const handoff = new URLSearchParams();
  const sourceProject = projectId ?? params.get('projectId');
  const sourceDocument = params.get('docId');
  if (sourceProject) {
    handoff.set('projectId', sourceProject);
    if (sourceDocument) handoff.set('docId', sourceDocument);
  }
  const directory = '/press' + (handoff.size ? '?' + handoff : '');
  if (venue) return <Navigate replace to={authorVenueHref(venue, '', handoff)} />;
  return (
    <main className="au-page au-index">
      <div className="au-mast">
        <h1>{projectId ? tr('课题稿件') : tr('我的稿件')}</h1>
        <div className="pub-actions">
          {projectId && (
            <Link className="pub-link" to="/publishing">
              {tr('我的全部稿件')}
            </Link>
          )}
          <Link className="pub-link" to={directory}>
            {tr('浏览刊会')}
          </Link>
        </div>
      </div>
      <div className="au-layout">
        <aside className="au-rail">
          <h2>{tr('稿件队列')}</h2>
          <nav aria-label={tr('稿件队列')}>
            {queues.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-current={item.id === queue ? 'page' : undefined}
                onClick={() => setQueue(item.id)}
              >
                <span>{item.title}</span>
                <span className="au-count">
                  {item.id === 'all'
                    ? submissions.length
                    : submissions.filter((s) => queueFor(s.stage) === item.id).length}
                </span>
              </button>
            ))}
          </nav>
          <Link className="au-rail-link" to={directory}>
            {tr('期刊与会议')} <ChevronRight size={15} />
          </Link>
        </aside>
        <section className="au-content au-register">
          <div className="au-section-head">
            <h2>{stage ? stageName[stage] : queues.find((v) => v.id === queue)?.title}</h2>
            <Input
              type="search"
              aria-label={tr('查找稿件')}
              placeholder={tr('查找稿件')}
              leading={<Search size={15} />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          {q.isPending ? (
            <p role="status">{tr('加载中')}</p>
          ) : q.error ? (
            <p role="alert">
              {q.error.message} <Button onClick={() => void q.refetch()}>{tr('重试')}</Button>
            </p>
          ) : (
            <>
              <div className="au-columns" aria-hidden>
                <span>{tr('题名与刊会')}</span>
                <span>{tr('稿件状态')}</span>
                <span>{tr('操作')}</span>
              </div>
              {rows.length === 0 ? (
                <div className="au-empty">
                  <p>{query ? tr('没有匹配的稿件') : tr('此队列暂无稿件')}</p>
                </div>
              ) : (
                rows.map((s) => (
                  <Link className="au-entry" key={s.id} to={authorManuscriptHref(s)}>
                    <span>
                      <small>{displayManuscriptNumber(s)}</small>
                      <strong>{s.title || tr('未命名')}</strong>
                      <small>{publishingVenueName(s.venue)}</small>
                    </span>
                    <span>
                      {stageName[s.stage]}
                      {s.dueAt && <small>{s.dueAt.slice(0, 10)}</small>}
                    </span>
                    <span className="au-entry-action">{rowAction[s.stage] ?? tr('查看稿件')}</span>
                  </Link>
                ))
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

export function AllManuscriptsPage() {
  return <ManuscriptsPage scope="all" />;
}
