import { useParams } from 'react-router';
import { AlertTriangle } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import { BackLink } from '@/components/layout/BackLink';
import { Page, PageTitle } from '@/components/layout/Page';
import { projectPath } from '@/components/layout/nav-items';
import { ApiRequestError } from '@/lib/api';
import { canWrite, useMyRole, useProjectId } from '@/lib/project';
import { useProposal, useVersioningEvents } from '../api';
import { ProposalPanel } from '../components/ProposalPanel';
import { tr } from '@/lib/i18n';

export function ProposalPage() {
  const pid = useProjectId();
  const { proposalId = '' } = useParams();
  const role = useMyRole(pid);
  useVersioningEvents(pid);
  const q = useProposal(pid, proposalId);
  const source = q.data;
  const back = source
    ? projectPath(
        pid,
        `${source.targetKind === 'notebook' ? 'notebooks' : 'docs'}/${source.targetId}`,
      )
    : projectPath(pid, 'docs');
  return (
    <Page width="full" className="max-w-4xl">
      <div className="mb-4">
        <BackLink to={back}>{tr('返回')}</BackLink>
      </div>
      {q.isPending ? (
        <div role="status" aria-label={tr('正在加载改动提案')} className="flex flex-col gap-3">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-28" />
        </div>
      ) : q.isError ? (
        <EmptyState
          framed
          icon={AlertTriangle}
          title={tr('改动提案没有加载出来')}
          description={q.error instanceof ApiRequestError ? q.error.message : tr('可以稍后重试。')}
          action={
            <Button variant="primary" onClick={() => void q.refetch()}>
              {tr('重试')}
            </Button>
          }
        />
      ) : (
        <>
          <PageTitle>{q.data.title}</PageTitle>
          <ProposalPanel pid={pid} p={q.data} writable={canWrite(role)} />
        </>
      )}
    </Page>
  );
}
