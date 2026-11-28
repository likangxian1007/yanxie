import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  ArrowUpRight,
  BookOpen,
  Compass,
  Keyboard,
  MessageSquarePlus,
  Search,
  SearchX,
  X,
} from 'lucide-react';
import { Button, EmptyState, IconButton, Input, Kbd } from '@/components/ui';
import { Page, PageHeader } from '@/components/layout/Page';
import { ServiceStatusDetails } from '@/components/layout/ServiceStatus';
import { useServiceStatus } from '@/components/layout/use-service-status';
import { projectPath } from '@/components/layout/nav-items';
import { useTourStore } from '@/features/onboarding/tour-store';
import { FEEDBACK_COPY } from '@/features/feedback/copy';
import { openFeedbackDialog } from '@/features/feedback/feedback-store';
import { tourVariantForRole } from '@/features/onboarding/tour-steps';
import { isApplePlatform } from '@/lib/platform';
import { useMyRole, useProjectId } from '@/lib/project';
import { useMediaQuery } from '@/lib/use-media-query';
import { HELP_GUIDES, matchesQuery, SHORTCUTS, type ShortcutGroup } from '../content';
import { tr } from '@/lib/i18n';

/** 使用说明站（apps/docs）与平台同域，挂在 /docs/ */
const DOCS_URL = '/docs/';

/** 只有触屏、没有能悬停的指针（手机、平板） */
const TOUCH_ONLY_QUERY = '(hover: none) and (pointer: coarse)';

function keyLabel(key: string, apple: boolean): string {
  if (key === 'mod') return apple ? '⌘' : 'Ctrl';
  if (key === 'alt') return apple ? '⌥' : 'Alt';
  if (key === 'Shift') return apple ? '⇧' : 'Shift';
  return key;
}

function shortcutText(keys: string[][], apple: boolean): string {
  return keys.map((combo) => combo.map((k) => keyLabel(k, apple)).join(' ')).join(tr(' 然后 '));
}

