import { useMemo, useState } from 'react';
import { CircleCheck, CircleX, PackageSearch, Search } from 'lucide-react';
import type { NotebookEnvDetail, NotebookEnvPackage } from '@srh/shared';
import { Badge, Button, EmptyState, Input, Skeleton, Tabs } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { ENV_ICON, envName, envSummary, formatMb, selfTestLabel, shortDate } from './env-meta';

const KIND_LABEL: Record<NotebookEnvPackage['kind'], string> = {
  python: 'Python',
  r: 'R',
  system: tr('系统'),
};

/** 环境的头部：图标、名字、一句话说明、自检状态 */
export function EnvHeader({ env }: { env: NotebookEnvDetail }) {
  const Icon = ENV_ICON[env.id];
  const st = selfTestLabel(env.selfTest);
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-subtle text-fg">
        <Icon size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-h3 text-fg">{envName(env)}</h3>
          <Badge tone={st.tone} dot>
            {st.text}
          </Badge>
        </div>
        <p className="mt-1 text-small text-pretty text-fg-muted">{envSummary(env)}</p>
      </div>
    </div>
  );
}

/** 一排关键数字：包数 / 语言版本 / 自检项 / 占用 */
function Stats({ env }: { env: NotebookEnvDetail }) {
  const st = env.selfTest;
  const items: { label: string; value: string; hint?: string }[] = [
    { label: tr('预装包'), value: String(env.packageCount) },
    {
      label: env.language === 'r' ? 'R' : 'Python',
      value: (env.language === 'r' ? st.r : st.python) ?? (env.language === 'r' ? '4.5' : '3.12'),
    },
    {
      label: tr('自检项'),
      value: st.total ? `${st.passed} / ${st.total}` : '—',
    },
    st.imageMb
      ? { label: tr('镜像大小'), value: formatMb(st.imageMb) }
      : {
          label: tr('预计新增'),
          value: formatMb(env.estimate.extraMb),
          hint: tr('与其他环境共用的底层不重复占用'),
        },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="bg-surface px-3 py-2.5" title={it.hint}>
          <dt className="text-caption text-fg-subtle">{it.label}</dt>
          <dd className="mt-0.5 text-small font-medium text-fg tabular-nums">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Checks({ env }: { env: NotebookEnvDetail }) {
  const st = env.selfTest;
  if (!env.checks.length) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3 py-4 text-small text-fg-muted">
        {st.status === 'missing'
          ? tr('服务器上还没有构建这个环境。管理员在部署配置里加上它，构建时会自动自检。')
          : tr('这个环境的镜像还没有自检报告，下次部署构建时会生成。')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {st.local && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-caption text-warning">
          {tr('这份报告来自本机虚拟环境（与镜像同版本的包），不是服务器镜像的构建自检。')}
        </p>
      )}
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
        {env.checks.map((c) => (
          <li key={c.name} className="flex items-start gap-2.5 px-3 py-2">
            {c.ok ? (
              <CircleCheck
                size={16}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0 text-success"
                aria-label={tr('通过')}
              />
            ) : (
              <CircleX
                size={16}
                strokeWidth={1.75}
                className="mt-0.5 shrink-0 text-danger"
                aria-label={tr('失败')}
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-small text-fg [overflow-wrap:anywhere]">{c.name}</p>
              {c.detail && (
                <p className="text-caption text-fg-muted [overflow-wrap:anywhere]">{c.detail}</p>
              )}
            </div>
            <span className="shrink-0 text-caption text-fg-subtle tabular-nums">{c.ms} ms</span>
          </li>
        ))}
      </ul>
      {env.figure && (
        <figure className="overflow-hidden rounded-lg border border-line bg-white">
          <img
            src={env.figure.src}
            alt={env.figure.title}
            className="mx-auto block h-auto w-full max-w-md"
          />
          <figcaption className="border-t border-line bg-surface px-3 py-1.5 text-caption text-fg-muted">
            {tr('自检出的图：中文标签正常显示')}
          </figcaption>
        </figure>
      )}
      {(st.at || st.buildSeconds) && (
        <p className="text-caption text-fg-subtle tabular-nums">
          {[
            st.at && tr('自检时间 {date}', { date: shortDate(st.at) }),
            st.durationMs != null &&
              tr('自检用时 {s} 秒', { s: (st.durationMs / 1000).toFixed(1) }),
            st.buildSeconds && tr('构建用时 {m} 分钟', { m: Math.round(st.buildSeconds / 60) }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
    </div>
  );
}

/** 完整包清单：主要包 / 全部，按名字搜索 */
export function PackageList({ packages }: { packages: NotebookEnvPackage[] }) {
  const [tab, setTab] = useState<'key' | 'all'>('key');
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return packages.filter(
      (p) => (tab === 'all' || p.key) && (!needle || p.name.toLowerCase().includes(needle)),
    );
  }, [packages, tab, q]);
  const keyCount = packages.filter((p) => p.key).length;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          variant="segmented"
          size="sm"
          layoutId="env-pkg-tabs"
          aria-label={tr('包清单范围')}
          value={tab}
          onValueChange={setTab}
          items={[
            { value: 'key', label: tr('主要包'), count: keyCount },
            { value: 'all', label: tr('全部'), count: packages.length },
          ]}
        />
        <Input
          type="search"
          aria-label={tr('搜索包')}
          placeholder={tr('搜索包名')}
          leading={<Search size={16} />}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          wrapperClassName="sm:w-48"
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          title={tr('没有找到这个包')}
          description={tr('可以在 Notebook 里用 pip install 安装 PyPI 上的包。')}
        />
      ) : (
        <ul className="max-h-96 overflow-y-auto rounded-lg border border-line">
          {rows.map((p) => (
            <li
              key={`${p.kind}:${p.name}`}
              className="flex min-h-9 items-center gap-2 border-b border-line px-3 py-1.5 last:border-b-0"
            >
              <span className="min-w-0 flex-1 truncate font-mono text-small text-fg">{p.name}</span>
              {p.kind !== 'python' && <Badge>{KIND_LABEL[p.kind]}</Badge>}
              <span className="shrink-0 font-mono text-caption text-fg-muted tabular-nums">
                {p.version}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function EnvDetailBody({ env }: { env: NotebookEnvDetail }) {
  return (
    <div className="flex flex-col gap-5">
      <EnvHeader env={env} />
      <Stats env={env} />
      <section className="flex flex-col gap-2">
        <h4 className="text-small font-medium text-fg">{tr('自检')}</h4>
        <Checks env={env} />
      </section>
      <section className="flex flex-col gap-2">
        <h4 className="text-small font-medium text-fg">{tr('包清单')}</h4>
        <PackageList packages={env.packages} />
        <p className="text-caption text-fg-subtle">
          {env.language === 'r'
            ? tr(
                '版本由锁文件固定。R 包来自 Debian 官方仓库；内核连不上 CRAN，不能 install.packages()。',
              )
            : tr(
                '版本由锁文件固定，每次构建装的都一样。需要别的包时可以 pip install（只能访问 PyPI）。',
              )}
        </p>
      </section>
    </div>
  );
}

export function EnvDetailSkeleton() {
  return (
    <div role="status" aria-label={tr('正在加载')} className="flex flex-col gap-4">
      <div className="flex gap-3">
        <Skeleton className="size-10 rounded-lg" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
      <Skeleton className="h-14 w-full" />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function EnvDetailError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <EmptyState
      icon={PackageSearch}
      title={tr('环境信息没有加载出来')}
      description={message}
      action={
        <Button size="sm" onClick={onRetry}>
          {tr('重试')}
        </Button>
      }
    />
  );
}
