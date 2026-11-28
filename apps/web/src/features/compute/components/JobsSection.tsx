import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ListChecks, Play, Square } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Input,
  RelativeTime,
  Select,
  type BadgeTone,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { fmtDuration } from '../format';
import { useCancelJob, useComputeJob, useCreateJob } from '../queries';
import type { ComputeJob, ComputeJobStatus, ComputeNode } from '../types';

function statusLabel(s: ComputeJobStatus): string {
  switch (s) {
    case 'queued':
      return tr('排队中');
    case 'running':
      return tr('运行中');
    case 'succeeded':
      return tr('已完成');
    case 'failed':
      return tr('失败');
    case 'cancelled':
      return tr('已取消');
  }
}

const STATUS_TONE: Record<ComputeJobStatus, BadgeTone> = {
  queued: 'neutral',
  running: 'accent',
  succeeded: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

const active = (s: ComputeJobStatus) => s === 'queued' || s === 'running';

function duration(j: ComputeJob): string {
  if (!j.startedAt) return '—';
  const end = j.finishedAt ? new Date(j.finishedAt).getTime() : Date.now();
  return fmtDuration(end - new Date(j.startedAt).getTime());
}

function LogViewer({ jobId }: { jobId: string }) {
  const q = useComputeJob(jobId);
  const cancel = useCancelJob();
  const ref = useRef<HTMLPreElement>(null);
  const log = q.data?.log ?? '';
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log]);
  const job = q.data?.job;
  return (
    <div className="flex min-w-0 flex-col rounded-lg border border-line bg-surface">
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="min-w-0 truncate font-mono text-small text-fg">
          {job?.template ?? '…'}
        </span>
        {job && <Badge tone={STATUS_TONE[job.status]}>{statusLabel(job.status)}</Badge>}
        {job && <span className="truncate text-caption text-fg-subtle">{job.nodeName}</span>}
        {job && active(job.status) && (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => cancel.mutate(job.id)}
            disabled={cancel.isPending}
            leftIcon={<Square strokeWidth={1.75} aria-hidden />}
          >
            {tr('取消任务')}
          </Button>
        )}
      </div>
      {job?.error && (
        <p className="border-b border-line bg-danger-soft px-3 py-2 text-small text-danger">
          {trServer(job.error)}
        </p>
      )}
      <pre
        ref={ref}
        aria-label={tr('任务日志')}
        className="h-64 overflow-auto bg-subtle px-3 py-2 font-mono text-caption leading-5 whitespace-pre-wrap break-all text-fg-muted"
      >
        {q.isLoading ? tr('加载日志…') : log || tr('还没有输出。')}
      </pre>
    </div>
  );
}

