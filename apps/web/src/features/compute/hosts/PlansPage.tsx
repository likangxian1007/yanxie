import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Cloud,
  Cpu,
  Gauge,
  GraduationCap,
  HardDrive,
  MapPin,
  MemoryStick,
  Network,
  Plus,
  ShieldCheck,
  Wallet,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ComputeCatalog, ComputePlanOffer, ComputeProvider } from '@srh/shared';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Tabs,
  toast,
} from '@/components/ui';
import { ApiRequestError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { familyLabel, fmtMb, fmtUsd } from './format';
import { useCatalog, useRent } from './queries';
import { Meter, Stagger, SubHeader, itemVariants } from './ui';

/**
 * 可租规格（docs/compute.md §8）：Vultr 的 Intel 套餐（实时价格，小时价 = 月价 ÷ 672），
 * 按类型、地区、核数、内存筛选；租用前确认费用。并行科技待接入，学校算力走「我的服务器」。
 */

type Family = 'all' | ComputePlanOffer['family'];
type SortKey = 'price' | 'cpu' | 'ram';

const CPU_STEPS = [0, 2, 4, 8, 16];
const RAM_STEPS = [0, 4, 8, 16, 32];

function providerMeta(p: ComputeProvider) {
  switch (p.id) {
    case 'vultr':
      return {
        icon: Cloud,
        name: 'Vultr',
        desc: tr('按小时计费的 Intel 云主机，租用即开机，随时销毁'),
      };
    case 'paratera':
      return {
        icon: Building2,
        name: tr('并行科技'),
        desc: tr('超算与 GPU 算力（gecp.ai.paratera.com）'),
      };
    case 'school':
      return {
        icon: GraduationCap,
        name: tr('学校算力'),
        desc: tr('校内集群 / Slurm 登录节点，用 SSH 接入'),
      };
  }
}

function ProviderCard({ p }: { p: ComputeProvider }) {
  const m = providerMeta(p);
  const Icon = m.icon;
  const badge =
    p.status === 'available' ? (
      <Badge tone="success">{tr('可租用')}</Badge>
    ) : p.status === 'disabled' ? (
      <Badge tone="warning">{tr('未配置')}</Badge>
    ) : p.status === 'pending' ? (
      <Badge tone="neutral">{tr('待接入')}</Badge>
    ) : (
      <Badge tone="accent">{tr('SSH 接入')}</Badge>
    );
  return (
    <motion.div
      variants={itemVariants}
      className={cn(
        'flex min-w-0 items-start gap-3 rounded-xl border bg-surface p-4 shadow-xs',
        p.status === 'available' ? 'border-accent/40' : 'border-line',
      )}
    >
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-lg',
          p.status === 'available' ? 'bg-accent-soft text-accent-text' : 'bg-subtle text-fg-muted',
        )}
      >
        <Icon className="size-5" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-h3 text-fg">{m.name}</span>
          {badge}
        </div>
        <p className="mt-0.5 text-caption text-fg-muted">{m.desc}</p>
        {p.status !== 'available' && p.reason && (
          <p className="mt-1 text-caption text-fg-subtle">{trServer(p.reason)}</p>
        )}
        {p.status === 'ssh' && (
          <Link
            to="/compute/servers"
            className="mt-1.5 inline-flex items-center gap-1 text-caption text-accent-text hover:underline"
          >
            {tr('添加服务器')}
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        )}
      </div>
    </motion.div>
  );
}

