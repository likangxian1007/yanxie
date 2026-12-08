import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  Copy,
  Download,
  Laptop,
  Lock,
  MonitorSmartphone,
  MousePointerClick,
  Plus,
  RotateCw,
  ShieldAlert,
  Sparkles,
  SquareTerminal,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  RelativeTime,
  Skeleton,
  Spinner,
  Tooltip,
  toast,
} from '@/components/ui';
import { resolveApiUrl } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { duration, ease, useMotionPreset } from '@/lib/motion';
import { formatFullTimeZh } from '@/lib/time';
import { nodeOsLabel } from '../format';
import {
  isComputeDisabled,
  useCreatePairCode,
  useDesktopNodes,
  useRevokeDesktopGrant,
  useRevokeNode,
} from '../queries';
import type { DesktopNode, DesktopNodesResponse } from '../types';
import { Panel } from './ui';

/**
 * 我的电脑 · 研协本机助手（docs/desktop-client.md）：下载客户端、用一次性配对码绑定电脑，
 * 查看每台电脑本机打开了哪些能力（只读，只能在电脑上改）、正在生效的电脑控制授权与最近操作记录。
 * 网页只能查看和收回，不能替电脑主人打开任何能力。
 */

const AUDIT_PREVIEW = 8;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 授权到期时间：HH:mm */
function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 操作记录时间：今天显示 HH:mm:ss，更早显示 M/D HH:mm */
function auditTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  return d.toDateString() === now.toDateString()
    ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
    : `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fmtMb(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

const fmtCode = (code: string) =>
  code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;

/** 每秒走一次的时钟（只在 active 时走） */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(t);
    };
  }, [active]);
  return now;
}

/** 展开 / 收起的高度过渡；减少动态效果时只淡入淡出 */
function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  const { reduced } = useMotionPreset();
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
          transition={{ duration: duration.base, ease: ease.out }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------- 下载

function Downloads({ downloads }: { downloads: DesktopNodesResponse['downloads'] }) {
  if (downloads.length === 0)
    return (
      <div className="rounded-lg border border-dashed border-line-strong px-3 py-2.5">
        <p className="text-small text-fg-muted">{tr('安装包还没上传到服务器')}</p>
        <p className="mt-1 text-caption text-fg-subtle">
          {tr('开发者可以先在电脑上运行：')}{' '}
          <code className="rounded-xs bg-subtle px-1 py-0.5 font-mono break-all text-fg-muted">
            node tools/compute-node/index.mjs --desktop
          </code>
        </p>
      </div>
    );
  // Mac 版是脚本安装包（yanxie-desktop-mac.tar.gz），下载后要在终端里跑安装脚本
  const macScript = downloads.some((d) => d.platform === 'mac' && d.name.endsWith('.tar.gz'));
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {downloads.map((d) => (
          <a
            key={d.url}
            href={resolveApiUrl(d.url)}
            download={d.name}
            title={d.name}
            aria-label={tr('下载 {name}（{size}）', { name: d.name, size: fmtMb(d.size) })}
            className="press relative inline-flex h-8 max-w-full shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-body font-medium whitespace-nowrap text-fg shadow-xs transition-colors duration-(--dur-fast) hover:bg-subtle pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5"
          >
            <Download className="size-4 shrink-0" aria-hidden />
            <span>{d.platform === 'mac' ? 'macOS' : 'Windows'}</span>
            <span className="text-small font-normal text-fg-subtle tabular-nums">
              {fmtMb(d.size)}
            </span>
          </a>
        ))}
      </div>
      {macScript && (
        <p className="mt-1.5 text-caption text-fg-subtle">
          {tr('macOS：解压后在「终端」里进入该目录运行')}{' '}
          <code className="rounded-xs bg-subtle px-1 py-0.5 font-mono text-fg-muted">
            bash install-mac.sh
          </code>{' '}
          {tr('（需要 Node.js 22 或更新）')}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 配对码

interface Pairing {
  code: string;
  expiresAt: string;
  startedAt: number;
}

function PairCodeCard({
  pairing,
  now,
  onClose,
  onRenew,
  renewing,
}: {
  pairing: Pairing;
  now: number;
  onClose: () => void;
  onRenew: () => void;
  renewing: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const exp = Date.parse(pairing.expiresAt);
  const total = Math.max(1, exp - pairing.startedAt);
  const left = Math.min(total, Math.max(0, exp - now));
  const expired = left <= 0;
  const secs = Math.ceil(left / 1000);
  const remain = `${Math.floor(secs / 60)}:${pad2(secs % 60)}`;
  const copy = async () => {
    if (await copyText(pairing.code)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <div
      className={cn(
        'relative rounded-lg border p-4 transition-colors duration-(--dur-base)',
        expired ? 'border-line bg-subtle' : 'border-accent/40 bg-accent-soft/50',
      )}
    >
      <div className="absolute top-2 right-2">
        <IconButton label={tr('收起配对码')} size="sm" onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="text-caption text-fg-subtle">{tr('配对码')}</div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <output
          aria-label={tr('配对码')}
          className={cn(
            'font-mono text-3xl font-semibold tracking-[0.14em] tabular-nums transition-colors duration-(--dur-base) select-all sm:text-4xl',
            expired ? 'text-fg-subtle line-through' : 'text-fg',
          )}
        >
          {fmtCode(pairing.code)}
        </output>
        {!expired && (
          <IconButton
            label={copied ? tr('已复制') : tr('复制配对码')}
            variant="secondary"
            size="sm"
            onClick={copy}
          >
            {copied ? <Check className="text-success" /> : <Copy />}
          </IconButton>
        )}
      </div>

      {expired ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-small text-fg-muted">{tr('配对码已过期')}</span>
          <Button
            size="sm"
            variant="secondary"
            loading={renewing}
            onClick={onRenew}
            leftIcon={<RotateCw aria-hidden />}
          >
            {tr('重新生成')}
          </Button>
        </div>
      ) : (
        <>
          <div aria-hidden className="mt-3 h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full w-full origin-left rounded-full bg-accent transition-transform duration-1000 ease-linear motion-reduce:transition-none"
              style={{ transform: `scaleX(${left / total})` }}
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-caption text-fg-subtle">
            <span className="inline-flex items-center gap-1.5">
              <Spinner size={12} />
              {tr('等待电脑连接…')}
            </span>
            <span className="tabular-nums">
              {tr('{time} 后失效 · 只能用一次', { time: remain })}
            </span>
          </div>
        </>
      )}

      <p className="mt-3 text-small text-fg-muted">
        {tr('在电脑托盘里打开研协本机助手 → 本机控制台，填入配对码')}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- 能力（只读）

const CAPS: {
  key: 'inference' | 'scripts' | 'computerUse';
  label: () => string;
  icon: LucideIcon;
  risky?: boolean;
}[] = [
  { key: 'inference', label: () => tr('本地模型协同'), icon: Sparkles },
  { key: 'scripts', label: () => tr('Python 脚本'), icon: SquareTerminal },
  { key: 'computerUse', label: () => tr('电脑控制'), icon: MousePointerClick, risky: true },
];

function Capabilities({ node }: { node: DesktopNode }) {
  const caps = node.capabilities;
  if (!caps)
    return (
      <p className="rounded-md bg-subtle px-3 py-2 text-small text-fg-muted">
        {node.status === 'online'
          ? tr('这台电脑还没上报能力设置，可能没有装本机助手。')
          : tr('这台电脑上线后会显示它打开了哪些能力。')}
      </p>
    );
  return (
    <div>
      <ul className="flex flex-wrap gap-1.5" aria-label={tr('本机打开的能力')}>
        {CAPS.map(({ key, label, icon: Icon, risky }) => {
          const on = caps[key];
          const state = on ? tr('已打开') : tr('未打开');
          return (
            <li key={key} className="min-w-0">
              <Tooltip content={tr('只能在这台电脑上修改')}>
                <span
                  tabIndex={0}
                  aria-label={tr('{label}：{state}', { label: label(), state })}
                  className={cn(
                    'inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border px-2 text-small whitespace-nowrap transition-colors duration-(--dur-base) outline-none focus-visible:ring-2 focus-visible:ring-accent',
                    on
                      ? risky
                        ? 'border-danger/30 bg-danger-soft text-danger'
                        : 'border-success/30 bg-success-soft text-success'
                      : 'border-line bg-surface text-fg-subtle',
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{label()}</span>
                  <span
                    aria-hidden
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      on ? 'bg-current' : 'border border-current',
                    )}
                  />
                </span>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 flex items-center gap-1 text-caption text-fg-subtle">
        <Lock className="size-3 shrink-0" aria-hidden />
        {tr('只能在这台电脑上修改')}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- 授权

function Grants({ node }: { node: DesktopNode }) {
  const m = useRevokeDesktopGrant();
  const [busy, setBusy] = useState<string | null>(null);
  const { reduced } = useMotionPreset();
  if (node.grants.length === 0) return null;
  const revoke = (sessionId?: string) => {
    setBusy(sessionId ?? '*');
    m.mutate(
      { nodeId: node.nodeId, ...(sessionId ? { sessionId } : {}) },
      {
        onSuccess: () =>
          toast.success(sessionId ? tr('已收回这次授权') : tr('已收回这台电脑上的全部授权')),
        onError: (e) => toast.error((e as Error).message),
        onSettled: () => setBusy(null),
      },
    );
  };
  return (
    <section className="rounded-lg border border-danger/30 bg-danger-soft/40 p-3">
      <header className="flex flex-wrap items-center gap-2">
        <ShieldAlert className="size-4 shrink-0 text-danger" aria-hidden />
        <h4 className="min-w-0 flex-1 text-small font-medium text-fg">
          {tr('正在生效的电脑控制授权')}
        </h4>
        <Badge tone="danger" animateKey={node.grants.length}>
          {node.grants.length}
        </Badge>
        {node.grants.length > 1 && (
          <Button
            size="sm"
            variant="danger"
            loading={busy === '*'}
            disabled={busy !== null && busy !== '*'}
            onClick={() => revoke()}
          >
            {tr('全部收回')}
          </Button>
        )}
      </header>
      <ul className="mt-2 space-y-1.5">
        <AnimatePresence initial={false}>
          {node.grants.map((g) => (
            <motion.li
              key={g.sessionId}
              layout={reduced ? false : 'position'}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: duration.fast } }}
              transition={{ duration: duration.base, ease: ease.out }}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md bg-surface px-3 py-2 shadow-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-small break-words text-fg" title={g.label}>
                  {g.label || tr('未命名会话')}
                </div>
                <div className="mt-0.5 truncate text-caption text-fg-subtle tabular-nums">
                  {g.requester}
                  {' · '}
                  <span title={formatFullTimeZh(g.expiresAt)}>
                    {tr('有效至 {time}', { time: clock(g.expiresAt) })}
                  </span>
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="text-danger"
                loading={busy === g.sessionId}
                disabled={busy !== null && busy !== g.sessionId}
                onClick={() => revoke(g.sessionId)}
              >
                {tr('立即收回')}
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- 操作记录

function AuditLog({ node }: { node: DesktopNode }) {
  const [all, setAll] = useState(false);
  const list = all ? node.audit : node.audit.slice(0, AUDIT_PREVIEW);
  const failed = node.audit.filter((a) => !a.ok).length;
  // 同一时刻的相同记录也要有稳定的 key：按出现次数编号
  const seen = new Map<string, number>();
  const keyed = list.map((a) => {
    const base = `${a.at}|${a.action}|${a.summary}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { a, key: `${base}|${n}` };
  });
  return (
    <section>
      <header className="flex items-center gap-2">
        <h4 className="min-w-0 flex-1 text-caption font-medium text-fg-muted">{tr('最近操作')}</h4>
        {failed > 0 && <Badge tone="danger">{tr('{n} 次失败', { n: failed })}</Badge>}
      </header>
      {node.audit.length === 0 ? (
        <p className="mt-1.5 text-caption text-fg-subtle">{tr('还没有操作记录')}</p>
      ) : (
        <>
          <ol className="mt-1.5 divide-y divide-line overflow-hidden rounded-md border border-line">
            <AnimatePresence initial={false}>
              {keyed.map(({ a, key }) => (
                <motion.li
                  key={key}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: duration.fast, ease: ease.out }}
                  className={cn(
                    'flex min-w-0 items-start gap-2 px-2.5 py-2 text-small sm:px-3',
                    !a.ok && 'bg-danger-soft/40',
                  )}
                >
                  {a.ok ? (
                    <CircleCheck
                      className="mt-0.5 size-3.5 shrink-0 text-fg-subtle"
                      aria-label={tr('成功')}
                    />
                  ) : (
                    <CircleX
                      className="mt-0.5 size-3.5 shrink-0 text-danger"
                      aria-label={tr('失败')}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    {/* 动作名与摘要连成一段：窄屏时摘要折到下一行，不把「拒绝：…」的原因截掉 */}
                    <p
                      className={cn(
                        'line-clamp-2 break-words',
                        a.ok ? 'text-fg-muted' : 'text-danger',
                      )}
                      title={a.summary || undefined}
                    >
                      <code
                        className={cn(
                          'mr-1.5 font-mono text-caption',
                          a.ok ? 'text-fg' : 'text-danger',
                        )}
                      >
                        {a.action}
                      </code>
                      {a.summary}
                    </p>
                    {(a.session || a.requester) && (
                      <div
                        className="mt-0.5 truncate text-caption text-fg-subtle"
                        title={a.session ?? undefined}
                      >
                        {/* 发起人放前面：会话名很长被截断时，谁发起的仍然看得到 */}
                        {[a.requester, a.session].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  <time
                    dateTime={a.at}
                    title={formatFullTimeZh(a.at)}
                    className="shrink-0 text-caption text-fg-subtle tabular-nums"
                  >
                    {auditTime(a.at)}
                  </time>
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
          {node.audit.length > AUDIT_PREVIEW && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll((v) => !v)}
              className="mt-1.5 inline-flex items-center gap-1 rounded-xs px-1 text-caption text-accent hover:bg-subtle"
            >
              {all ? tr('收起') : tr('查看全部 {n} 条', { n: node.audit.length })}
              <ChevronDown
                className={cn(
                  'size-3 transition-transform duration-(--dur-base) motion-reduce:transition-none',
                  all && 'rotate-180',
                )}
                aria-hidden
              />
            </button>
          )}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- 一台电脑

function RemoveButton({ node }: { node: DesktopNode }) {
  const [open, setOpen] = useState(false);
  const m = useRevokeNode();
  const remove = () =>
    m.mutate(node.nodeId, {
      onSuccess: () => {
        setOpen(false);
        toast.success(tr('已移除「{name}」', { name: node.name }));
      },
    });
  return (
    <>
      <IconButton label={tr('移除这台电脑')} size="sm" onClick={() => setOpen(true)}>
        <Trash2 />
      </IconButton>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) m.reset();
        }}
        size="sm"
        title={tr('移除「{name}」？', { name: node.name })}
        description={tr(
          '这台电脑的连接令牌立即失效，研协不能再用它的本地模型、跑脚本或操作电脑。之后要接入，需要在电脑上重新配对。',
        )}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {tr('取消')}
            </Button>
            <Button variant="danger" onClick={remove} loading={m.isPending}>
              {tr('移除')}
            </Button>
          </>
        }
      >
        {m.error && <p className="text-small text-danger">{(m.error as Error).message}</p>}
      </Dialog>
    </>
  );
}

function DesktopCard({ node, fresh }: { node: DesktopNode; fresh: boolean }) {
  const online = node.status === 'online';
  const os = nodeOsLabel(node.os) || nodeOsLabel(node.platform);
  return (
    <article
      aria-label={node.name}
      data-node-id={node.nodeId}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-lg border bg-surface p-3 shadow-xs sm:p-4 transition-[border-color,box-shadow] duration-(--dur-slow)',
        fresh ? 'border-accent shadow-md ring-1 ring-accent' : 'border-line',
      )}
    >
      <header className="flex min-w-0 items-start gap-2">
        <span className="relative mt-1.5 grid size-2 shrink-0 place-items-center">
          {online && (
            <span
              aria-hidden
              className="absolute inset-0 animate-ping rounded-full bg-success/50 [animation-duration:2.4s] motion-reduce:hidden"
            />
          )}
          <span
            role="img"
            aria-label={online ? tr('在线') : tr('离线')}
            className={cn('relative size-2 rounded-full', online ? 'bg-success' : 'bg-fg-subtle')}
          />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 truncate text-h3 text-fg">{node.name}</h3>
            {fresh && <Badge tone="accent">{tr('刚刚添加')}</Badge>}
          </div>
          <p
            className="mt-0.5 truncate text-caption text-fg-subtle"
            title={[node.os, node.platform].filter(Boolean).join(' · ') || undefined}
          >
            {online ? tr('在线') : tr('离线')}
            {node.lastSeenAt && (
              <>
                {' · '}
                {online ? tr('心跳') : tr('最后在线')} <RelativeTime iso={node.lastSeenAt} />
              </>
            )}
            {os && ` · ${os}`}
            {node.agentVersion && ` · v${node.agentVersion}`}
          </p>
        </div>
        <RemoveButton node={node} />
      </header>
      <Capabilities node={node} />
      <Grants node={node} />
      <AuditLog node={node} />
    </article>
  );
}

// ---------------------------------------------------------------- 面板

export function DesktopPanel() {
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  const now = useNow(pairing !== null);
  const pairingLive = pairing !== null && Date.parse(pairing.expiresAt) > now;
  const q = useDesktopNodes(pairingLive);
  const create = useCreatePairCode();
  const { reduced } = useMotionPreset();
  const nodes = q.data?.nodes ?? [];

  const startPairing = () =>
    create.mutate(undefined, {
      onSuccess: (r) => {
        known.current = new Set((q.data?.nodes ?? []).map((n) => n.nodeId));
        setPairing({ code: r.code, expiresAt: r.expiresAt, startedAt: Date.now() });
      },
      onError: (e) => toast.error((e as Error).message),
    });

  // 配对码显示期间出现了新电脑：收起配对码、高亮这台电脑
  useEffect(() => {
    if (!pairing || !known.current || !q.data) return;
    const added = q.data.nodes.find((n) => !known.current!.has(n.nodeId));
    if (!added) return;
    known.current = null;
    setPairing(null);
    setFresh(added.nodeId);
    toast.success(tr('「{name}」已添加', { name: added.name }));
  }, [pairing, q.data]);

  useEffect(() => {
    if (!fresh) return;
    const t = window.setTimeout(() => setFresh(null), 6000);
    return () => window.clearTimeout(t);
  }, [fresh]);

  // 算力功能没开：整块不显示
  if (q.error && isComputeDisabled(q.error)) return null;

  const addButton = (variant: 'primary' | 'secondary') => (
    <Button
      size="sm"
      variant={variant}
      loading={create.isPending}
      disabled={q.isLoading}
      onClick={startPairing}
      leftIcon={<Plus aria-hidden />}
    >
      {tr('添加这台电脑')}
    </Button>
  );

  return (
    <Panel
      title={tr('我的电脑 · 研协本机助手')}
      icon={MonitorSmartphone}
      actions={pairing ? null : addButton('secondary')}
      className="mb-4"
    >
      <div className="space-y-4">
        <p className="max-w-[52em] text-small text-pretty text-fg-muted">
          {tr(
            '在电脑上装研协本机助手，研协就能用这台电脑的本地模型、跑 Python 任务，并在你允许时操作电脑。能做什么只能在电脑上打开，网页只能查看和收回。',
          )}
        </p>

        {q.isLoading ? (
          <Skeleton className="h-8 w-56 rounded-md" />
        ) : q.data ? (
          <Downloads downloads={q.data.downloads} />
        ) : null}

        <Reveal show={pairing !== null}>
          {pairing && (
            <PairCodeCard
              pairing={pairing}
              now={now}
              renewing={create.isPending}
              onRenew={startPairing}
              onClose={() => {
                known.current = null;
                setPairing(null);
              }}
            />
          )}
        </Reveal>

        {q.isLoading ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : q.error ? (
          <div className="flex flex-wrap items-center gap-2 text-small text-danger">
            <span>{(q.error as Error).message}</span>
            <Button size="sm" variant="ghost" onClick={() => void q.refetch()}>
              {tr('重试')}
            </Button>
          </div>
        ) : nodes.length === 0 ? (
          pairing ? null : (
            <EmptyState
              framed
              className="py-10"
              icon={Laptop}
              title={tr('还没有添加电脑')}
              description={tr(
                '在电脑上装好研协本机助手，点「添加这台电脑」生成配对码，在电脑上填入即可。',
              )}
              action={addButton('primary')}
            />
          )
        ) : (
          <motion.div
            className="grid gap-3 lg:grid-cols-2"
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: duration.base, ease: ease.out }}
          >
            <AnimatePresence initial={false}>
              {nodes.map((n) => (
                <motion.div
                  key={n.nodeId}
                  layout={reduced ? false : 'position'}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, transition: { duration: duration.fast } }}
                  transition={{ duration: duration.base, ease: ease.out }}
                  className="min-w-0"
                >
                  <DesktopCard node={n} fresh={fresh === n.nodeId} />
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </div>
    </Panel>
  );
}
