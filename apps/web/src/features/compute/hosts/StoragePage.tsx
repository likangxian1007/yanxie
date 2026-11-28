import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  ChevronRight,
  Download,
  File,
  FileCode,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Home,
  Link2,
  Loader2,
  RotateCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import type { ComputeFileEntry, ComputeHost } from '@srh/shared';
import { Button, Dialog, IconButton, Input, Skeleton, toast } from '@/components/ui';
import { resolveApiUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { fmtBytes, hostReachable } from './format';
import { HostScaffold, NotReady } from './HostPicker';
import { useFileOp, useHostFiles, useHostStats, useUpload } from './queries';
import { Meter, Panel, SubHeader } from './ui';

/**
 * 存储（docs/compute.md §8）：磁盘用量 + SFTP 文件浏览（进目录、上传（可拖拽）、下载、
 * 新建文件夹、删除文件 / 空目录）。
 */

const CODE = /\.(py|ipynb|sh|c|cpp|h|f90|jl|r|m|js|ts|json|ya?ml|toml|slurm|sbatch|in|inp)$/iu;
const TEXT = /\.(txt|md|log|csv|tsv|out|err|dat)$/iu;

function iconOf(e: ComputeFileEntry) {
  if (e.type === 'dir') return Folder;
  if (e.type === 'link') return Link2;
  if (CODE.test(e.name)) return FileCode;
  if (TEXT.test(e.name)) return FileText;
  return File;
}

function join(dir: string, name: string) {
  return `${dir.replace(/\/+$/u, '')}/${name}`;
}

function parent(dir: string) {
  const p = dir.replace(/\/+$/u, '').split('/').slice(0, -1).join('/');
  return p || '/';
}

function Crumbs({ path, onGo }: { path: string; onGo: (p: string) => void }) {
  const parts = path.split('/').filter(Boolean);
  return (
    <nav
      aria-label={tr('路径')}
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto text-small [scrollbar-width:none]"
    >
      <button
        type="button"
        onClick={() => onGo('/')}
        className="shrink-0 rounded-sm px-1.5 py-0.5 font-mono text-fg-muted hover:bg-subtle hover:text-fg"
      >
        /
      </button>
      {parts.map((p, i) => (
        <span key={i} className="flex shrink-0 items-center gap-0.5">
          <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden />
          <button
            type="button"
            onClick={() => onGo(`/${parts.slice(0, i + 1).join('/')}`)}
            className={cn(
              'rounded-sm px-1.5 py-0.5 font-mono hover:bg-subtle',
              i === parts.length - 1 ? 'text-fg' : 'text-fg-muted hover:text-fg',
            )}
          >
            {p}
          </button>
        </span>
      ))}
    </nav>
  );
}

function DiskPanel({ h }: { h: ComputeHost }) {
  const s = useHostStats(h.id, true);
  return (
    <Panel title={tr('磁盘')} icon={HardDrive}>
      {s.isLoading ? (
        <Skeleton className="h-20" />
      ) : s.isError ? (
        <p className="text-small text-danger">{trServer((s.error as Error).message)}</p>
      ) : (s.data?.disks.length ?? 0) === 0 ? (
        <p className="text-small text-fg-muted">{tr('没有读到磁盘信息')}</p>
      ) : (
        <ul className="space-y-3">
          {s.data!.disks.map((d) => (
            <li key={d.mount}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-small">
                <span className="truncate font-mono text-fg">{d.mount}</span>
                <span className="shrink-0 text-caption text-fg-subtle">{d.fs}</span>
              </div>
              <Meter value={d.usedKb} max={d.sizeKb} label={d.mount} />
              <div className="mt-1 flex justify-between text-caption text-fg-subtle tabular-nums">
                <span>{tr('已用 {used}', { used: fmtBytes(d.usedKb * 1024) })}</span>
                <span>{tr('共 {size}', { size: fmtBytes(d.sizeKb * 1024) })}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Browser({ h }: { h: ComputeHost }) {
  const [path, setPath] = useState('');
  const files = useHostFiles(h.id, path, true);
  const upload = useUpload(h.id);
  const op = useFileOp(h.id);
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [mkdir, setMkdir] = useState<string | null>(null);
  const [del, setDel] = useState<ComputeFileEntry | null>(null);
  const cwd = files.data?.path ?? path;

  const send = (list: FileList | File[]) => {
    const arr = Array.from(list);
    if (!arr.length) return;
    for (const f of arr)
      upload.mutate(
        { dir: cwd, file: f },
        {
          onSuccess: () => toast.success(tr('已上传 {name}', { name: f.name })),
          onError: (e) => toast.error(tr('上传失败'), trServer(e.message)),
        },
      );
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    send(e.dataTransfer.files);
  };
  const download = (e: ComputeFileEntry) => {
    const a = document.createElement('a');
    a.href = resolveApiUrl(`/compute/hosts/${encodeURIComponent(h.id)}/files/download`, {
      path: join(cwd, e.name),
    });
    a.download = e.name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Panel
      className={cn('transition-shadow', drag && 'ring-2 ring-accent')}
      bodyClassName="p-0"
      title={tr('文件')}
      icon={Folder}
      actions={
        <>
          <IconButton
            label={tr('上一级')}
            size="sm"
            onClick={() => setPath(parent(cwd))}
            disabled={cwd === '/'}
          >
            <ArrowUp />
          </IconButton>
          <IconButton label={tr('家目录')} size="sm" onClick={() => setPath('')}>
            <Home />
          </IconButton>
          <IconButton label={tr('刷新')} size="sm" onClick={() => void files.refetch()}>
            <RotateCw className={cn(files.isFetching && 'animate-spin')} />
          </IconButton>
          <IconButton label={tr('新建文件夹')} size="sm" onClick={() => setMkdir('')}>
            <FolderPlus />
          </IconButton>
          <Button
            size="sm"
            variant="primary"
            loading={upload.isPending}
            onClick={() => input.current?.click()}
            leftIcon={<Upload className="size-3.5" aria-hidden />}
          >
            {tr('上传')}
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) send(e.target.files);
              e.target.value = '';
            }}
          />
        </>
      }
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className="relative"
      >
        <div className="border-b border-line px-3 py-2">
          <Crumbs path={cwd} onGo={setPath} />
        </div>
        <AnimatePresence>
          {drag && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-accent-soft/80 backdrop-blur-[1px]"
            >
              <span className="flex items-center gap-2 text-small text-accent-text">
                <Upload className="size-4" aria-hidden />
                {tr('松开上传到 {dir}', { dir: cwd })}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
        {files.isLoading ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2, 3, 4].map((k) => (
              <Skeleton key={k} className="h-8" />
            ))}
          </div>
        ) : files.isError ? (
          <div className="p-6">
            <p className="text-small text-danger">{trServer((files.error as Error).message)}</p>
          </div>
        ) : files.data!.entries.length === 0 ? (
          <div className="p-10 text-center text-small text-fg-subtle">
            {tr('空文件夹，拖文件到这里上传')}
          </div>
        ) : (
          <ul
            className="max-h-[560px] divide-y divide-line overflow-y-auto"
            aria-label={tr('文件列表')}
          >
            {files.data!.entries.map((e) => {
              const Icon = iconOf(e);
              const dir = e.type === 'dir';
              return (
                <li
                  key={e.name}
                  className="group flex min-w-0 items-center gap-3 px-3 py-1.5 hover:bg-subtle"
                >
                  <Icon
                    className={cn('size-4 shrink-0', dir ? 'text-accent-text' : 'text-fg-subtle')}
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  {dir ? (
                    <button
                      type="button"
                      onClick={() => setPath(join(cwd, e.name))}
                      className="min-w-0 flex-1 truncate text-left text-small text-fg hover:underline"
                    >
                      {e.name}
                    </button>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-small text-fg">{e.name}</span>
                  )}
                  <span className="hidden w-20 shrink-0 text-right text-caption text-fg-subtle tabular-nums sm:block">
                    {dir ? '' : fmtBytes(e.size)}
                  </span>
                  <span className="hidden w-32 shrink-0 text-right text-caption text-fg-subtle tabular-nums md:block">
                    {new Date(e.mtime).toLocaleString(undefined, {
                      year: '2-digit',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <span className="flex shrink-0 gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                    {e.type === 'file' && (
                      <IconButton label={tr('下载')} size="sm" onClick={() => download(e)}>
                        <Download />
                      </IconButton>
                    )}
                    <IconButton label={tr('删除')} size="sm" onClick={() => setDel(e)}>
                      <Trash2 />
                    </IconButton>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {upload.isPending && (
          <div className="flex items-center gap-2 border-t border-line px-3 py-2 text-caption text-fg-muted">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            {tr('上传中…')}
          </div>
        )}
      </div>
      <Dialog
        open={mkdir !== null}
        onOpenChange={(o) => !o && setMkdir(null)}
        title={tr('新建文件夹')}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMkdir(null)}>
              {tr('取消')}
            </Button>
            <Button
              variant="primary"
              disabled={!mkdir?.trim() || /[/\\]/u.test(mkdir ?? '')}
              loading={op.isPending}
              onClick={() =>
                op.mutate(
                  { op: 'mkdir', path: join(cwd, mkdir!.trim()) },
                  {
                    onSuccess: () => setMkdir(null),
                    onError: (e) => toast.error(tr('新建失败'), trServer(e.message)),
                  },
                )
              }
            >
              {tr('新建')}
            </Button>
          </>
        }
      >
        <Input
          autoFocus
          value={mkdir ?? ''}
          onChange={(e) => setMkdir(e.target.value)}
          placeholder="results"
        />
      </Dialog>
      <Dialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={del?.type === 'dir' ? tr('删除文件夹？') : tr('删除文件？')}
        description={del?.name}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDel(null)}>
              {tr('取消')}
            </Button>
            <Button
              variant="danger"
              loading={op.isPending}
              onClick={() =>
                del &&
                op.mutate(
                  { op: 'delete', path: join(cwd, del.name) },
                  {
                    onSuccess: () => setDel(null),
                    onError: (e) => toast.error(tr('删除失败'), trServer(e.message)),
                  },
                )
              }
            >
              {tr('删除')}
            </Button>
          </>
        }
      >
        <p className="text-small text-fg-muted">
          {del?.type === 'dir' ? tr('只能删除空文件夹。删除后无法恢复。') : tr('删除后无法恢复。')}
        </p>
      </Dialog>
    </Panel>
  );
}

export function StoragePage() {
  return (
    <>
      <SubHeader title={tr('存储')} toolbarTitle={tr('云主机 · 存储')} />
      <HostScaffold>
        {(h) =>
          !hostReachable(h) ? (
            <NotReady host={h} />
          ) : (
            <div key={h.id} className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
              <Browser h={h} />
              <DiskPanel h={h} />
            </div>
          )
        }
      </HostScaffold>
    </>
  );
}
