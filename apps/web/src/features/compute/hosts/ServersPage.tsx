import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Cloud,
  GraduationCap,
  KeyRound,
  LayoutGrid,
  Loader2,
  Plug,
  Plus,
  Server,
  SquareTerminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { ComputeHost, ComputeHostCreateInput } from '@srh/shared';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Input,
  RelativeTime,
  Skeleton,
  Tabs,
  Textarea,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { CopyBlock } from '../components/AddNodeDialog';
import { authLabel, categoryLabel, fmtMb, hostReachable, maskIp } from './format';
import { useCheckHost, useCreateHost, useDeleteHost, useHosts, useSshKey } from './queries';
import { Stagger, SubHeader, itemVariants } from './ui';

/**
 * 我的服务器（docs/compute.md §8）：学校算力 / Slurm 登录节点、自有服务器，用 SSH 接入。
 * 密码 / 私钥只存服务端（加密），默认用研协密钥：把公钥加到服务器的 authorized_keys 即可。
 */

type Auth = NonNullable<ComputeHostCreateInput['authType']>;
type Category = 'school' | 'server';

export function SrhKeyBlock({ compact }: { compact?: boolean }) {
  const key = useSshKey();
  // 公钥默认遮住（演示、截图时不露出来），眼睛按钮切换；复制按钮始终复制完整公钥。指纹跟着一起遮。
  const [revealed, setRevealed] = useState(false);
  if (!key.data) return <Skeleton className="h-16" />;
  return (
    <div className="space-y-2">
      <CopyBlock
        label={tr('研协公钥')}
        text={key.data.publicKey}
        multiline={!compact}
        secret
        revealed={revealed}
        onRevealedChange={setRevealed}
      />
      <p className="text-caption text-fg-subtle">
        {tr('在服务器上执行：')}
        <code className="mx-1 rounded-sm bg-subtle px-1 font-mono">
          echo '…' &gt;&gt; ~/.ssh/authorized_keys
        </code>
        {tr('（用右上角按钮复制整行公钥，粘进引号）。')}
        <span className="whitespace-nowrap">
          {tr('指纹')}{' '}
          <span className={cn('font-mono', !revealed && 'tracking-widest select-none')}>
            {revealed ? key.data.fingerprint : `SHA256:${'•'.repeat(12)}`}
          </span>
        </span>
      </p>
    </div>
  );
}

function AddServerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const create = useCreateHost();
  const check = useCheckHost();
  const [category, setCategory] = useState<Category>('school');
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('');
  const [auth, setAuth] = useState<Auth>('srh-key');
  const [secret, setSecret] = useState('');

  const reset = () => {
    setName('');
    setHost('');
    setPort('22');
    setUsername('');
    setAuth('srh-key');
    setSecret('');
    create.reset();
  };
  const close = () => {
    reset();
    onOpenChange(false);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        name: name.trim() || host.trim(),
        category,
        host: host.trim(),
        port: Number(port) || 22,
        username: username.trim(),
        authType: auth,
        ...(auth !== 'srh-key' ? { secret } : {}),
      },
      {
        onSuccess: ({ host: h }) => {
          close();
          toast.success(tr('已添加，正在测试连接…'));
          check.mutate(h.id, {
            onSuccess: (r) =>
              r.ok
                ? toast.success(tr('连接成功'), trServer(r.message))
                : toast.error(tr('连接失败'), trServer(r.message)),
          });
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title={tr('添加服务器')}
      description={tr('学校集群的登录节点、实验室服务器或自己的 VPS，用 SSH 接入')}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {tr('取消')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="add-server-form"
            loading={create.isPending}
            disabled={!host.trim() || !username.trim() || (auth !== 'srh-key' && !secret.trim())}
          >
            {tr('添加并测试连接')}
          </Button>
        </>
      }
    >
      <form id="add-server-form" onSubmit={submit} className="space-y-4">
        <Tabs<Category>
          value={category}
          onValueChange={setCategory}
          variant="segmented"
          size="sm"
          layoutId="server-category"
          items={[
            {
              value: 'school',
              label: tr('学校算力'),
              icon: <GraduationCap className="size-3.5" />,
            },
            { value: 'server', label: tr('自有服务器'), icon: <Server className="size-3.5" /> },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_96px]">
          <label className="block">
            <span className="mb-1 block text-small text-fg">{tr('主机地址')}</span>
            <Input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder={
                category === 'school' ? 'login.hpc.example.edu.cn' : 'server.example.com'
              }
              autoComplete="off"
              spellCheck={false}
              required
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-small text-fg">{tr('端口')}</span>
            <Input value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-small text-fg">{tr('用户名')}</span>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              required
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-small text-fg">{tr('显示名称')}</span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={category === 'school' ? tr('学校超算') : tr('实验室服务器')}
              maxLength={60}
            />
          </label>
        </div>
        <div>
          <span className="mb-1.5 block text-small text-fg">{tr('登录方式')}</span>
          <Tabs<Auth>
            value={auth}
            onValueChange={setAuth}
            variant="segmented"
            size="sm"
            layoutId="server-auth"
            items={[
              { value: 'srh-key', label: tr('研协密钥（推荐）') },
              { value: 'private-key', label: tr('私钥') },
              { value: 'password', label: tr('密码') },
            ]}
          />
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={auth}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
          >
            {auth === 'srh-key' ? (
              <SrhKeyBlock compact />
            ) : auth === 'password' ? (
              <label className="block">
                <span className="mb-1 block text-small text-fg">{tr('密码')}</span>
                <Input
                  type="password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  autoComplete="new-password"
                />
              </label>
            ) : (
              <label className="block">
                <span className="mb-1 block text-small text-fg">{tr('私钥')}</span>
                <Textarea
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  rows={5}
                  spellCheck={false}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                  className="font-mono text-caption"
                />
              </label>
            )}
          </motion.div>
        </AnimatePresence>
        <p className="flex items-start gap-1.5 text-caption text-fg-subtle">
          <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {tr(
            '密码和私钥加密后只存在研协服务端，不会再显示，也不会发到浏览器。第一次连接时记录主机指纹，之后指纹变化会拒绝连接。',
          )}
        </p>
        {create.error && <p className="text-small text-danger">{trServer(create.error.message)}</p>}
      </form>
    </Dialog>
  );
}

function CheckState({ h, checking }: { h: ComputeHost; checking: boolean }) {
  if (checking)
    return (
      <span className="flex items-center gap-1 text-caption text-fg-muted">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        {tr('测试中…')}
      </span>
    );
  if (h.lastCheckOk == null)
    return <span className="text-caption text-fg-subtle">{tr('还没测试过')}</span>;
  return (
    <span
      className={cn(
        'flex min-w-0 items-center gap-1 text-caption',
        h.lastCheckOk ? 'text-success' : 'text-danger',
      )}
    >
      {h.lastCheckOk ? (
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
      ) : (
        <XCircle className="size-3.5 shrink-0" aria-hidden />
      )}
      <span className="truncate">{trServer(h.lastCheckMessage ?? '')}</span>
      {h.lastCheckAt && (
        <span className="shrink-0 text-fg-subtle">
          · <RelativeTime iso={h.lastCheckAt} />
        </span>
      )}
    </span>
  );
}

export function HostCard({ h }: { h: ComputeHost }) {
  const check = useCheckHost();
  const del = useDeleteHost();
  const [confirm, setConfirm] = useState(false);
  const checking = check.isPending && check.variables === h.id;
  const q = `?host=${encodeURIComponent(h.id)}`;
  const Icon = h.category === 'school' ? GraduationCap : h.category === 'cloud' ? Cloud : Server;
  const slurm = h.info?.slurm?.length ?? 0;
  return (
    <motion.article
      layout
      variants={itemVariants}
      exit={{ opacity: 0, scale: 0.97 }}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs transition-[border-color,box-shadow] duration-(--dur-base) hover:border-line-strong hover:shadow-md"
    >
      <header className="flex min-w-0 items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-subtle text-fg-muted">
          <Icon className="size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-h3 text-fg">{h.name}</h3>
            <Badge tone="neutral">{categoryLabel(h.category)}</Badge>
            {slurm > 0 && <Badge tone="agent">Slurm</Badge>}
          </div>
          <p className="mt-0.5 truncate font-mono text-caption text-fg-subtle">
            {h.username}@{h.kind === 'vultr' ? maskIp(h.host) : h.host}
            {h.port !== 22 && `:${h.port}`} · {authLabel(h.authType)}
          </p>
        </div>
      </header>
      {h.info && (h.info.os || h.info.cpus) && (
        <div className="flex flex-wrap gap-1.5">
          {h.info.os && <Badge tone="neutral">{h.info.os}</Badge>}
          {h.info.cpus && <Badge tone="neutral">{tr('{n} 核', { n: h.info.cpus })}</Badge>}
          {h.info.memMb && <Badge tone="neutral">{fmtMb(h.info.memMb)}</Badge>}
          {slurm > 0 && <Badge tone="neutral">{tr('{n} 个分区', { n: slurm })}</Badge>}
        </div>
      )}
      <CheckState h={h} checking={checking} />
      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            check.mutate(h.id, {
              onSuccess: (r) =>
                r.ok
                  ? toast.success(tr('连接成功'))
                  : toast.error(tr('连接失败'), trServer(r.message)),
            })
          }
          disabled={checking || !hostReachable(h)}
          leftIcon={<Plug className="size-3.5" aria-hidden />}
        >
          {tr('测试连接')}
        </Button>
        <Link to={`/compute/host${q}`}>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<LayoutGrid className="size-3.5" aria-hidden />}
          >
            {tr('概览')}
          </Button>
        </Link>
        <Link to={`/compute/terminal${q}`}>
          <Button
            size="sm"
            variant="ghost"
            disabled={!hostReachable(h)}
            leftIcon={<SquareTerminal className="size-3.5" aria-hidden />}
          >
            {tr('终端')}
          </Button>
        </Link>
        {h.kind === 'ssh' && (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-fg-muted hover:text-danger"
            onClick={() => setConfirm(true)}
            aria-label={tr('移除')}
            leftIcon={<Trash2 className="size-3.5" aria-hidden />}
          >
            {tr('移除')}
          </Button>
        )}
      </div>
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={tr('移除这台服务器？')}
        description={h.name}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              {tr('取消')}
            </Button>
            <Button
              variant="danger"
              loading={del.isPending}
              onClick={() => del.mutate(h.id, { onSuccess: () => setConfirm(false) })}
            >
              {tr('移除')}
            </Button>
          </>
        }
      >
        <p className="text-small text-fg-muted">
          {tr('只删除研协里的连接信息（含加密保存的密码 / 私钥），服务器本身不受影响。')}
        </p>
      </Dialog>
    </motion.article>
  );
}