function NewJobDialog({
  open,
  onOpenChange,
  nodes,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  nodes: ComputeNode[];
  onCreated: (job: ComputeJob) => void;
}) {
  const [nodeId, setNodeId] = useState(nodes[0]?.id ?? '');
  const node = nodes.find((n) => n.id === nodeId) ?? nodes[0];
  const [template, setTemplate] = useState('');
  const tpl = node?.templates.find((t) => t.name === template) ?? node?.templates[0];
  const [params, setParams] = useState<Record<string, string>>({});
  const m = useCreateJob();
  const missing = (tpl?.params ?? []).some((p) => p.required && !params[p.name]?.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!node || !tpl || missing) return;
    const clean = Object.fromEntries(
      (tpl.params ?? []).map((p) => [p.name, params[p.name]?.trim() ?? '']).filter(([, v]) => v),
    );
    m.mutate(
      { nodeId: node.id, template: tpl.name, params: clean },
      {
        onSuccess: (job) => {
          onCreated(job);
          onOpenChange(false);
          setParams({});
        },
      },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={tr('新建任务')}
      description={tr('只能运行节点在本地配置里声明的任务模板，不接受任意命令。')}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {tr('取消')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="compute-new-job"
            disabled={!tpl || missing || m.isPending}
            leftIcon={<Play strokeWidth={1.75} aria-hidden />}
          >
            {m.isPending ? tr('提交中…') : tr('运行')}
          </Button>
        </>
      }
    >
      <form id="compute-new-job" onSubmit={submit} className="space-y-3">
        <label className="block space-y-1.5">
          <span className="text-small font-medium text-fg">{tr('节点')}</span>
          <Select
            value={node?.id ?? ''}
            onChange={(e) => {
              setNodeId(e.target.value);
              setTemplate('');
              setParams({});
            }}
            options={nodes.map((n) => ({ value: n.id, label: n.name }))}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-small font-medium text-fg">{tr('任务模板')}</span>
          <Select
            value={tpl?.name ?? ''}
            onChange={(e) => {
              setTemplate(e.target.value);
              setParams({});
            }}
            options={(node?.templates ?? []).map((t) => ({ value: t.name, label: t.name }))}
          />
        </label>
        {tpl?.description && <p className="text-caption text-fg-muted">{tpl.description}</p>}
        {(tpl?.params ?? []).map((p) => (
          <label key={p.name} className="block space-y-1.5">
            <span className="text-small font-medium text-fg">
              {p.label || p.name}
              {p.required && <span className="text-danger"> *</span>}
            </span>
            <Input
              value={params[p.name] ?? ''}
              onChange={(e) => setParams((s) => ({ ...s, [p.name]: e.target.value }))}
            />
          </label>
        ))}
        {m.error && <p className="text-small text-danger">{(m.error as Error).message}</p>}
      </form>
    </Dialog>
  );
}

export function JobsSection({ jobs, nodes }: { jobs: ComputeJob[]; nodes: ComputeNode[] }) {
  const runnable = useMemo(
    () => nodes.filter((n) => n.status === 'online' && n.templates.length > 0),
    [nodes],
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const current = selected ?? jobs[0]?.id ?? null;
  return (
    <section aria-labelledby="compute-jobs" className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id="compute-jobs" className="text-h3 text-fg">
          {tr('计算任务')}
        </h2>
        <span className="text-caption text-fg-subtle tabular-nums">{jobs.length}</span>
        {runnable.length > 0 ? (
          <Button
            size="sm"
            className="ml-auto"
            onClick={() => setCreating(true)}
            leftIcon={<Play strokeWidth={1.75} aria-hidden />}
          >
            {tr('新建任务')}
          </Button>
        ) : (
          <span className="ml-auto text-caption text-fg-subtle">
            {tr('在线节点都没有声明任务模板，任务只读')}
          </span>
        )}
      </div>
      {jobs.length === 0 ? (
        <EmptyState
          framed
          icon={ListChecks}
          className="py-10"
          title={tr('还没有计算任务')}
          description={tr(
            '节点声明任务模板后，可以把训练、评测、批量推理派给它，日志会实时显示在这里。',
          )}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <ul className="divide-y divide-line self-start overflow-hidden rounded-lg border border-line bg-surface">
            {jobs.map((j) => (
              <li key={j.id}>
                <button
                  type="button"
                  aria-pressed={current === j.id}
                  onClick={() => setSelected(j.id)}
                  className={cn(
                    'flex w-full min-w-0 items-center gap-3 px-3 py-2.5 text-left transition-colors max-md:min-h-11',
                    current === j.id
                      ? 'bg-subtle shadow-[inset_2px_0_0_var(--accent)]'
                      : 'hover:bg-subtle',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-small text-fg">{j.template}</div>
                    <div className="truncate text-caption text-fg-subtle">
                      {j.nodeName} · <RelativeTime iso={j.createdAt} />
                    </div>
                  </div>
                  <span className="shrink-0 text-caption text-fg-subtle tabular-nums">
                    {duration(j)}
                  </span>
                  <Badge tone={STATUS_TONE[j.status]}>{statusLabel(j.status)}</Badge>
                </button>
              </li>
            ))}
          </ul>
          {current && <LogViewer jobId={current} />}
        </div>
      )}
      {creating && (
        <NewJobDialog
          open={creating}
          onOpenChange={setCreating}
          nodes={runnable}
          onCreated={(j) => setSelected(j.id)}
        />
      )}
    </section>
  );
}
