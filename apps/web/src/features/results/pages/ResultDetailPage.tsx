import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  BadgeCheck,
  Globe,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ResearchResult } from '@srh/shared';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  Menu,
  MenuItem,
  RelativeTime,
  Skeleton,
  Textarea,
  toast,
} from '@/components/ui';
import { Page, PageTitle } from '@/components/layout/Page';
import { ApiRequestError } from '@/lib/api';
import { absoluteUrl } from '@/lib/base-path';
import { copyText } from '@/lib/clipboard';
import { canManage, canWrite, useMyRole, useProjectId } from '@/lib/project';
import { useMeUser } from '@/lib/session';
import { tr } from '@/lib/i18n';
import {
  resultFileUrl,
  useCheckResult,
  useDeleteResult,
  useFeatureResult,
  useResult,
  useResultsRealtime,
  useResultVisibility,
  useUpdateResult,
} from '../api';
import { ResultBody } from '../components/ResultBody';

/** 一张成果的详情：主图、图注、运行信息、方法依据、带校验值的文件；核对、公开、精选 */
export function ResultDetailPage() {
  const pid = useProjectId();
  const { resultId = '' } = useParams();
  const query = useResult(pid, resultId);
  useResultsRealtime(pid);

  return (
    <Page width="doc">
      <Link
        to={`/p/${pid}/results`}
        className="mb-4 inline-flex items-center gap-1 text-small text-fg-muted hover:text-fg"
      >
        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
        {tr('全部成果')}
      </Link>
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
            icon={Lock}
            title={tr('成果不存在')}
            description={tr('可能已被删除。')}
            action={
              <Link to={`/p/${pid}/results`}>
                <Button variant="secondary">{tr('看全部成果')}</Button>
              </Link>
            }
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
        <Detail pid={pid} result={query.data} />
      )}
    </Page>
  );
}

