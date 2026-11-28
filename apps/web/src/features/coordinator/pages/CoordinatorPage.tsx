import { useEffect, useMemo, useRef, useState } from 'react';
import { useReportMaterials } from '@/features/reports/api';
import { withBase } from '@/lib/base-path';
import { Link, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { toast } from '@/components/ui';
import { HarnessComposer } from '@/features/harness';
import {
  clearSubmittedDraft,
  restoreFailedDraft,
  useConversationDraft,
} from '@/components/chat/conversation-drafts';
import { FileMaterialMenu } from '@/components/chat/MaterialActions';
import { MessageFeed } from '@/components/chat/MessageFeed';
import { Page } from '@/components/layout/Page';
import { projectPath } from '@/components/layout/nav-items';
import { api } from '@/lib/api';
import { useSendMessage } from '@/lib/messages';
import {
  canWrite,
  isAgentBusy,
  useCoordinator,
  useMyRole,
  useProjectId,
  useThreads,
} from '@/lib/project';
import { useTypingReporter } from '@/lib/realtime';
import { useMeUser } from '@/lib/session';
import { AgentLiveActivity } from '@/features/threads/components/AgentLiveActivity';
import { TimelineEmpty } from '../components/TimelineEmpty';
import { tr } from '@/lib/i18n';

/** 协作台保留完整对话，线程由外壳的统一辅助面板承载。 */
export function CoordinatorPage() {
  const projectId = useProjectId();
  const me = useMeUser();
  const role = useMyRole(projectId);
  const writable = canWrite(role);
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useConversationDraft(projectId, null, me?.id);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const threads = useThreads(projectId, { kind: 'project' });
  const coordinator = useCoordinator(projectId);
  const recent = useReportMaterials(projectId);
  const send = useSendMessage(projectId, null, me);
  const onTyping = useTypingReporter(projectId);
  const stop = useMutation({
    mutationFn: (sid: string) => api.post(`/projects/${projectId}/agents/${sid}/stop`),
    onError: (e) => toast.error(tr('没能停止'), e.message),
  });

  // ?draft= 由“协调冲突”等入口带进来：放进输入框后从地址栏去掉
  useEffect(() => {
    const d = params.get('draft');
    if (d === null) return;
    setDraft(d);
    const next = new URLSearchParams(params);
    next.delete('draft');
    setParams(next, { replace: true });
    composerRef.current?.focus();
  }, [params, setParams, setDraft]);

  const threadsById = useMemo(
    () => new Map((threads.data ?? []).map((t) => [t.id, t])),
    [threads.data],
  );

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <Page width="feed" className="flex-1 pb-4">
        {/* 原来这里的「找资料 / 和组员讨论 / 问 AI」三个链接已并进辅助面板的标签栏（团队讨论是一个标签，
            「+」里能打开）；文献库在侧栏，问 AI 就是下面的输入框，不再重复。 */}
        {recent.data?.length ? (
          <section
            aria-label={tr('最近的材料和讨论')}
            className="mb-4 rounded-lg border border-line p-3"
          >
            <h2 className="mb-1 text-small font-semibold">{tr('最近的材料和讨论')}</h2>
            {recent.data.slice(0, 4).map((item) =>
              item.kind === 'file' ? (
                <div className="flex min-w-0 items-center justify-between gap-2" key={item.id}>
                  <a
                    href={withBase(item.href)}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate py-1 text-small text-accent-text"
                  >
                    {item.title}
                  </a>
                  {writable && (
                    <FileMaterialMenu pid={projectId} resourceId={item.id} title={item.title} />
                  )}
                </div>
              ) : (
                <Link
                  key={item.id}
                  to={item.href}
                  className="block truncate py-1 text-small text-accent-text"
                >
                  {item.title}
                </Link>
              ),
            )}
          </section>
        ) : null}
        <MessageFeed
          projectId={projectId}
          threadId={null}
          me={me}
          readOnly={!writable}
          threadsById={threadsById}
          threadHref={(t) => `${projectPath(projectId, '')}?thread=${encodeURIComponent(t.id)}`}
          empty={
            <TimelineEmpty
              onPick={(text) => {
                setDraft(text);
                composerRef.current?.focus();
              }}
            />
          }
        />
        <AgentLiveActivity
          projectId={projectId}
          threadId={null}
          agent={coordinator}
          sentAt={sentAt}
          writable={writable}
        />
      </Page>
      <HarnessComposer
        ref={composerRef}
        projectId={projectId}
        threadId={null}
        agent={coordinator}
        writable={writable}
        value={draft}
        onChange={setDraft}
        onTyping={onTyping}
        disabled={!writable}
        placeholder={writable ? tr('向协调者描述需求…') : tr('访客只能查看，不能发言')}
        onStop={
          writable && coordinator && isAgentBusy(coordinator)
            ? () => stop.mutate(coordinator.id)
            : undefined
        }
        sendDisabled={send.isPending}
        onSubmit={(m) => {
          const submitted = draft;
          // 先清空：输入框里的字直接飞成气泡（lib/send-flight.ts）；失败再放回去
          clearSubmittedDraft(projectId, null, me?.id, 'agent', submitted);
          send.mutate(m, {
            onSuccess: () => {
              if (m.agentVisible) setSentAt(Date.now());
            },
            onError: (e) => {
              restoreFailedDraft(projectId, null, me?.id, 'agent', submitted);
              toast.error(tr('消息没发出去'), e.message);
            },
          });
        }}
      />
    </div>
  );
}
