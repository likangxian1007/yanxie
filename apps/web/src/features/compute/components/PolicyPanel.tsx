import { useId, useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Badge, Button, Input, Skeleton, Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { privacyLabel, privacyTone } from '../format';
import { useUpdatePolicy } from '../queries';
import type { ComputePolicyView, ComputePrivacy } from '../types';

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <div id={id} className="text-small font-medium text-fg">
          {label}
        </div>
        <p className="mt-0.5 text-caption text-fg-muted">{hint}</p>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        label={label}
        disabled={disabled}
        className="mt-0.5"
      />
    </div>
  );
}

const PRIVACY_RULES: { p: ComputePrivacy; where: () => string }[] = [
  { p: 'local-only', where: () => tr('只在你自己的电脑上算') },
  { p: 'private', where: () => tr('端 + 学校 / 租用 GPU，不上公有云') },
  { p: 'cloud-ok', where: () => tr('任意一层，先脱敏再发云端') },
];

function Budget({
  policy,
  onSave,
  saving,
}: {
  policy: ComputePolicyView;
  onSave: (v: number | null) => void;
  saving: boolean;
}) {
  const [draft, setDraft] = useState(
    policy.maxCloudSpendPerDay == null ? '' : String(policy.maxCloudSpendPerDay),
  );
  // 服务端值变了（别处改了）且本地没在编辑时跟上
  const server = policy.maxCloudSpendPerDay == null ? '' : String(policy.maxCloudSpendPerDay);
  const [base, setBase] = useState(server);
  // 渲染期间对齐（React 推荐的「随 props 调整 state」写法）
  if (server !== base) {
    if (draft === base) setDraft(server);
    setBase(server);
  }
  const trimmed = draft.trim();
  const value = trimmed === '' ? null : Number(trimmed);
  const invalid = value != null && (!Number.isFinite(value) || value < 0 || value > 10_000);
  const dirty = trimmed !== server;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!invalid && dirty) onSave(value);
  };
  const cap = policy.maxCloudSpendPerDay;
  const used = cap ? Math.min(1, policy.cloudSpentToday / cap) : 0;
  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor="compute-budget" className="block text-small font-medium text-fg">
        {tr('每日云端预算')}
      </label>
      <div className="flex items-start gap-2">
        <Input
          id="compute-budget"
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={tr('不限')}
          leading={<span className="text-small text-fg-subtle">$</span>}
          trailing={<span className="text-caption text-fg-subtle">{tr('/ 天')}</span>}
          error={invalid ? tr('请输入 0–10000 之间的金额，留空表示不限。') : undefined}
          wrapperClassName="flex-1"
        />
        <Button type="submit" disabled={!dirty || invalid || saving}>
          {saving ? tr('保存中…') : tr('保存')}
        </Button>
      </div>
      <div className="flex items-center justify-between text-caption text-fg-subtle tabular-nums">
        <span>{tr('今天已用（估算）')}</span>
        <span>
          <span className="text-fg">${policy.cloudSpentToday.toFixed(2)}</span>
          {cap != null && ` / $${cap.toFixed(2)}`}
        </span>
      </div>
      {cap != null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={cn(
              'h-full w-full origin-left rounded-full transition-transform duration-(--dur-slow) motion-reduce:transition-none',
              used >= 1 ? 'bg-danger' : used > 0.8 ? 'bg-warning' : 'bg-accent',
            )}
            style={{ transform: `scaleX(${used})` }}
          />
        </div>
      )}
      <p className="text-caption text-fg-subtle">
        {tr('超出后当天的「自动」任务只走本地和私域算力。')}
      </p>
    </form>
  );
}

export function PolicyPanel({ policy }: { policy: ComputePolicyView | undefined }) {
  const m = useUpdatePolicy();
  const save = (patch: Partial<ComputePolicyView>) => {
    if (!policy) return;
    m.mutate({
      preferLocal: patch.preferLocal ?? policy.preferLocal,
      allowCloudFallback: patch.allowCloudFallback ?? policy.allowCloudFallback,
      maxCloudSpendPerDay:
        'maxCloudSpendPerDay' in patch ? patch.maxCloudSpendPerDay : policy.maxCloudSpendPerDay,
    });
  };
  return (
    <section aria-labelledby="compute-policy" className="min-w-0">
      <h2 id="compute-policy" className="mb-2 text-h3 text-fg">
        {tr('调度策略')}
      </h2>
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4">
        {!policy ? (
          <div className="space-y-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-16" />
          </div>
        ) : (
          <>
            <ToggleRow
              label={tr('本地优先')}
              hint={tr('「自动」类任务先交给你自己的节点（端、边），忙或离线时再考虑云端。')}
              checked={policy.preferLocal}
              onChange={(v) => save({ preferLocal: v })}
            />
            <ToggleRow
              label={tr('允许回退云端')}
              hint={tr('本地算力都不可用时改用云端模型，避免任务失败。')}
              checked={policy.allowCloudFallback}
              onChange={(v) => save({ allowCloudFallback: v })}
            />
            <div className="border-t border-line pt-4">
              <Budget
                policy={policy}
                saving={m.isPending}
                onSave={(v) => save({ maxCloudSpendPerDay: v })}
              />
            </div>
            {m.error && <p className="text-caption text-danger">{(m.error as Error).message}</p>}
          </>
        )}
        <div className="space-y-2 border-t border-line pt-4">
          <div className="flex items-center gap-1.5 text-small font-medium text-fg">
            <ShieldCheck className="size-4 text-success" aria-hidden />
            {tr('隐私级别永远优先')}
          </div>
          <ul className="space-y-1.5">
            {PRIVACY_RULES.map((r) => (
              <li key={r.p} className="flex items-center gap-2 text-caption text-fg-muted">
                <Badge tone={privacyTone(r.p)} className="w-16 justify-center">
                  {privacyLabel(r.p)}
                </Badge>
                <span className="min-w-0">{r.where()}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
