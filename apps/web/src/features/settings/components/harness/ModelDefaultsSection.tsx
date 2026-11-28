import { useId, useState } from 'react';
import { Bot, MessagesSquare } from 'lucide-react';
import type { ModelCatalog, ProjectAgentSettings } from '@srh/shared';
import { Card, Select, toast } from '@/components/ui';
import { useModelCatalog, useUpdateAgentSettings } from '@/lib/harness';
import { useProject } from '@/lib/project';
import { errorMessage } from '../../lib';
import { ErrorCard, InlineError, ReadOnlyNote, SectionSkeleton, SettingsCard } from '../parts';
import {
  defaultsPatch,
  effortOptions,
  modelOptions,
  ROLE_KEYS,
  type DefaultsRole,
} from './model-defaults';
import { useHarnessPerm } from './perm';
import { tr } from '@/lib/i18n';

const ROLES: { role: DefaultsRole; title: string; hint: string; icon: typeof Bot }[] = [
  {
    role: 'coordinator',
    title: tr('协调者默认模型'),
    hint: tr('协作台里的协调者用这个模型。'),
    icon: Bot,
  },
  {
    role: 'thread',
    title: tr('新线程默认模型'),
    hint: tr('协调者开的项目线程从这个模型起步；个人会话不受影响。'),
    icon: MessagesSquare,
  },
];

function RoleRow({
  role,
  title,
  hint,
  icon: Icon,
  catalog,
  settings,
  disabled,
  saving,
  onChange,
}: (typeof ROLES)[number] & {
  catalog: ModelCatalog;
  settings: ProjectAgentSettings;
  disabled: boolean;
  saving: boolean;
  onChange: (patch: ProjectAgentSettings) => void;
}) {
  const id = useId();
  const keys = ROLE_KEYS[role];
  const model = settings[keys.model] ?? '';
  const effort = settings[keys.effort] ?? '';
  const efforts = effortOptions(catalog, model || null);
  return (
    <div className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 md:flex-row md:items-start md:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Icon size={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-fg-subtle" />
        <div className="min-w-0">
          <p className="text-body font-medium text-fg">{title}</p>
          <p className="text-caption font-normal text-pretty text-fg-muted">{hint}</p>
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem] md:w-96">
        <label htmlFor={`${id}-model`} className="sr-only">
          {tr('{title}：模型', { title })}
        </label>
        <Select
          id={`${id}-model`}
          value={model}
          disabled={disabled || saving}
          options={modelOptions(catalog)}
          onChange={(e) =>
            onChange(defaultsPatch(catalog, settings, role, { model: e.target.value }))
          }
          className="max-md:min-h-11"
        />
        <label htmlFor={`${id}-effort`} className="sr-only">
          {tr('{title}：推理强度', { title })}
        </label>
        <Select
          id={`${id}-effort`}
          value={efforts.some((o) => o.value === effort) ? effort : ''}
          disabled={disabled || saving || efforts.length <= 1}
          options={efforts}
          onChange={(e) =>
            onChange(defaultsPatch(catalog, settings, role, { effort: e.target.value }))
          }
          className="max-md:min-h-11"
        />
      </div>
    </div>
  );
}

/**
 * 设置 → 模型 → 协作台默认：协调者与新线程的默认模型 / 推理强度（存在 projects.settings）。
 * 负责人和导师能改，其他人只读。没在输入框里单独选过模型的会话会跟着默认走（下一次调用起）。
 */
export function ModelDefaultsSection({ pid }: { pid: string }) {
  const catalog = useModelCatalog(pid);
  const project = useProject(pid);
  const perm = useHarnessPerm(pid);
  const update = useUpdateAgentSettings(pid);
  // 保存失败时保留选择，供重试
  const [failed, setFailed] = useState<ProjectAgentSettings | null>(null);
  const saved = project.data?.agentSettings ?? {};
  const settings: ProjectAgentSettings = failed ? { ...saved, ...failed } : saved;

  const save = (patch: ProjectAgentSettings) => {
    setFailed(null);
    update.mutate(patch, {
      onSuccess: () => toast.success(tr('已保存协作台默认')),
      onError: () => setFailed(patch),
    });
  };

  let body;
  if (catalog.isPending || project.isPending) body = <SectionSkeleton rows={2} />;
  else if (catalog.isError)
    body = <ErrorCard error={catalog.error} onRetry={() => void catalog.refetch()} />;
  else if (project.isError)
    body = <ErrorCard error={project.error} onRetry={() => void project.refetch()} />;
  else
    body = (
      <Card className="flex flex-col divide-y divide-line">
        {ROLES.map((r) => (
          <RoleRow
            key={r.role}
            {...r}
            catalog={catalog.data}
            settings={settings}
            disabled={!perm.manage}
            saving={update.isPending}
            onChange={save}
          />
        ))}
      </Card>
    );

  return (
    <div className="flex flex-col gap-4">
      <SettingsCard
        title={tr('协作台默认')}
        description={tr(
          '协调者和新线程默认用的模型。成员在输入框里单独选过模型的会话保持自己的选择，选「回到课题默认」后重新跟随。',
        )}
        actions={!perm.manage ? <ReadOnlyNote /> : undefined}
      />
      {body}
      {/* 固定的提示位：保存中 / 失败不让布局跳动 */}
      <div className="flex min-h-5 items-center gap-2" aria-live="polite">
        {failed && update.error && (
          <InlineError>
            {tr('没保存成功：{error}', { error: errorMessage(update.error) })}{' '}
            <button
              type="button"
              className="cursor-pointer font-medium underline"
              onClick={() => save(failed)}
            >
              {tr('重试')}
            </button>
          </InlineError>
        )}
      </div>
    </div>
  );
}