function BudgetStrip({ c }: { c: ComputeCatalog }) {
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-2 text-small">
          <span className="flex items-center gap-1.5 text-fg-muted">
            <Wallet className="size-4" strokeWidth={1.75} aria-hidden />
            {tr('今日云端花费')}
          </span>
          <span className="text-fg tabular-nums">
            {fmtUsd(c.spentTodayUsd)} / {fmtUsd(c.budgetPerDayUsd, 2)}
          </span>
        </div>
        <div className="mt-2">
          <Meter value={c.spentTodayUsd} max={c.budgetPerDayUsd} label={tr('今日预算用量')} />
        </div>
      </div>
      <div className="flex items-center gap-4 text-small sm:border-l sm:border-line sm:pl-4">
        <span className="text-fg-muted">
          {tr('在租')}{' '}
          <span className="text-fg tabular-nums">
            {c.activeInstances} / {c.maxInstances}
          </span>
        </span>
        <span className="flex items-center gap-1 text-caption text-fg-subtle">
          <ShieldCheck className="size-3.5" aria-hidden />
          {tr('超出预算自动销毁')}
        </span>
      </div>
    </div>
  );
}

function Chips({
  label,
  steps,
  value,
  onChange,
  unit,
}: {
  label: string;
  steps: number[];
  value: number;
  onChange: (v: number) => void;
  unit: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 text-caption text-fg-subtle">{label}</span>
      <div className="flex flex-wrap gap-1">
        {steps.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={value === s}
            onClick={() => onChange(s)}
            className={cn(
              'h-7 rounded-full border px-2.5 text-caption transition-colors duration-(--dur-fast)',
              value === s
                ? 'border-accent bg-accent-soft text-accent-text'
                : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg',
            )}
          >
            {s === 0 ? tr('不限') : `≥ ${s} ${unit}`}
          </button>
        ))}
      </div>
    </div>
  );
}

function Spec({ icon: Icon, children }: { icon: typeof Cpu; children: React.ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-small text-fg-muted">
      <Icon className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.75} aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

function PlanCard({
  plan,
  cheapest,
  canRent,
  onRent,
}: {
  plan: ComputePlanOffer;
  cheapest: boolean;
  canRent: boolean;
  onRent: () => void;
}) {
  return (
    <motion.article
      layout
      variants={itemVariants}
      initial="hidden"
      animate="visible"
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.14 } }}
      whileHover={{ y: -2 }}
      transition={{ type: 'spring', stiffness: 260, damping: 30 }}
      aria-label={plan.id}
      className="group relative flex min-w-0 flex-col rounded-xl border border-line bg-surface p-4 shadow-xs transition-[border-color,box-shadow] duration-(--dur-base) hover:border-line-strong hover:shadow-md"
    >
      <div className="flex items-center gap-2">
        <Badge
          tone={plan.family === 'vc2' ? 'neutral' : plan.family === 'vhf' ? 'accent' : 'agent'}
        >
          {familyLabel(plan.family)}
        </Badge>
        {cheapest && <Badge tone="success">{tr('最省钱')}</Badge>}
        <span className="ml-auto truncate font-mono text-caption text-fg-subtle">{plan.id}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-display leading-none text-fg tabular-nums">{plan.vcpus}</span>
        <span className="text-small text-fg-muted">vCPU</span>
        <span className="mx-1 text-fg-subtle">·</span>
        <span className="text-h2 text-fg tabular-nums">{fmtMb(plan.ramMb)}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5">
        <Spec icon={Cpu}>{tr('Intel 处理器')}</Spec>
        <Spec icon={HardDrive}>{plan.diskGb ? `${plan.diskGb} GB SSD` : '—'}</Spec>
        <Spec icon={Network}>
          {plan.bandwidthGb ? tr('{n} GB 流量/月', { n: plan.bandwidthGb }) : '—'}
        </Spec>
        <Spec icon={MapPin}>{tr('{n} 个机房', { n: plan.locations.length })}</Spec>
      </div>
      <div className="mt-4 flex items-end justify-between gap-3 border-t border-line pt-3">
        <div className="min-w-0">
          <div className="text-h2 text-fg tabular-nums">
            {fmtUsd(plan.hourlyUsd, 4)}
            <span className="text-small text-fg-muted">{tr('/小时')}</span>
          </div>
          <div className="text-caption text-fg-subtle tabular-nums">
            {tr('约 {usd}/月', { usd: fmtUsd(plan.monthlyUsd, 0) })}
          </div>
        </div>
        <Button
          variant={canRent ? 'primary' : 'secondary'}
          size="sm"
          onClick={onRent}
          disabled={!canRent}
          rightIcon={<ArrowRight className="size-3.5" aria-hidden />}
        >
          {tr('租用')}
        </Button>
      </div>
    </motion.article>
  );
}