export function ServersPage() {
  const q = useHosts();
  const [adding, setAdding] = useState(false);
  const mine = (q.data ?? []).filter((h) => h.kind === 'ssh');
  return (
    <>
      <SubHeader
        title={tr('我的服务器')}
        toolbarTitle={tr('算力 · 我的服务器')}
        description={tr(
          '学校超算的登录节点、实验室服务器、自己的云主机：用 SSH 接入后可以在研协里开终端、传文件；有 Slurm 会自动识别分区。',
        )}
        actions={
          <Button
            variant="primary"
            onClick={() => setAdding(true)}
            leftIcon={<Plus className="size-4" aria-hidden />}
          >
            {tr('添加服务器')}
          </Button>
        }
      />
      {q.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" aria-busy>
          {[0, 1, 2].map((k) => (
            <Skeleton key={k} className="h-44 rounded-xl" />
          ))}
        </div>
      ) : mine.length === 0 ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <EmptyState
            framed
            icon={Server}
            title={tr('还没有添加服务器')}
            description={tr(
              '学校算力通常给一个登录节点地址和账号，填进来就能用；推荐用研协密钥免密登录。',
            )}
            action={
              <Button
                variant="primary"
                onClick={() => setAdding(true)}
                leftIcon={<Plus className="size-4" aria-hidden />}
              >
                {tr('添加服务器')}
              </Button>
            }
          />
          <div className="rounded-xl border border-line bg-surface p-4 shadow-xs">
            <h2 className="mb-2 flex items-center gap-2 text-h3 text-fg">
              <KeyRound className="size-4 text-fg-muted" strokeWidth={1.75} aria-hidden />
              {tr('研协公钥')}
            </h2>
            <SrhKeyBlock />
          </div>
        </div>
      ) : (
        <Stagger className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          <AnimatePresence>
            {mine.map((h) => (
              <HostCard key={h.id} h={h} />
            ))}
          </AnimatePresence>
        </Stagger>
      )}
      <AddServerDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}
