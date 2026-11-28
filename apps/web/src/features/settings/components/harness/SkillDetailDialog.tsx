import { Check, Copy, CopyPlus, Pencil } from 'lucide-react';
import { useState } from 'react';
import type { Skill, SkillExample } from '@srh/shared';
import { Badge, Button, Dialog, Markdown, Skeleton } from '@/components/ui';
import { copyText } from '@/lib/clipboard';
import { useSkillDetail } from '@/lib/harness';
import { tr } from '@/lib/i18n';
import {
  CATEGORY_LABEL,
  DISCIPLINE_LABEL,
  STAGE_LABEL,
  groupLabel,
  skillName,
  skillSummary,
} from '@/features/harness/skill-taxonomy';
import { SkillIcon } from '@/features/harness/components/SkillIcon';
import { ErrorCard } from '../parts';
import { SCOPE_LABEL } from './perm';

export interface SkillDetailDialogProps {
  pid: string;
  /** 列表里那一项（内置 skill 不带正文，打开时再取详情） */
  skill: Skill | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 存为组内方法；没有写权限时不传 */
  onFork?: ((skill: Skill) => void) | undefined;
  forkLabel?: string;
  forking?: boolean;
  /** 可编辑的组内方法 */
  onEdit?: ((skill: Skill) => void) | undefined;
}

/** Skill 详情：用途、适用学科与阶段、全部使用案例、完整流程；可存为组内方法。 */
export function SkillDetailDialog({
  pid,
  skill,
  open,
  onOpenChange,
  onFork,
  forkLabel,
  forking,
  onEdit,
}: SkillDetailDialogProps) {
  const detail = useSkillDetail(pid, open && skill?.bodyOmitted ? skill.id : null);
  const full = skill?.bodyOmitted ? detail.data : skill;
  if (!skill) return null;
  const meta = (full ?? skill).meta;
  const examples = full?.meta?.examples ?? skill.meta?.examples ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={skillName(skill)}
      description={skillSummary(skill)}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {tr('关闭')}
          </Button>
          {onEdit && (
            <Button
              variant="secondary"
              leftIcon={<Pencil strokeWidth={1.75} aria-hidden />}
              onClick={() => onEdit(full ?? skill)}
            >
              {tr('编辑')}
            </Button>
          )}
          {onFork && (
            <Button
              variant="primary"
              loading={forking}
              disabled={!full}
              leftIcon={<CopyPlus strokeWidth={1.75} aria-hidden />}
              onClick={() => full && onFork(full)}
            >
              {forkLabel ?? tr('存为组内方法')}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-1.5">
          <SkillIcon skill={skill} size="sm" className="me-0.5" />
          <code className="font-mono text-small text-fg">/{skill.slug}</code>
          <Badge>v{skill.version ?? 1}</Badge>
          {skill.scope !== 'builtin' && <Badge tone="accent">{SCOPE_LABEL[skill.scope]}</Badge>}
          {meta?.category && <Badge>{CATEGORY_LABEL[meta.category]}</Badge>}
          {meta?.group && <Badge>{groupLabel(meta.group)}</Badge>}
          {meta?.disciplines
            .filter((d) => !meta.category || DISCIPLINE_LABEL[d] !== CATEGORY_LABEL[meta.category])
            .map((d) => (
              <Badge key={d}>{DISCIPLINE_LABEL[d]}</Badge>
            ))}
          <span className="text-caption text-fg-subtle tabular-nums sm:ml-auto">
            {tr('本课题用过 {count} 次', { count: skill.usageCount ?? 0 })}
          </span>
        </div>

        {meta && meta.stages.length > 0 && (
          <p className="text-small text-fg-muted">
            {tr('适用阶段：')}
            {meta.stages.map((s) => STAGE_LABEL[s]).join(tr('、'))}
          </p>
        )}
        {skill.origin && (
          <p className="text-small text-fg-muted">
            {tr('复制自「{name}」v{version}', {
              name: skill.origin.name,
              version: skill.origin.version,
            })}
          </p>
        )}

        {examples.length > 0 && (
          <section aria-label={tr('使用案例')} className="flex flex-col gap-2">
            <h3 className="text-h3 text-fg">{tr('使用案例')}</h3>
            <p className="text-small text-fg-muted">
              {tr('把【】里的内容换成你的课题，在输入框里发出去即可。')}
            </p>
            {examples.map((ex) => (
              <ExampleBlock key={ex.title} example={ex} />
            ))}
          </section>
        )}

        <section aria-label={tr('流程')} className="flex flex-col gap-2">
          <h3 className="text-h3 text-fg">{tr('流程')}</h3>
          {skill.bodyOmitted && detail.isPending ? (
            <div className="flex flex-col gap-2" aria-label={tr('正在加载')}>
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          ) : skill.bodyOmitted && detail.isError ? (
            <ErrorCard error={detail.error} onRetry={() => void detail.refetch()} />
          ) : full?.body ? (
            <div className="rounded-lg border border-line px-4 py-3">
              <Markdown size="compact">{full.body}</Markdown>
            </div>
          ) : (
            <p className="text-small text-fg-subtle">{tr('（正文为空）')}</p>
          )}
        </section>

        {(full ?? skill).credit && (
          <p className="text-caption text-fg-subtle">{(full ?? skill).credit}</p>
        )}
      </div>
    </Dialog>
  );
}

function ExampleBlock({ example }: { example: SkillExample }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <div className="flex items-start gap-3 border-b border-line bg-subtle px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-small font-medium text-fg">{example.title}</div>
          <p className="mt-1 font-mono text-small break-words whitespace-pre-wrap text-fg-muted">
            {example.prompt}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0"
          leftIcon={
            copied ? (
              <Check strokeWidth={1.75} aria-hidden />
            ) : (
              <Copy strokeWidth={1.75} aria-hidden />
            )
          }
          onClick={() => {
            void copyText(example.prompt).then((ok) => {
              if (!ok) return;
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? tr('已复制') : tr('复制指令')}
        </Button>
      </div>
      <div className="px-4 py-3">
        <div className="mb-1 text-caption text-fg-subtle">{tr('产出')}</div>
        <Markdown size="compact">{example.output}</Markdown>
      </div>
    </div>
  );
}
