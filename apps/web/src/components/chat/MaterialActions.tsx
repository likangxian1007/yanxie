import { useState } from 'react';
import { useNavigate } from 'react-router';
import { MoreHorizontal } from 'lucide-react';
import { api } from '@/lib/api';
import { appendFileToDraft } from './conversation-attachments';
import type { FileObject, ReportMaterial } from '@srh/shared';
import { Button, Menu, MenuItem, toast } from '@/components/ui';
import { useMeUser } from '@/lib/session';
import { tr } from '@/lib/i18n';
import { RESULTS_VISIBLE } from '@/features/results/visibility';
import { appendAgentDraft } from './conversation-drafts';

interface Props {
  pid: string;
  title: string;
  href: string;
  revision: string;
  resourceId: string;
  threadId?: string | null;
  scopeId?: string;
  inMenu?: boolean;
  pinVersion?: () => Promise<{ href: string; revision: string }>;
  reportSource?: ReportMaterial['kind'];
  onDone?: () => void;
}

export function MaterialActions({
  pid,
  title,
  href,
  revision,
  resourceId,
  threadId = null,
  scopeId,
  inMenu,
  pinVersion,
  reportSource,
  onDone,
}: Props) {
  const me = useMeUser();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const prepare = async (channel: 'agent' | 'team') => {
    const selection = window.getSelection();
    const area = scopeId ? document.getElementById(scopeId) : null;
    const quote =
      selection && area?.contains(selection.anchorNode) && area.contains(selection.focusNode)
        ? selection.toString().trim().slice(0, 5000)
        : '';
    setBusy(true);
    try {
      let origin = pinVersion ? await pinVersion() : { href, revision };
      let sourceId = resourceId;
      if (reportSource === 'file') {
        const file = await api.post<FileObject>(`/projects/${pid}/files/${resourceId}/attachment`, {
          scope: 'project',
        });
        if (!appendFileToDraft(me?.id, pid, threadId, channel, file)) {
          toast.error(tr('每条消息最多添加 20 个附件。'));
          return;
        }
        sourceId = file.id;
        origin = { href: `/api/v1/projects/${pid}/files/${file.id}`, revision: file.id };
      }
      const reference = `[${title.replace(/[[\]\\]/gu, '\\$&')}](${origin.href})\n#${sourceId} · ${origin.revision}`;
      appendAgentDraft(
        pid,
        threadId,
        me?.id,
        [
          reference,
          quote &&
            quote
              .split('\n')
              .map((l) => '> ' + l)
              .join('\n'),
        ]
          .filter(Boolean)
          .join('\n\n'),
        channel,
      );
      const path = threadId ? `/p/${pid}/threads/${threadId}` : `/p/${pid}`;
      onDone?.();
      void navigate(channel === 'team' ? `${path}?discussion=${threadId ?? 'project'}` : path);
    } catch (error) {
      toast.error(tr('没能准备材料'), error instanceof Error ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };
  const meeting = () => {
    onDone?.();
    void navigate(`/p/${pid}/reports`, {
      state: { meetingSource: { kind: reportSource, id: resourceId, title, href, revision } },
    });
  };
  const actions = [
    { label: tr('分析这份材料'), run: () => void prepare('agent') },
    { label: tr('和组员讨论'), run: () => void prepare('team') },
    ...(reportSource ? [{ label: tr('用于组会草稿'), run: meeting }] : []),
    // 研究成果卡：带着这份文件去「成果」页打开发布对话框（feat/research-results）；没有写权限时那边不打开
    ...(RESULTS_VISIBLE && reportSource === 'file'
      ? [
          {
            label: tr('发布为成果'),
            run: () => {
              onDone?.();
              void navigate(
                `/p/${pid}/results?publishFile=${encodeURIComponent(resourceId)}${threadId ? `&from=${encodeURIComponent(threadId)}` : ''}`,
              );
            },
          },
        ]
      : []),
  ];
  return inMenu ? (
    <>
      {actions.map((a) => (
        <MenuItem key={a.label} disabled={busy} onSelect={a.run}>
          {a.label}
        </MenuItem>
      ))}
    </>
  ) : (
    <div className="flex flex-wrap items-center gap-1">
      {actions.map((a) => (
        <Button
          key={a.label}
          size="sm"
          variant="ghost"
          disabled={busy}
          onMouseDown={(e) => e.preventDefault()}
          onClick={a.run}
        >
          {a.label}
        </Button>
      ))}
    </div>
  );
}

export function FileMaterialMenu({
  pid,
  title,
  resourceId,
  threadId,
}: Pick<Props, 'pid' | 'title' | 'resourceId' | 'threadId'>) {
  const label = tr('使用文件 {title}', { title });
  return (
    <Menu
      label={label}
      align="end"
      trigger={
        <button
          type="button"
          aria-label={label}
          title={label}
          className="inline-grid size-8 shrink-0 place-items-center rounded text-fg-subtle hover:bg-subtle max-md:size-11"
        >
          <MoreHorizontal size={16} aria-hidden />
        </button>
      }
    >
      <MaterialActions
        inMenu
        pid={pid}
        title={title}
        href={`/api/v1/projects/${pid}/files/${resourceId}`}
        revision={resourceId}
        resourceId={resourceId}
        threadId={threadId ?? null}
        reportSource="file"
      />
    </Menu>
  );
}
