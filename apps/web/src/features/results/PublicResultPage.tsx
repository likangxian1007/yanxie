import { Link, useParams } from 'react-router';
import { BadgeCheck, LinkIcon } from 'lucide-react';
import { BrandMark } from '@/components/layout/BrandMark';
import { Badge, Button, EmptyState, Skeleton } from '@/components/ui';
import { ApiRequestError } from '@/lib/api';
import { tr } from '@/lib/i18n';
import { publicFileUrl, usePublicResult } from './api';
import { ResultBody } from './components/ResultBody';

/**
 * /r/:slug：免登录只读的成果页。只显示成果本身和所在课题名；
 * 课题成员点「在研协中打开」进课题（未登录先去登录）。
 */
export function PublicResultPage() {
  const { slug = '' } = useParams();
  const query = usePublicResult(slug);

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-10 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-(--doc-max) items-center justify-between gap-3 px-4 md:px-6">
          <Link to="/" aria-label={tr('研协')} className="shrink-0">
            <BrandMark />
          </Link>
          <Link to="/">
            <Button size="sm" variant="secondary">
              {tr('在研协中打开')}
            </Button>
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-(--doc-max) px-4 pt-6 pb-16 md:px-6">
        {query.isPending ? (
          <div aria-busy="true" aria-label={tr('正在加载成果')}>
            <Skeleton className="mb-3 h-6 w-1/2" />
            <Skeleton className="mb-4 h-4 w-3/4" />
            <Skeleton className="h-72 w-full" />
          </div>
        ) : query.isError ? (
          query.error instanceof ApiRequestError && query.error.status === 404 ? (
            <EmptyState
              framed
              icon={LinkIcon}
              title={tr('链接已失效')}
              description={tr('这张成果不存在，或者课题已经取消公开。')}
            />
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-line bg-danger-soft p-4 text-small text-danger">
              <p>{tr('成果没能加载出来：{message}', { message: query.error.message })}</p>
              <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
                {tr('重试')}
              </Button>
            </div>
          )
        ) : (
          <>
            <p className="text-small text-fg-muted">
              {tr('课题「{name}」的成果', { name: query.data.projectName })}
            </p>
            <h1 className="mt-1 text-h1 break-words text-fg">{query.data.title}</h1>
            {query.data.checked && (
              <Badge tone="success" className="mt-2">
                <BadgeCheck size={12} strokeWidth={1.75} aria-hidden />
                {tr('课题成员已核对')}
              </Badge>
            )}
            <div className="mt-6">
              <ResultBody
                result={query.data}
                fileUrl={(index, download) => publicFileUrl(slug, index, download)}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