const AUTO_HOURS = [1, 2, 4, 8, 24, 0];

function RentDialog({
  plan,
  catalog,
  defaultRegion,
  onClose,
}: {
  plan: ComputePlanOffer | null;
  catalog: ComputeCatalog;
  defaultRegion: string;
  onClose: () => void;
}) {
  const rent = useRent();
  const navigate = useNavigate();
  const [label, setLabel] = useState('');
  const [region, setRegion] = useState('');
  const [hours, setHours] = useState(2);
  const open = !!plan;
  const regions = plan
    ? catalog.regions.filter((r) => plan.locations.includes(r.id))
    : catalog.regions;
  const reg =
    region || (plan?.locations.includes(defaultRegion) ? defaultRegion : regions[0]?.id) || '';
  const left = Math.max(0, catalog.budgetPerDayUsd - catalog.spentTodayUsd);
  const est = plan ? plan.hourlyUsd * Math.max(1, hours || 1) : 0;
  const over = plan ? plan.hourlyUsd > left : false;
  const name = label.trim() || (plan ? `${plan.vcpus}c-${Math.round(plan.ramMb / 1024)}g` : '');

  const close = () => {
    setLabel('');
    setRegion('');
    setHours(2);
    rent.reset();
    onClose();
  };

  const submit = () => {
    if (!plan || !reg) return;
    rent.mutate(
      { plan: plan.id, region: reg, label: name, autoDestroyHours: hours },
      {
        onSuccess: (r) => {
          toast.success(tr('已开始开机'), tr('通常 1–3 分钟就绪，就绪后可直接打开终端'));
          close();
          void navigate(`/compute/host?host=${encodeURIComponent(r.hostId)}`);
        },
      },
    );
  };

  const err = rent.error instanceof ApiRequestError ? rent.error.message : rent.error?.message;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={tr('确认租用')}
      description={plan ? `${plan.id} · ${familyLabel(plan.family)}` : undefined}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {tr('取消')}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={rent.isPending}
            disabled={!plan || !reg || over}
          >
            {plan
              ? tr('确认租用 · {usd}/小时', { usd: fmtUsd(plan.hourlyUsd, 4) })
              : tr('确认租用')}
          </Button>
        </>
      }
    >
      {plan && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-subtle p-3 text-center">
            <div>
              <div className="text-h3 text-fg tabular-nums">{plan.vcpus}</div>
              <div className="text-caption text-fg-subtle">vCPU</div>
            </div>
            <div>
              <div className="text-h3 text-fg tabular-nums">{fmtMb(plan.ramMb)}</div>
              <div className="text-caption text-fg-subtle">{tr('内存')}</div>
            </div>
            <div>
              <div className="text-h3 text-fg tabular-nums">{plan.diskGb} GB</div>
              <div className="text-caption text-fg-subtle">{tr('硬盘')}</div>
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-small text-fg">{tr('名称')}</span>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={name}
              maxLength={40}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-small text-fg">{tr('机房')}</span>
            <Select
              value={reg}
              onChange={(e) => setRegion(e.target.value)}
              options={regions.map((r) => ({
                value: r.id,
                label: `${r.city} · ${r.country}（${r.id}）`,
              }))}
            />
          </label>
          <div>
            <span className="mb-1.5 block text-small text-fg">{tr('自动销毁')}</span>
            <div className="flex flex-wrap gap-1.5">
              {AUTO_HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={hours === h}
                  onClick={() => setHours(h)}
                  className={cn(
                    'h-8 rounded-md border px-3 text-small transition-colors duration-(--dur-fast)',
                    hours === h
                      ? 'border-accent bg-accent-soft text-accent-text'
                      : 'border-line text-fg-muted hover:border-line-strong hover:text-fg',
                  )}
                >
                  {h === 0 ? tr('不自动') : tr('{h} 小时后', { h })}
                </button>
              ))}
            </div>
          </div>
          <dl className="space-y-1.5 rounded-lg border border-line p-3 text-small">
            <div className="flex justify-between">
              <dt className="text-fg-muted">{tr('小时单价')}</dt>
              <dd className="text-fg tabular-nums">{fmtUsd(plan.hourlyUsd, 4)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fg-muted">
                {hours ? tr('预计费用（{h} 小时）', { h: hours }) : tr('至少收费（1 小时）')}
              </dt>
              <dd className="text-fg tabular-nums">{fmtUsd(est, 4)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fg-muted">{tr('今日预算剩余')}</dt>
              <dd className={cn('tabular-nums', over ? 'text-danger' : 'text-fg')}>
                {fmtUsd(left, 2)}
              </dd>
            </div>
            <p className="pt-1 text-caption text-fg-subtle">
              {tr(
                '按开机小时计费，不足 1 小时按 1 小时；预算用完会自动销毁。开机时写入你的研协 SSH 公钥，登录用户 root。',
              )}
            </p>
          </dl>
          {over && <p className="text-small text-danger">{tr('今日预算不足一小时的费用')}</p>}
          {err && <p className="text-small text-danger">{trServer(err)}</p>}
        </div>
      )}
    </Dialog>
  );
}

function PlansSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-busy>
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-52 rounded-xl" />
      ))}
    </div>
  );
}

export function PlansPage() {
  const q = useCatalog();
  const [family, setFamily] = useState<Family>('all');
  const [region, setRegion] = useState('');
  const [minCpu, setMinCpu] = useState(0);
  const [minRam, setMinRam] = useState(0);
  const [sort, setSort] = useState<SortKey>('price');
  const [renting, setRenting] = useState<ComputePlanOffer | null>(null);
  const c = q.data;

  const list = useMemo(() => {
    if (!c) return [];
    const out = c.plans.filter(
      (p) =>
        (family === 'all' || p.family === family) &&
        (!region || p.locations.includes(region)) &&
        p.vcpus >= minCpu &&
        p.ramMb >= minRam * 1024,
    );
    out.sort((a, b) =>
      sort === 'cpu'
        ? b.vcpus - a.vcpus || a.hourlyUsd - b.hourlyUsd
        : sort === 'ram'
          ? b.ramMb - a.ramMb || a.hourlyUsd - b.hourlyUsd
          : a.hourlyUsd - b.hourlyUsd || a.vcpus - b.vcpus,
    );
    return out;
  }, [c, family, region, minCpu, minRam, sort]);
  const cheapest = list.length ? Math.min(...list.map((p) => p.hourlyUsd)) : null;
  const counts = useMemo(() => {
    const m = { all: c?.plans.length ?? 0, vc2: 0, vhf: 0, vhp: 0 };
    for (const p of c?.plans ?? []) m[p.family]++;
    return m;
  }, [c]);

  return (
    <>
      <SubHeader
        title={tr('可租规格')}
        toolbarTitle={tr('算力 · 可租规格')}
        description={tr(
          '按小时租用 Intel 云主机做科研计算：价格实时读取，开机后可在终端、存储里直接使用，用完即销毁。',
        )}
      />
      {q.isError ? (
        <EmptyState
          framed
          icon={Cloud}
          title={tr('规格加载失败')}
          description={(q.error as Error).message}
        />
      ) : !c ? (
        <PlansSkeleton />
      ) : (
        <div className="flex flex-col gap-6">
          <Stagger className="grid gap-3 md:grid-cols-3">
            {c.providers.map((p) => (
              <ProviderCard key={p.id} p={p} />
            ))}
          </Stagger>
          {c.providers.find((p) => p.id === 'vultr')?.status === 'available' && (
            <BudgetStrip c={c} />
          )}

          {c.plans.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3 shadow-xs sm:p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <Tabs<Family>
                  value={family}
                  onValueChange={setFamily}
                  variant="segmented"
                  size="sm"
                  layoutId="plan-family"
                  items={[
                    { value: 'all', label: tr('全部'), count: counts.all },
                    { value: 'vc2', label: tr('通用型'), count: counts.vc2 },
                    { value: 'vhf', label: tr('高频型'), count: counts.vhf },
                    { value: 'vhp', label: tr('高性能型'), count: counts.vhp },
                  ]}
                />
                <div className="flex gap-2">
                  <Select
                    size="sm"
                    aria-label={tr('机房')}
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    wrapperClassName="w-44"
                    options={[
                      { value: '', label: tr('全部机房') },
                      ...c.regions.map((r) => ({ value: r.id, label: `${r.city}（${r.id}）` })),
                    ]}
                  />
                  <Select
                    size="sm"
                    aria-label={tr('排序')}
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortKey)}
                    wrapperClassName="w-32"
                    options={[
                      { value: 'price', label: tr('价格从低到高') },
                      { value: 'cpu', label: tr('核数从多到少') },
                      { value: 'ram', label: tr('内存从大到小') },
                    ]}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
                <Chips
                  label={tr('CPU')}
                  steps={CPU_STEPS}
                  value={minCpu}
                  onChange={setMinCpu}
                  unit={tr('核')}
                />
                <Chips
                  label={tr('内存')}
                  steps={RAM_STEPS}
                  value={minRam}
                  onChange={setMinRam}
                  unit="GB"
                />
              </div>
            </div>
          )}

          {!c.canRent && c.rentBlockedReason && c.plans.length > 0 && (
            <p className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-small text-fg">
              <Gauge className="size-4 shrink-0 text-warning" aria-hidden />
              {tr('暂时不能租用：{why}', { why: trServer(c.rentBlockedReason) })}
            </p>
          )}

          {c.plans.length === 0 ? (
            <EmptyState
              framed
              icon={Zap}
              title={c.error ? tr('读取规格失败') : tr('还没有可租的规格')}
              description={
                c.error
                  ? trServer(c.error)
                  : tr(
                      '在服务端 .env 配置 VULTR_API_KEY 和 COMPUTE_CLOUD_BUDGET_USD_PER_DAY 后，这里会列出可按小时租用的 Intel 云主机。',
                    )
              }
              action={
                <Link to="/compute/servers">
                  <Button leftIcon={<Plus className="size-4" aria-hidden />}>
                    {tr('先添加自己的服务器')}
                  </Button>
                </Link>
              }
            />
          ) : list.length === 0 ? (
            <EmptyState
              icon={MemoryStick}
              title={tr('没有符合条件的规格')}
              description={tr('放宽 CPU、内存或机房筛选试试')}
            />
          ) : (
            <>
              <p className="-mb-3 text-caption text-fg-subtle">
                {tr('共 {n} 个规格', { n: list.length })}
              </p>
              <motion.div
                layout
                className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
              >
                <AnimatePresence mode="popLayout">
                  {list.slice(0, 60).map((p) => (
                    <PlanCard
                      key={p.id}
                      plan={p}
                      cheapest={p.hourlyUsd === cheapest}
                      canRent={c.canRent}
                      onRent={() => setRenting(p)}
                    />
                  ))}
                </AnimatePresence>
              </motion.div>
            </>
          )}
          <RentDialog
            plan={renting}
            catalog={c}
            defaultRegion={region || 'nrt'}
            onClose={() => setRenting(null)}
          />
        </div>
      )}
    </>
  );
}