function Detail({ pid, result }: { pid: string; result: ResearchResult }) {
  const navigate = useNavigate();
  const role = useMyRole(pid);
  const me = useMeUser();
  const writable = canWrite(role);
  const manager = canManage(role);
  const check = useCheckResult(pid, result.id);
  const visibility = useResultVisibility(pid, result.id);
  const feature = useFeatureResult();
  const del = useDeleteResult(pid);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isPublic = result.visibility === 'public';
  const shareUrl = result.publicSlug ? absoluteUrl(`/r/${result.publicSlug}`) : null;
  const canDelete = manager || (me !== null && result.ownerUserId === me.id);

  const fail = (e: Error) => toast.error(tr('操作没有成功'), e.message);
  const copyLink = () => {
    if (!shareUrl) return;
    void copyText(shareUrl).then((ok) =>
      ok ? toast.success(tr('链接已复制')) : toast.error(tr('复制失败'), shareUrl),
    );
  };

  return (
    <>
      <PageTitle>{result.title}</PageTitle>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-h1 break-words text-fg">{result.title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-fg-muted">
            <span>
              {tr('{name} 发布', { name: result.createdBy.name })} ·{' '}
              <RelativeTime iso={result.createdAt} />
            </span>
            {result.source.kind === 'thread' && result.source.id && (
              <Link
                to={`/p/${pid}/threads/${result.source.id}`}
                className="text-accent-text hover:underline"
              >
                {tr('来自线程「{title}」', { title: result.source.title ?? result.source.id })}
              </Link>
            )}
            {result.source.kind === 'research' && result.source.id && (
              <Link
                to={`/p/${pid}/research/${result.source.id}`}
                className="text-accent-text hover:underline"
              >
                {tr('来自研究空间')}
              </Link>
            )}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {result.checked ? (
              <Badge tone="success">
                <BadgeCheck size={12} strokeWidth={1.75} aria-hidden />
                {tr('{name} 已核对', { name: result.checked.by.name })}
              </Badge>
            ) : (
              <Badge>{tr('未核对')}</Badge>
            )}
            {isPublic ? (
              <Badge tone="accent">
                <Globe size={12} strokeWidth={1.75} aria-hidden />
                {tr('公开')}
              </Badge>
            ) : (
              <Badge>
                <Lock size={12} strokeWidth={1.75} aria-hidden />
                {tr('课题内可见')}
              </Badge>
            )}
            {isPublic && result.featured && <Badge tone="agent">{tr('官网精选')}</Badge>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {writable && (
            <Button
              variant={result.checked ? 'secondary' : 'primary'}
              loading={check.isPending}
              leftIcon={<BadgeCheck size={16} strokeWidth={1.75} aria-hidden />}
              onClick={() => check.mutate(!result.checked, { onError: fail })}
            >
              {result.checked ? tr('撤销核对') : tr('标记核对')}
            </Button>
          )}
          {(writable || manager || isPublic || me?.isAdmin) && (
            <Menu
              trigger={
                <IconButton label={tr('更多操作')}>
                  <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden />
                </IconButton>
              }
            >
              {writable && (
                <MenuItem
                  icon={<Pencil size={16} strokeWidth={1.75} aria-hidden />}
                  onSelect={() => setEditing(true)}
                >
                  {tr('编辑文字')}
                </MenuItem>
              )}
              {isPublic && shareUrl && (
                <MenuItem
                  icon={<Link2 size={16} strokeWidth={1.75} aria-hidden />}
                  onSelect={copyLink}
                >
                  {tr('复制公开链接')}
                </MenuItem>
              )}
              {manager && (
                <MenuItem
                  icon={
                    isPublic ? (
                      <Lock size={16} strokeWidth={1.75} aria-hidden />
                    ) : (
                      <Globe size={16} strokeWidth={1.75} aria-hidden />
                    )
                  }
                  onSelect={() =>
                    visibility.mutate(isPublic ? 'project' : 'public', {
                      onSuccess: (r) => {
                        if (r.visibility === 'public' && r.publicSlug) {
                          const url = absoluteUrl(`/r/${r.publicSlug}`);
                          void copyText(url);
                          toast.success(
                            tr('已公开，链接已复制'),
                            tr('知道链接的人不用登录就能看。'),
                          );
                        } else toast.success(tr('已改回课题内可见'), tr('公开链接已失效。'));
                      },
                      onError: fail,
                    })
                  }
                >
                  {isPublic ? tr('取消公开') : tr('公开链接')}
                </MenuItem>
              )}
              {me?.isAdmin && isPublic && result.publicSlug && (
                <MenuItem
                  icon={<Sparkles size={16} strokeWidth={1.75} aria-hidden />}
                  onSelect={() =>
                    feature.mutate(
                      { slug: result.publicSlug!, featured: !result.featured },
                      {
                        onSuccess: (r) =>
                          toast.success(r.featured ? tr('已上官网精选') : tr('已从官网精选撤下')),
                        onError: fail,
                      },
                    )
                  }
                >
                  {result.featured ? tr('撤下精选') : tr('上官网精选')}
                </MenuItem>
              )}
              {canDelete && (
                <MenuItem
                  danger
                  icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden />}
                  onSelect={() => setConfirmDelete(true)}
                >
                  {tr('删除')}
                </MenuItem>
              )}
            </Menu>
          )}
        </div>
      </header>

      <div className="mt-6">
        <ResultBody
          result={result}
          fileUrl={(index, download) => resultFileUrl(pid, result.id, index, download)}
        />
      </div>

      {editing && <EditDialog pid={pid} result={result} onClose={() => setEditing(false)} />}
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={tr('删除这张成果？')}
        description={tr('卡片和固定的文件快照都会删除，公开链接随之失效。课题里的原文件不受影响。')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {tr('取消')}
            </Button>
            <Button
              variant="danger"
              loading={del.isPending}
              onClick={() =>
                del.mutate(result.id, {
                  onSuccess: () => {
                    toast.success(tr('成果已删除'));
                    void navigate(`/p/${pid}/results`);
                  },
                  onError: fail,
                })
              }
            >
              {tr('删除')}
            </Button>
          </>
        }
      />
    </>
  );
}

function EditDialog({
  pid,
  result,
  onClose,
}: {
  pid: string;
  result: ResearchResult;
  onClose: () => void;
}) {
  const update = useUpdateResult(pid, result.id);
  const [title, setTitle] = useState(result.title);
  const [prompt, setPrompt] = useState(result.prompt);
  const [caption, setCaption] = useState(result.caption);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="md"
      title={tr('编辑文字')}
      description={tr('只能改文字；文件快照发布后不能换。改动后「已核对」会清掉，需要重新核对。')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr('取消')}
          </Button>
          <Button
            variant="primary"
            loading={update.isPending}
            onClick={() =>
              update.mutate(
                { baseVersion: result.version, title, prompt, caption },
                { onSuccess: onClose, onError: (e) => setError(e.message) },
              )
            }
          >
            {tr('保存')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input aria-label={tr('任务名')} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Textarea
          aria-label={tr('原始指令')}
          autoGrow
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <Textarea
          aria-label={tr('图注')}
          autoGrow
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
