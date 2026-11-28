import { copyText } from '@/lib/clipboard';
import { absoluteUrl } from '@/lib/base-path';
import { MaterialActions, FileMaterialMenu } from './MaterialActions';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useNavigate, useLocation } from 'react-router';
import { appendAgentDraft } from './conversation-drafts';
import { goToRefPath } from '@/lib/message-link';
import { useRoutePreload } from '@/app/route-preload';
import { Composer } from './Composer';
import { DeliverySources, isId, MessageMentions, readScholarFunnel } from '@srh/shared';
import { TidyCard } from './TidyCard';
import { readTidy } from './tidy';
import { CitedMarkdown } from '@/features/scholar/components/CitedMarkdown';
import { ScholarFunnelCard } from '@/features/scholar/components/ScholarFunnelCard';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { claimFlight, hasPendingFlight, landFlight } from '@/lib/send-flight';
import { useLongPress } from '@/lib/long-press';
import { draftJustEnded } from '@/lib/realtime-store';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  Copy,
  FileText,
  FlaskConical,
  Forward,
  KeyRound,
  Link2,
  MoreHorizontal,
  Paperclip,
  AppWindow,
  Pencil,
  Presentation,
  SmilePlus,
  Trash2,
  Quote,
} from 'lucide-react';
import type { AgentSession, Decision, Message, OutputRef, Thread, User } from '@srh/shared';
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  Markdown,
  Menu,
  MenuItem,
  MenuSeparator,
  Popover,
  RelativeTime,
  Tooltip,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { fileInlineUrl, splitImageOutputs } from '@/lib/image-attachments';
import {
  useDeleteMessage,
  useEditMessage,
  useSteerQueued,
  useToggleReaction,
  useWithdrawQueued,
} from '@/lib/messages';
import { useMotionPreset } from '@/lib/motion';
import { outputHref } from '@/lib/outputs';
import { PageOutputCard } from '@/features/pages/components/PageOutputCard';
import { useCoordinator, useMembers } from '@/lib/project';
import { DecisionCard } from './DecisionCard';
import { ImageAttachments } from './ImageAttachments';
import { useDecision } from './use-decision';
import { ThreadInlineCard } from './ThreadInlineCard';
import { tr, trServer } from '@/lib/i18n';

const QUICK_REACTIONS = ['👍', '✅', '👀', '🎉', '❤️', '🤔'];

export interface MessageItemProps {
  projectId: string;
  message: Message;
  me: User | null;
  /** 同一作者连续消息：不重复头像和名字 */
  compact?: boolean;
  /** rootOfThreadId → 线程（时间线上显示线程卡片） */
  thread?: Thread | undefined;
  threadHref?: string | undefined;
  threadActivity?: string | null | undefined;
  /** 线程 agent 会话（让线程卡如实显示停工、出错） */
  threadAgent?: AgentSession | null | undefined;
  /** 只读（访客） */
  readOnly?: boolean;
  /** 是否在这条消息上做入场动画（只给新到达的消息） */
  animateIn?: boolean;
  onShare?: ((message: Message, text: string) => void) | undefined;
  onQuote?: ((message: Message) => void) | undefined;
}

function authorKind(m: Message, coordinatorId: string | undefined) {
  if (m.author.kind !== 'agent') return 'user' as const;
  return m.author.id === coordinatorId ||
    m.meta.agentSessionId === coordinatorId ||
    m.author.name === '协调者' ||
    m.meta.role === 'coordinator'
    ? ('coordinator' as const)
    : ('agent' as const);
}

const OUTPUT_ICON: Record<OutputRef['kind'], typeof FileText> = {
  file: Paperclip,
  link: Link2,
  document: FileText,
  experiment: FlaskConical,
  report: Presentation,
  research: FlaskConical,
  page: AppWindow,
};

/** 站内产出卡片：悬停 / 按下就开始拉目标页的代码，点下去不用再干等分包。 */
function PreloadLink({
  to,
  className,
  children,
}: {
  to: string;
  className: string;
  children: ReactNode;
}) {
  const preload = useRoutePreload(to);
  return (
    <Link to={to} className={className} {...preload}>
      {children}
    </Link>
  );
}