/** 一个快捷键：组合键内用 +（苹果上不加），先后按的键之间写“然后” */
function Keys({ keys, apple }: { keys: string[][]; apple: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-caption font-normal text-fg-subtle">
      {keys.map((combo, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="px-0.5">{tr('然后')}</span>}
          {combo.map((k, j) => (
            <Fragment key={`${k}-${j}`}>
              {j > 0 && !apple && <span aria-hidden>+</span>}
              <Kbd>{keyLabel(k, apple)}</Kbd>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </span>
  );
}

function SectionTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <h2 className="mb-4 flex items-center gap-2 text-h2 text-fg">
      <span
        aria-hidden
        className="grid size-7 place-items-center rounded-md bg-subtle text-fg-muted ring-1 ring-line"
      >
        {icon}
      </span>
      {children}
    </h2>
  );
}

function ShortcutTable({ group, apple }: { group: ShortcutGroup; apple: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <h3 className="border-b border-line bg-subtle/60 px-4 py-2 text-caption text-fg-muted">
        {group.title}
      </h3>
      <table className="w-full text-small">
        <caption className="sr-only">{tr('{title}快捷键', { title: group.title })}</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">{tr('按键')}</th>
            <th scope="col">{tr('作用')}</th>
          </tr>
        </thead>
        <tbody>
          {group.rows.map((r) => (
            <tr key={r.label} className="border-b border-line last:border-b-0">
              <td className="w-[46%] px-4 py-2 align-top sm:w-[40%]">
                <Keys keys={r.keys} apple={apple} />
              </td>
              <td className="px-4 py-2 align-top text-pretty text-fg">{r.label}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HelpPage() {
  const projectId = useProjectId();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const role = useMyRole(projectId);
  const requestTour = useTourStore((s) => s.requestTour);
  const [query, setQuery] = useState('');
  const service = useServiceStatus();
  const apple = isApplePlatform();
  // 只有触屏、没有鼠标（手机、平板）：文案不讲快捷键，快捷键表也不默认展示（搜索时仍可搜到）
  const touchOnly = useMediaQuery(TOUCH_ONLY_QUERY);
  const variant = tourVariantForRole(role);
  const q = query.trim();

  const guides = HELP_GUIDES.filter((guide) =>
    matchesQuery(`${guide.title} ${guide.instructions}`, q),
  );
  const shortcuts = (touchOnly && !q ? [] : SHORTCUTS)
    .map((g) => ({
      ...g,
      rows: matchesQuery(tr('{title} 快捷键 shortcut', { title: g.title }), q)
        ? g.rows
        : g.rows.filter((r) => matchesQuery(`${r.label} ${shortcutText(r.keys, apple)}`, q)),
    }))
    .filter((g) => g.rows.length > 0);
  const serviceMatches = matchesQuery(tr('服务状态 数据库 网络 连接 诊断'), q);
  const total =
    Number(serviceMatches) +
    guides.length +
    shortcuts.reduce((n, group) => n + group.rows.length, 0);

  // 保留从诊断入口或帮助锚点进入的定位。
  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/u, ''));
    if (!id) return;
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (id === 'service-status' && el instanceof HTMLDetailsElement) el.open = true;
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [hash]);

  const startTour = (v = variant) => {
    navigate(projectPath(projectId, ''));
    requestTour(v);
  };
  const otherVariant = variant === 'advisor' ? 'member' : 'advisor';

  return (
    <Page width="full" className="max-w-5xl">
      <PageHeader
        title={tr('帮助中心')}
        actions={
          <div className="flex gap-2 max-sm:w-full max-sm:flex-col">
            <Button
              leftIcon={<MessageSquarePlus strokeWidth={1.75} aria-hidden />}
              onClick={() => openFeedbackDialog()}
              className="max-sm:h-11 max-sm:w-full"
            >
              {FEEDBACK_COPY.entryLong}
            </Button>
            <Button
              variant="primary"
              leftIcon={<Compass strokeWidth={1.75} aria-hidden />}
              onClick={() => startTour()}
              className="max-sm:h-11 max-sm:w-full"
            >
              {tr('重看新手引导')}
            </Button>
          </div>
        }
      />

      {serviceMatches && <ServiceStatusDetails info={service} />}

      <a
        href={DOCS_URL}
        target="_blank"
        rel="noopener"
        className="mb-6 flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 transition-colors hover:bg-subtle"
      >
        <BookOpen size={18} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-fg">{tr('完整使用说明')}</span>
          <span className="block text-xs text-fg-muted">
            {tr('每个功能的详细步骤、常见问题、工程细节和实时更新日志')}
          </span>
        </span>
        <ArrowUpRight size={16} className="shrink-0 text-fg-muted" aria-hidden />
      </a>

      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="help-search" className="sr-only">
            {tr('搜索帮助')}
          </label>
          <Input
            id="help-search"
            type="search"
            size="lg"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('搜索帮助')}
            leading={<Search strokeWidth={1.75} aria-hidden />}
            trailing={
              query ? (
                <IconButton label={tr('清除搜索')} size="sm" onClick={() => setQuery('')}>
                  <X strokeWidth={1.75} aria-hidden />
                </IconButton>
              ) : undefined
            }
            autoComplete="off"
            className="max-sm:h-11 [&::-webkit-search-cancel-button]:hidden"
          />
        </div>
        <Button
          variant="ghost"
          onClick={() => startTour(otherVariant)}
          className="max-sm:h-11 sm:shrink-0"
        >
          {otherVariant === 'advisor' ? tr('看导师版引导') : tr('看成员版引导')}
        </Button>
      </div>
      <p role="status" className="sr-only">
        {q ? (total ? tr('找到 {total} 条相关内容', { total }) : tr('没有找到相关内容')) : ''}
      </p>

      {q && total === 0 ? (
        <EmptyState
          framed
          icon={SearchX}
          title={tr('没有找到和「{q}」相关的帮助', { q })}
          description={tr('换个说法试试，比如模块名、按钮上的字或快捷键。')}
          action={
            <Button variant="secondary" onClick={() => setQuery('')}>
              {tr('清除搜索')}
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          {guides.length > 0 && (
            <section
              aria-label={tr('操作指南')}
              className="divide-y divide-line rounded-lg border border-line bg-surface"
            >
              {guides.map((guide) => (
                <article
                  key={guide.id}
                  id={guide.id}
                  aria-labelledby={`${guide.id}-title`}
                  className="scroll-mt-20 px-4 py-3"
                >
                  <h2 id={`${guide.id}-title`}>
                    <Link
                      to={projectPath(projectId, guide.path)}
                      className="inline-flex min-h-8 items-center gap-1 font-semibold text-accent-text hover:underline max-sm:min-h-11"
                    >
                      {guide.title}
                      <ArrowUpRight size={14} aria-hidden />
                    </Link>
                  </h2>
                  <p className="text-small text-fg-muted">{guide.instructions}</p>
                </article>
              ))}
            </section>
          )}
          {shortcuts.length > 0 && (
            <section id="shortcuts" aria-labelledby="shortcuts-title" className="scroll-mt-20">
              <SectionTitle icon={<Keyboard size={15} strokeWidth={1.75} />}>
                <span id="shortcuts-title">{tr('快捷键')}</span>
              </SectionTitle>
              <p className="-mt-2 mb-4 text-small text-fg-muted">
                {apple ? tr('⌘ 是 Command 键，⌥ 是 Option 键。') : tr('在 Mac 上，Ctrl 换成 ⌘。')}
                {tr('正在输入文字时，单字母快捷键不会触发。')}
              </p>
              <div className="grid items-start gap-4 md:grid-cols-2">
                {shortcuts.map((g) => (
                  <ShortcutTable key={g.title} group={g} apple={apple} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </Page>
  );
}
