import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { motion } from 'motion/react';
import { Award, Plus } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import { Page, PageActions, PageTitle } from '@/components/layout/Page';
import { useMotionPreset } from '@/lib/motion';
import { canWrite, useMyRole, useProjectId } from '@/lib/project';
import { tr } from '@/lib/i18n';
import { useResults, useResultsRealtime } from '../api';
import { ResultCard } from '../components/ResultCard';
import { PublishResultDialog, type PublishPreset } from '../components/PublishResultDialog';

/** 课题的「成果」页：本课题真实跑出来、由成员发布的成果卡 */
export function ResultsPage() {
  const pid = useProjectId();
  const writable = canWrite(useMyRole(pid));
  const { variants, stagger } = useMotionPreset();
  const query = useResults(pid);
  useResultsRealtime(pid);
  // 从文件菜单或研究空间的「发布为成果」进来：带着那份文件打开发布对话框
  const [params, setParams] = useSearchParams();
  // 角色可能晚一步加载：预设照常解析，对话框本身只对有写权限的人渲染
  const [preset, setPreset] = useState<PublishPreset | undefined>(() => presetFrom(params));
  const [dialog, setDialog] = useState({ open: Boolean(preset), key: 0 });
  const openDialog = () => {
    setPreset(undefined);
    setDialog((d) => ({ open: true, key: d.key + 1 }));
  };
  const onOpenChange = (open: boolean) => {
    setDialog((d) => ({ ...d, open }));
    if (!open && (params.has('publishFile') || params.has('publishArtifact')))
      setParams({}, { replace: true });
  };

  const publishButton = writable ? (
    <Button
      variant="primary"
      leftIcon={<Plus size={16} strokeWidth={1.75} aria-hidden />}
      onClick={openDialog}
    >
      {tr('发布成果')}
    </Button>
  ) : undefined;
  const results = query.data ?? [];

  return (
    <Page width="full" className="max-w-6xl">
      <PageTitle>{tr('成果')}</PageTitle>
      <PageActions>{results.length > 0 ? publishButton : undefined}</PageActions>

      {query.isPending ? (
        <div
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
          aria-busy="true"
          aria-label={tr('正在加载成果')}
        >
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-line bg-surface p-4">
              <Skeleton className="mb-3 h-4 w-1/2" />
              <Skeleton className="mb-3 h-3 w-3/4" />
              <Skeleton className="aspect-16/10 w-full" />
            </div>
          ))}
        </div>
      ) : query.isError ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-line bg-danger-soft p-4 text-small text-danger">
          <p>{tr('成果没能加载出来：{message}', { message: query.error.message })}</p>
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            {tr('重试')}
          </Button>
        </div>
      ) : results.length === 0 ? (
        <EmptyState
          framed
          icon={Award}
          tone="agent"
          title={tr('还没有成果')}
          description={tr(
            '把课题里真实跑出来的结果发布成成果卡：原始指令、主图、图注和运行信息放在一起，文件按发布时的内容固定。也可以在线程里让 AI 发布。',
          )}
          action={publishButton}
        />
      ) : (
        <motion.ul
          variants={stagger()}
          initial="hidden"
          animate="visible"
          aria-label={tr('成果列表')}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {results.map((r) => (
            <motion.li key={r.id} variants={variants.fadeUp} className="min-w-0">
              <ResultCard pid={pid} result={r} />
            </motion.li>
          ))}
        </motion.ul>
      )}

      {writable && (
        <PublishResultDialog
          key={dialog.key}
          pid={pid}
          open={dialog.open}
          onOpenChange={onOpenChange}
          preset={preset}
        />
      )}
    </Page>
  );
}

function presetFrom(params: URLSearchParams): PublishPreset | undefined {
  const artifact = params.get('publishArtifact');
  if (artifact && /^rart_[A-Za-z0-9]+$/u.test(artifact)) {
    const name = params.get('name') || artifact;
    const record = params.get('record');
    return {
      title: name.slice(0, 80),
      figure: {
        key: `a:${artifact}`,
        name: tr('研究空间产物：{name}', { name }),
        mime: params.get('mime') ?? '',
        ref: { artifactId: artifact },
      },
      source: {
        kind: 'research',
        id: record && /^rrc_[A-Za-z0-9]+$/u.test(record) ? record : null,
      },
    };
  }
  const file = params.get('publishFile');
  if (file && /^fil_[A-Za-z0-9]+$/u.test(file)) {
    const from = params.get('from');
    return {
      fileId: file,
      source:
        from && /^thr_[A-Za-z0-9]+$/u.test(from)
          ? { kind: 'thread', id: from }
          : { kind: 'manual', id: null },
    };
  }
  return undefined;
}