export function OutputChips({
  projectId,
  outputs,
  actions,
}: {
  projectId: string;
  outputs: OutputRef[];
  actions?: { threadId: string | null } | undefined;
}) {
  if (outputs.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {outputs.map((o) => {
        const Icon = OUTPUT_ICON[o.kind];
        const { href, external } = outputHref(projectId, o);
        const cls =
          'inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-small text-fg-muted shadow-xs transition-colors duration-(--dur-fast) hover:border-line-strong hover:text-fg';
        const inner = (
          <>
            <Icon size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
            <span className="truncate">{o.title}</span>
          </>
        );
        if (href.startsWith('#')) {
          // 指向页面上的另一条消息：平滑滚过去
          return (
            <a
              key={o.id}
              href={href}
              className={cls}
              onClick={(e) => {
                const el = document.getElementById(href.slice(1));
                if (!el) return;
                e.preventDefault();
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
            >
              {inner}
            </a>
          );
        }
        if (actions && o.kind === 'file' && isId('file', o.ref)) {
          return (
            <div className="inline-flex min-w-0 max-w-full items-center" key={o.id}>
              <a href={href} target="_blank" rel="noreferrer" className={cls}>
                {inner}
              </a>
              <FileMaterialMenu
                pid={projectId}
                resourceId={o.ref}
                title={o.title}
                threadId={actions.threadId}
              />
            </div>
          );
        }
        return external ? (
          <a key={o.id} href={href} target="_blank" rel="noreferrer noopener" className={cls}>
            {inner}
          </a>
        ) : (
          <PreloadLink key={o.id} to={href} className={cls}>
            {inner}
          </PreloadLink>
        );
      })}
    </div>
  );
}

function DeliverySourceLinks({ projectId, sources }: { projectId: string; sources: unknown }) {
  const parsed = DeliverySources.safeParse(sources);
  if (!parsed.success || (!parsed.data.requests.length && !parsed.data.files.length)) return null;
  return (
    <details className="mt-2 text-caption text-fg-muted">
      <summary className="cursor-pointer py-1 text-accent-text">{tr('查看条件与来源')}</summary>
      <ul className="space-y-1 ps-3">
        {parsed.data.requests.map((r) => (
          <li key={r.id}>
            <Link className="break-words underline" to={goToRefPath(projectId, r.id)}>
              {r.excerpt || tr('原消息')}
            </Link>
          </li>
        ))}
        {parsed.data.files.map((f) => (
          <li key={f.id}>
            <a
              className="break-all underline"
              href={fileInlineUrl(projectId, f.id)}
              target="_blank"
              rel="noreferrer"
            >
              {f.title}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

function MessageOutputs({
  projectId,
  outputs,
  shared,
  threadId,
}: {
  projectId: string;
  outputs: OutputRef[];
  shared: boolean;
  threadId: string | null;
}) {
  const { images, others } = useMemo(() => splitImageOutputs(outputs), [outputs]);
  const pages = others.filter((o) => o.kind === 'page');
  const rest = pages.length ? others.filter((o) => o.kind !== 'page') : others;
  return (
    <>
      {pages.length > 0 && (
        <div className="mt-2 flex flex-col gap-1.5">
          {pages.map((o) => (
            <PageOutputCard key={o.id} output={o} />
          ))}
        </div>
      )}
      <ImageAttachments
        projectId={projectId}
        images={images}
        actions={
          shared
            ? (image, close) => (
                <MaterialActions
                  pid={projectId}
                  title={image.title}
                  resourceId={image.ref}
                  revision={image.ref}
                  href={`/api/v1/projects/${projectId}/files/${image.ref}`}
                  threadId={threadId}
                  reportSource="file"
                  onDone={close}
                />
              )
            : undefined
        }
        renderFallback={(broken) => <OutputChips projectId={projectId} outputs={broken} />}
      />
      <OutputChips
        projectId={projectId}
        outputs={rest}
        actions={shared ? { threadId } : undefined}
      />
    </>
  );
}

function ThreadRunActions({
  projectId,
  thread,
  agent,
  href,
}: {
  projectId: string;
  thread: Thread;
  agent: AgentSession | null;
  href: string;
}) {
  const stop = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/agents/${agent!.id}/stop`),
    onError: (e) => toast.error(tr('没能停止'), e.message),
  });
  return (
    <div className="flex flex-wrap gap-3 text-small text-accent-text">
      <Link to={href} className="inline-flex min-h-9 items-center">
        {tr('补充条件')}
      </Link>
      {agent && (agent.status === 'running' || agent.status === 'queued') && (
        <button disabled={stop.isPending} onClick={() => stop.mutate()}>
          {tr('停止运行')}
        </button>
      )}
      <Link
        to={`/p/${projectId}/threads/${thread.id}?tab=steps`}
        className="inline-flex min-h-9 items-center"
      >
        {tr('执行记录')}
      </Link>
    </div>
  );
}

function Reactions({
  projectId,
  message,
  me,
  readOnly,
}: {
  projectId: string;
  message: Message;
  me: User | null;
  readOnly?: boolean | undefined;
}) {
  const toggle = useToggleReaction(projectId);
  const { spring, variants } = useMotionPreset();
  if (message.reactions.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      <AnimatePresence initial={false}>
        {message.reactions.map((r) => {
          const mine = r.actors.some((a) => a.kind === 'user' && a.id === me?.id);
          return (
            <motion.button
              key={r.emoji}
              type="button"
              layout
              variants={variants.popIn}
              initial="hidden"
              animate="visible"
              exit="exit"
              transition={spring.snappy}
              disabled={readOnly || toggle.isPending}
              title={r.actors.map((a) => a.name).join(tr('、'))}
              aria-pressed={mine}
              aria-label={tr('{emoji} {count} 人：{value}', {
                emoji: r.emoji,
                count: r.actors.length,
                value: r.actors.map((a) => a.name).join(tr('、')),
              })}
              onClick={() => toggle.mutate({ message, emoji: r.emoji, mine })}
              className={cn(
                'press inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-small tabular-nums',
                mine
                  ? 'border-accent/40 bg-accent-soft text-accent-text'
                  : 'border-line bg-surface text-fg-muted hover:border-line-strong',
              )}
            >
              <span aria-hidden>{r.emoji}</span>
              {r.actors.length}
            </motion.button>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

function ForwardCard({
  projectId,
  message,
  me,
}: {
  projectId: string;
  message: Message;
  me: User | null;
}) {
  const meta = message.meta as {
    sourceMessageId?: string;
    threadTitle?: string;
    note?: string;
    summary?: string;
    threadId?: string;
    forwardedBy?: { id?: string };
  };
  // 个人会话只有本人能打开
  const canOpen = meta.forwardedBy?.id !== undefined && meta.forwardedBy.id === me?.id;
  return (
    <div className="mt-1 overflow-hidden rounded-lg border border-line bg-surface shadow-xs">
      <div className="flex items-center gap-2 border-b border-line bg-agent-soft/40 px-3 py-2 text-small text-agent-text">
        <Forward size={14} strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 truncate">
          {tr('来自个人会话的分享')}
          {meta.threadTitle && (
            <span className="font-medium">
              {tr('「{threadTitle}」', { threadTitle: meta.threadTitle })}
            </span>
          )}
        </span>
      </div>
      <div className="px-3 py-2.5">
        {(message.body || meta.note) && (
          <p className="text-body text-pretty text-fg">
            <span className="text-fg-subtle">{tr('附言：')}</span>
            {message.body || meta.note}
          </p>
        )}
        {meta.summary && (
          <Markdown size="compact" className={cn('text-fg-muted', meta.note && 'mt-2')}>
            {meta.summary}
          </Markdown>
        )}
      </div>
      {meta.threadId && canOpen && (
        <Link
          to={`/p/${projectId}/workspace/${meta.threadId}${meta.sourceMessageId ? `#${meta.sourceMessageId}` : ''}`}
          className="block border-t border-line px-3 py-2 text-small text-accent-text hover:bg-subtle"
        >
          {tr('打开原会话')}
        </Link>
      )}
    </div>
  );
}

function DecisionBody({
  projectId,
  message,
  readOnly,
}: {
  projectId: string;
  message: Message;
  readOnly?: boolean | undefined;
}) {
  const snapshot = message.meta.decision as Decision | undefined;
  const id = (message.meta.decisionId as string | undefined) ?? snapshot?.id;
  const { data } = useDecision(projectId, id, snapshot);
  if (!data) return <Markdown>{message.body}</Markdown>;
  return (
    <DecisionCard projectId={projectId} decision={data} readOnly={readOnly} className="mt-1" />
  );
}

function EditDialog({
  projectId,
  message,
  open,
  onOpenChange,
}: {
  projectId: string;
  message: Message;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [body, setBody] = useState(message.body);
  const edit = useEditMessage(projectId);
  const personal = useLocation().pathname.includes('/workspace');
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={tr('编辑消息')} size="md">
      <Composer
        inline
        mentionProjectId={personal ? undefined : projectId}
        initialMentions={MessageMentions.safeParse(message.meta.mentions).data ?? []}
        value={body}
        onChange={setBody}
        label={tr('编辑消息内容')}
        disabled={edit.isPending}
        onSubmit={({ body, mentions }) =>
          edit.mutate(
            { id: message.id, body, mentions },
            {
              onSuccess: () => onOpenChange(false),
              onError: (e) => toast.error(tr('没能保存'), e.message),
            },
          )
        }
      />
    </Dialog>
  );
}

function HoverActions({
  projectId,
  message,
  me,
  readOnly,
  privateSession,
  onQuote,
}: {
  privateSession: boolean;
  projectId: string;
  message: Message;
  me: User | null;
  readOnly?: boolean | undefined;
  onQuote?: (message: Message) => void;
}) {
  const toggle = useToggleReaction(projectId);
  const del = useDeleteMessage(projectId);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const navigate = useNavigate();
  const mine = message.author.kind === 'user' && message.author.id === me?.id;
  const cite = (channel: 'agent' | 'team') => {
    const target = message.rootOfThreadId ?? message.threadId;
    const source = goToRefPath(projectId, message.id);
    const material = message.outputs.map((o) => `${o.title} (${o.ref})`).join('、');
    const selected = window.getSelection();
    const origin = document.getElementById(message.id);
    const quote =
      selected &&
      origin?.contains(selected.anchorNode) &&
      origin.contains(selected.focusNode) &&
      selected.toString()
        ? selected.toString()
        : message.body;
    const context = [
      quote
        .slice(0, 2000)
        .split('\n')
        .map((l) => '> ' + l)
        .join('\n'),
      material,
      `[${tr('查看原消息')}](${source})`,
    ]
      .filter(Boolean)
      .join('\n');
    appendAgentDraft(projectId, target, me?.id, context, channel);
    const path = target
      ? `/p/${projectId}/${privateSession ? 'workspace' : 'threads'}/${target}`
      : `/p/${projectId}`;
    navigate(channel === 'team' ? `${path}?discussion=${target ?? 'project'}` : path);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLTextAreaElement>(
          channel === 'team' ? '[aria-label="发送到团队讨论"]' : '#app-scroll textarea',
        )
        ?.focus(),
    );
  };
  const btn =
    'press grid size-8 max-md:size-11 cursor-pointer place-items-center rounded-sm text-fg-subtle hover:bg-subtle hover:text-fg';

  return (
    <>
      {/*
        操作条平时隐藏（也点不到），桌面悬停、触屏长按（MessageItem 设 data-actions）、
        键盘 Tab 进来（:focus-visible）或菜单展开时出现：从右上角轻微放大 + 淡入。
        手机上不再常驻一排按钮把每个气泡撑高；按钮仍在 DOM 里，读屏和键盘照常能到。
      */}
      <div
        data-msg-actions=""
        className={cn(
          'absolute top-0 right-2 z-[2] flex items-center gap-0.5 rounded-md border border-line bg-elevated p-0.5 shadow-sm',
          'pointer-events-none origin-top-right scale-96 opacity-0 motion-reduce:scale-100',
          'transition-[opacity,scale] duration-(--dur-fast) ease-(--ease-standard)',
          'group-hover/msg:pointer-events-auto group-hover/msg:scale-100 group-hover/msg:opacity-100',
          'group-has-[:focus-visible]/msg:pointer-events-auto group-has-[:focus-visible]/msg:scale-100 group-has-[:focus-visible]/msg:opacity-100',
          'group-data-[actions]/msg:pointer-events-auto group-data-[actions]/msg:scale-100 group-data-[actions]/msg:opacity-100',
          'has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:scale-100 has-[[aria-expanded=true]]:opacity-100',
        )}
      >
        {onQuote && !readOnly && (
          <Tooltip content={tr('引用到智能体对话')}>
            <button
              type="button"
              aria-label={tr('引用到智能体对话')}
              className={btn}
              onClick={() => onQuote(message)}
            >
              <Quote size={15} strokeWidth={1.75} aria-hidden />
            </button>
          </Tooltip>
        )}
        {!readOnly && (
          <Popover
            label={tr('添加反应')}
            side="top"
            align="end"
            className="min-w-0"
            trigger={
              <button type="button" aria-label={tr('添加反应')} className={btn}>
                <SmilePlus size={15} strokeWidth={1.75} aria-hidden />
              </button>
            }
          >
            {(close) => (
              <div className="flex gap-0.5">
                {QUICK_REACTIONS.map((emoji) => {
                  const mine2 = message.reactions.some(
                    (r) => r.emoji === emoji && r.actors.some((a) => a.id === me?.id),
                  );
                  return (
                    <button
                      key={emoji}
                      type="button"
                      aria-label={tr('反应 {emoji}', { emoji })}
                      onClick={() => {
                        toggle.mutate({ message, emoji, mine: mine2 });
                        close();
                      }}
                      className={cn(
                        'press grid size-8 cursor-pointer place-items-center rounded-sm text-h3 hover:bg-subtle',
                        mine2 && 'bg-accent-soft',
                      )}
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>
            )}
          </Popover>
        )}
        <Menu
          label={tr('更多操作')}
          align="end"
          trigger={
            <button type="button" aria-label={tr('更多操作')} className={btn}>
              <MoreHorizontal size={15} strokeWidth={1.75} aria-hidden />
            </button>
          }
        >
          {!readOnly && (
            <>
              <MenuItem onSelect={() => cite('agent')}>
                {message.outputs.length ? tr('分析这份材料') : tr('引用选段问 AI')}
              </MenuItem>
              {!privateSession && (
                <MenuItem onSelect={() => cite('team')}>{tr('和组员讨论')}</MenuItem>
              )}
              {!privateSession && (
                <MenuItem
                  onSelect={() =>
                    navigate(`/p/${projectId}/reports`, {
                      state: {
                        meetingSource: {
                          kind: 'message',
                          id: message.id,
                          href: goToRefPath(projectId, message.id),
                          title: (message.body || message.outputs[0]?.title || tr('消息')).slice(
                            0,
                            64,
                          ),
                          revision: message.createdAt,
                        },
                      },
                    })
                  }
                >
                  {tr('用于组会草稿')}
                </MenuItem>
              )}
            </>
          )}
          {!privateSession && (
            <MenuItem
              onSelect={() => {
                void copyText(absoluteUrl(goToRefPath(projectId, message.id))).then((ok) =>
                  ok
                    ? toast({ title: tr('已复制'), description: tr('课题成员可以打开原文。') })
                    : toast.error(tr('复制失败')),
                );
              }}
            >
              {tr('复制链接（课题成员可见）')}
            </MenuItem>
          )}
          <MenuItem
            icon={<Copy strokeWidth={1.75} />}
            onSelect={() => {
              void copyText(message.body).then((ok) =>
                ok ? toast({ title: tr('已复制') }) : toast.error(tr('复制失败')),
              );
            }}
          >
            {tr('复制文字')}
          </MenuItem>
          {mine && message.kind === 'text' && (
            <>
              <MenuItem icon={<Pencil strokeWidth={1.75} />} onSelect={() => setEditing(true)}>
                {tr('编辑')}
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 strokeWidth={1.75} />}
                onSelect={() => setConfirmDelete(true)}
              >
                {tr('删除')}
              </MenuItem>
            </>
          )}
        </Menu>
      </div>
      {editing && (
        <EditDialog
          projectId={projectId}
          message={message}
          open={editing}
          onOpenChange={setEditing}
        />
      )}
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={tr('删除这条消息？')}
        description={tr('删除后所有人都看不到它，协调者也不会再读到。')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {tr('取消')}
            </Button>
            <Button
              variant="danger"
              loading={del.isPending}
              onClick={() =>
                del.mutate(message, {
                  onSuccess: () => setConfirmDelete(false),
                  onError: (e) => toast.error(tr('没能删除'), e.message),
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

/**
 * 排队中的消息（成员在 agent 工作时选了「排队」）：等这一轮做完再处理。
 * 发消息的本人可以改成插话（下一步就看到）或撤回（agent 永远看不到）。
 */
function QueuedActions({
  projectId,
  message,
  mine,
  pending,
}: {
  projectId: string;
  message: Message;
  mine: boolean;
  pending: boolean;
}) {
  const steer = useSteerQueued(projectId);
  const withdraw = useWithdrawQueued(projectId);
  const busy = steer.isPending || withdraw.isPending;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      <Badge tone="warning" dot title={tr('agent 这一轮做完后再处理这条消息')}>
        {tr('排队中')}
      </Badge>
      {mine && !pending && (
        <>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            loading={steer.isPending}
            className="max-md:min-h-11"
            onClick={() =>
              steer.mutate(message, {
                onSuccess: () =>
                  toast({ tone: 'success', title: tr('已改成插话，agent 下一步就会看到') }),
                onError: (e) => toast.error(tr('没能改成插话'), e.message),
              })
            }
          >
            {tr('改成插话')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            loading={withdraw.isPending}
            className="max-md:min-h-11"
            onClick={() =>
              withdraw.mutate(message, {
                onSuccess: () =>
                  toast({ tone: 'success', title: tr('已撤回，agent 不会看到这条消息') }),
                onError: (e) => toast.error(tr('没能撤回'), e.message),
              })
            }
          >
            {tr('撤回')}
          </Button>
        </>
      )}
    </div>
  );
}

/**
 * 一条消息（STYLE §6 Message）：头像 + 名字 + 时间 + markdown 正文；旁聊带 warning 竖条；
 * decision / forward / activity 各有专门的卡片；悬停出现反应与更多操作。
 */
export const MessageItem = memo(function MessageItem({
  projectId,
  message,
  me,
  compact,
  thread,
  threadHref,
  threadActivity,
  threadAgent,
  readOnly,
  animateIn,
  onQuote,
  onShare,
}: MessageItemProps) {
  const { variants } = useMotionPreset();
  const coordinatorId = useCoordinator(projectId)?.id;
  // 头像颜色以成员资料为准（和侧栏、设置一致）；消息 meta 里的只作兜底
  const memberColor = useMembers(projectId).data?.find((mb) => mb.user.id === message.author.id)
    ?.user.avatarColor;
  const kind = authorKind(message, coordinatorId);
  // 协调者统一显示为「协调者」（后端的 agent 名可能是产品名）
  const authorName = kind === 'coordinator' ? tr('协调者') : trServer(message.author.name);
  const pending = message.id.startsWith('tmp_');
  const own =
    message.author.kind === 'user' && message.author.id === me?.id && message.kind === 'text';
  const isAgent = kind !== 'user';
  /** 外部 agent 用 API 令牌发的消息会在 meta.viaToken 里留痕（API.md §2.22） */
  const viaToken = message.meta.viaToken as { name?: string } | undefined;
  const bubbleRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  // 触屏长按出操作条（桌面靠悬停）；点到这条消息以外的地方就收起
  const [touchActions, setTouchActions] = useState(false);
  const longPress = useLongPress<HTMLElement>(
    () => setTouchActions(true),
    (target) => target instanceof Element && target.closest('[data-msg-actions]') !== null,
  );
  useEffect(() => {
    if (!touchActions) return;
    const dismiss = (e: Event) => {
      if (!articleRef.current?.contains(e.target as Node)) setTouchActions(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [touchActions]);
  // 刚结束流式输出的 agent 回复：草稿原地换成正式消息，不再播一次入场
  const [handoff] = useState(
    () =>
      animateIn === true &&
      message.author.kind === 'agent' &&
      message.author.id !== null &&
      draftJustEnded(message.author.id),
  );
  const avatarRef = useRef<HTMLDivElement>(null);
  // 自己刚发出的这条：输入框里的字正飞过来（lib/send-flight.ts），由飞行落地，不再播普通入场
  const [flying] = useState(
    () => own && pending && animateIn === true && hasPendingFlight(message.body),
  );
  useLayoutEffect(() => {
    if (!flying) return;
    const bubble = bubbleRef.current;
    const launch = claimFlight(message.body);
    if (!bubble || !launch) return;
    bubble.style.visibility = 'hidden';
    landFlight(launch, bubble, headRef.current, avatarRef.current);
    // 只在挂载时认领一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (message.kind === 'activity') {
    return (
      <motion.div
        variants={variants.fadeIn}
        initial={animateIn ? 'hidden' : false}
        animate="visible"
        className="my-3 flex items-center gap-3 text-caption font-normal text-fg-subtle"
      >
        <span className="h-px flex-1 bg-line" />
        <span className="max-w-[80%] text-center text-pretty">
          <span className="font-medium text-fg-muted">{trServer(message.author.name)}</span>{' '}
          {trServer(message.body)}
          <span aria-hidden> · </span>
          <RelativeTime iso={message.createdAt} />
        </span>
        <span className="h-px flex-1 bg-line" />
      </motion.div>
    );
  }

  let body: ReactNode;
  if (message.kind === 'decision')
    body = <DecisionBody projectId={projectId} message={message} readOnly={readOnly} />;
  else if (message.kind === 'forward')
    body = <ForwardCard projectId={projectId} message={message} me={me} />;
  else if (message.kind === 'widget' && readTidy(message.meta))
    body = (
      <TidyCard
        projectId={projectId}
        messageId={message.id}
        proposal={readTidy(message.meta)!}
        readOnly={readOnly}
      />
    );
  else if (message.kind === 'widget' && readScholarFunnel(message.meta))
    body = (
      <ScholarFunnelCard
        projectId={projectId}
        funnel={readScholarFunnel(message.meta)!}
        createdAt={message.createdAt}
      />
    );
  else if (message.author.kind === 'agent' && !message.meta?.agentStopped)
    // agent 回复里的 [[简称]](目标) 与 [citekey, p.4 ¶2] 渲染成可点的编号引用
    body = <CitedMarkdown projectId={projectId}>{message.body}</CitedMarkdown>;
  else
    body = (
      <Markdown>
        {message.author.kind === 'system' || message.meta?.agentStopped
          ? trServer(message.body)
          : message.body}
      </Markdown>
    );

  return (
    <motion.article
      variants={variants.messageIn}
      initial={animateIn && !flying && !handoff ? 'hidden' : false}
      animate="visible"
      ref={articleRef}
      data-actions={touchActions && !pending ? '' : undefined}
      {...longPress}
      id={message.id}
      aria-label={tr('{authorName} 的消息', { authorName })}
      className={cn(
        'group/msg relative -mx-2 flex scroll-mt-20 gap-3 rounded-lg px-2 transition-colors duration-(--dur-fast)',
        compact ? 'py-0.5' : 'pt-3 pb-0.5',
        own && 'ml-auto max-w-[90%] flex-row-reverse',
        'hover:bg-subtle/60',
        // 站内引用跳过来时短暂高亮（lib/message-link.ts flashElement 设置 data-flash）
        'data-flash:bg-accent-soft/70 data-flash:ring-1 data-flash:ring-accent/40',
        // 飞过来的那条不再变灰：落地后从 60% 跳回 100% 会闪一下，「发送中…」字样已经说明状态
        pending && !flying && 'opacity-60',
      )}
    >
      <div ref={avatarRef} className="w-8 shrink-0">
        {!compact && (
          <Avatar
            name={authorName}
            kind={kind}
            size={32}
            color={memberColor ?? (message.meta.avatarColor as number | undefined)}
            userId={message.author.kind === 'user' ? message.author.id : undefined}
          />
        )}
      </div>
      <div
        ref={bubbleRef}
        className={cn('min-w-0 flex-1 pb-1', own && 'rounded-xl bg-accent-soft/50 px-3 py-2')}
      >
        {!compact && (
          <div ref={headRef} className="mb-0.5 flex flex-wrap items-baseline gap-x-2">
            <span
              className={cn('text-body font-semibold', isAgent ? 'text-agent-text' : 'text-fg')}
            >
              {authorName}
            </span>
            <RelativeTime
              iso={message.createdAt}
              className="text-caption font-normal text-fg-subtle"
            />
            {message.editedAt && (
              <span className="text-caption font-normal text-fg-subtle">{tr('已编辑')}</span>
            )}
            {/* 外部 agent 用 API 令牌发的消息：标出来，方便事后辨认与清理（API.md §2.22） */}
            {viaToken && (
              <span
                className="inline-flex items-center gap-1 text-caption font-normal text-fg-subtle"
                title={tr('这条消息是外部 agent 用 API 令牌以本人身份发出的')}
              >
                <KeyRound size={12} strokeWidth={1.75} aria-hidden />
                {tr('来自令牌')}
                {viaToken.name ? tr('「{name}」', { name: viaToken.name }) : ''}
              </span>
            )}
            {pending && (
              <span className="text-caption font-normal text-fg-subtle">{tr('发送中…')}</span>
            )}
          </div>
        )}
        {body}
        {message.meta.queued === true && message.author.kind === 'user' && (
          <QueuedActions
            projectId={projectId}
            message={message}
            mine={own && !readOnly}
            pending={pending}
          />
        )}
        <MessageOutputs
          projectId={projectId}
          outputs={message.outputs}
          shared={!onShare && !readOnly}
          threadId={message.rootOfThreadId ?? message.threadId}
        />
        {message.author.kind === 'agent' && (
          <DeliverySourceLinks projectId={projectId} sources={message.meta.deliverySources} />
        )}
        {onShare && !pending && !readOnly && (
          <button
            type="button"
            className="min-h-9 text-caption text-accent-text hover:underline max-md:min-h-11"
            onClick={(e) => {
              const sel = window.getSelection();
              const article = e.currentTarget.closest('article');
              const text =
                sel && article?.contains(sel.anchorNode) && article.contains(sel.focusNode)
                  ? sel.toString()
                  : '';
              onShare(message, text && message.body.includes(text) ? text : message.body);
            }}
          >
            {tr('分享这条消息')}
          </button>
        )}
        <Reactions projectId={projectId} message={message} me={me} readOnly={readOnly} />
        {thread && threadHref && (
          <div>
            <ThreadInlineCard
              thread={thread}
              href={threadHref}
              activity={threadActivity}
              agent={threadAgent}
            />
            {thread.recentDeliveries?.length ? (
              // 只有一次结果时占满整行；两次以上才在宽屏并排，避免右边空出半块
              <div
                className={cn(
                  'mt-2 grid gap-2',
                  thread.recentDeliveries.length > 1 && 'sm:grid-cols-2',
                )}
              >
                {thread.recentDeliveries.map((d) => (
                  <section key={d.messageId} className="min-w-0 rounded-md border border-line p-2">
                    <Link
                      className="text-caption text-accent-text"
                      to={goToRefPath(projectId, d.messageId)}
                    >
                      {tr('查看这次结果')} · <RelativeTime iso={d.createdAt} />
                    </Link>
                    {/* 摘要是 agent 回复的 Markdown：[标题](#doc_…) 要渲染成可点的链接，不能露原文 */}
                    <Markdown size="compact" className="my-1 break-words">
                      {d.body}
                    </Markdown>
                    <DeliverySourceLinks projectId={projectId} sources={d.sources} />
                    <MessageOutputs
                      projectId={projectId}
                      outputs={d.outputs}
                      shared={!onShare && !readOnly}
                      threadId={message.rootOfThreadId ?? message.threadId}
                    />
                  </section>
                ))}
              </div>
            ) : null}
            {!readOnly && (
              <ThreadRunActions
                projectId={projectId}
                agent={threadAgent ?? null}
                href={threadHref}
                thread={thread}
              />
            )}
          </div>
        )}
        {!pending && (
          <HoverActions
            projectId={projectId}
            message={message}
            me={me}
            readOnly={readOnly}
            privateSession={Boolean(onShare)}
            onQuote={onQuote}
          />
        )}
      </div>
    </motion.article>
  );
});
