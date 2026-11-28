import { useMemo } from 'react';
import { Link } from 'react-router';
import { Shapes } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { usePagePanel, useProjectOutputs } from '@/features/pages/api';
import { dedupe, OutputTile } from '@/features/pages/pages/OutputsPage';
import { projectPath } from './nav-items';

/**
 * 辅助面板里的「产出」标签：课题产出库的紧凑列表（最新的在上），点页面在旁边打开，
 * 其余产出跳到原处；要按线程分组、筛类型就去完整的产出页。
 */
export function RightPanelOutputs({ projectId }: { projectId: string }) {
  const query = useProjectOutputs(projectId);
  const { pageId, open } = usePagePanel();
  const items = useMemo(
    () =>
      dedupe(query.data ?? []).sort((a, b) =>
        (a.updatedAt ?? a.createdAt) < (b.updatedAt ?? b.createdAt) ? 1 : -1,
      ),
    [query.data],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <p className="text-small text-fg-muted">
          {query.data ? tr('共 {n} 个产出', { n: items.length }) : tr('产出')}
        </p>
        <Link
          to={projectPath(projectId, 'outputs')}
          className="text-small text-accent-text hover:underline"
        >
          {tr('打开产出页')}
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {query.isPending ? (
          <div
            className="flex flex-col gap-2 px-2 pt-1"
            role="status"
            aria-label={tr('正在加载产出')}
          >
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : query.isError ? (
          <div role="alert" className="px-2 py-4 text-small text-fg-muted">
            <p className="mb-3">{tr('产出没加载出来，可能是网络断了。')}</p>
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              {tr('重新加载')}
            </Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Shapes}
            title={tr('还没有产出')}
            description={tr('agent 在线程里交付的页面、图片和文件会出现在这里。')}
          />
        ) : (
          <ul className="flex flex-col">
            {items.map((o) => (
              <li key={`${o.kind}:${o.ref}:${o.messageId ?? ''}`}>
                <OutputTile
                  pid={projectId}
                  o={o}
                  view="list"
                  activePage={pageId}
                  onOpenPage={(id) => open(id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
