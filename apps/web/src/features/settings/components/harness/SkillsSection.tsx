import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  BookOpen,
  FileUp,
  History,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Skill, SkillCategory, SkillDiscipline } from '@srh/shared';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { useDeleteSkill, useForkSkill, useSkills, useUpdateSkill } from '@/lib/harness';
import { tr } from '@/lib/i18n';
import { useImeSafeInput } from '@/lib/use-ime-safe-input';
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  DISCIPLINE_LABEL,
  DISCIPLINE_ORDER,
  groupLabel,
  isGroupMethod,
  searchLibrary,
  skillName,
  skillSummary,
} from '@/features/harness/skill-taxonomy';
import {
  ALL_ICON,
  CATEGORY_ICON,
  CATEGORY_TONE,
  FALLBACK_TONE,
  GROUP_METHOD_ICON,
  toneStyle,
} from '@/features/harness/skill-icon';
import { SkillIcon } from '@/features/harness/components/SkillIcon';
import { errorMessage } from '../../lib';
import { ConfirmDialog, ErrorCard, ReadOnlyNote, SectionSkeleton, SettingsCard } from '../parts';
import { SCOPE_LABEL, useHarnessPerm } from './perm';
import { SkillDetailDialog } from './SkillDetailDialog';
import { SkillDialog, SkillImportDialog } from './SkillDialog';

/** 分类导航：全部 / 组内方法 / 十个分类（URL ?cat=） */
type CatFilter = 'all' | 'mine' | SkillCategory;

function parseCat(v: string | null): CatFilter {
  if (v === 'mine') return 'mine';
  return (CATEGORY_ORDER as string[]).includes(v ?? '') ? (v as SkillCategory) : 'all';
}
function parseDiscipline(v: string | null): SkillDiscipline | '' {
  return (DISCIPLINE_ORDER as string[]).includes(v ?? '') ? (v as SkillDiscipline) : '';
}

interface EditorState {
  open: boolean;
  skill: Skill | null;
  key: number;
}

/**
 * 设置 → 技能：科研 Skill 库。
 * 左侧（手机在上方）按分类导航，搜索和学科筛选写在 URL 里；卡片显示用途、案例预览、版本和本课题用过几次。
 * 内置 skill 只读，可以「存为组内方法」：复制成项目（或个人）skill 后改成组里的做法，每次改内容版本 +1。
 */
export function SkillsSection({ pid }: { pid: string }) {
  const skills = useSkills(pid);
  const perm = useHarnessPerm(pid);
  const update = useUpdateSkill(pid);
  const remove = useDeleteSkill(pid);
  const fork = useForkSkill(pid);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const cat = parseCat(params.get('cat'));
  const discipline = parseDiscipline(params.get('d'));
  const deferredQ = useDeferredValue(q);

  const [detail, setDetail] = useState<Skill | null>(null);
  const [editor, setEditor] = useState<EditorState>({ open: false, skill: null, key: 0 });
  const [importOpen, setImportOpen] = useState(false);
  const [importKey, setImportKey] = useState(0);
  const [deleting, setDeleting] = useState<Skill | null>(null);

  const forkScope = perm.manage ? 'project' : 'personal';
  const forkLabel = perm.manage ? tr('存为组内方法') : tr('存为我的方法');
  const canCreate = perm.scopes.length > 0;

  const setParam = (key: string, value: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const qInput = useImeSafeInput(q, (value) => setParam('q', value));

  const openEditor = (skill: Skill | null) =>
    setEditor((s) => ({ open: true, skill, key: s.key + 1 }));

  const doFork = (s: Skill) =>
    fork.mutate(
      { id: s.id, body: { scope: forkScope } },
      {
        onSuccess: (n) => {
          toast.success(
            tr('已存为{value}「{name}」', {
              value: perm.manage ? tr('组内方法') : tr('我的方法'),
              name: skillName(n),
            }),
            tr('同名的会代替内置版本。改完保存，版本号会加一。'),
          );
          setDetail(null);
          openEditor(n);
        },
        onError: (e) => toast.error(tr('没能保存'), errorMessage(e)),
      },
    );

  const all = useMemo(() => skills.data ?? [], [skills.data]);
  const methods = useMemo(() => all.filter(isGroupMethod), [all]);
  const builtins = useMemo(() => all.filter((s) => !isGroupMethod(s)), [all]);
  const overridden = useMemo(() => new Set(methods.map((s) => s.slug)), [methods]);

  const counts = useMemo(() => {
    const m = new Map<CatFilter, number>([
      ['all', builtins.length],
      ['mine', methods.length],
    ]);
    for (const s of builtins) {
      const c = s.meta?.category;
      if (c) m.set(c, (m.get(c) ?? 0) + 1);
    }
    return m;
  }, [builtins, methods]);

  const visible = useMemo(() => {
    let list = cat === 'mine' ? methods : cat === 'all' ? [...methods, ...builtins] : builtins;
    if (cat !== 'all' && cat !== 'mine') list = list.filter((s) => s.meta?.category === cat);
    if (discipline)
      list = list.filter(
        (s) => !s.meta?.disciplines.length || s.meta.disciplines.includes(discipline),
      );
    return searchLibrary(list, deferredQ);
  }, [cat, methods, builtins, discipline, deferredQ]);

  const actions = canCreate ? (
    <>
      <Button
        variant="secondary"
        size="sm"
        leftIcon={<FileUp strokeWidth={1.75} aria-hidden />}
        onClick={() => {
          setImportKey((k) => k + 1);
          setImportOpen(true);
        }}
      >
        {tr('导入 SKILL.md')}
      </Button>
      <Button
        variant="primary"
        size="sm"
        leftIcon={<Plus strokeWidth={2} aria-hidden />}
        onClick={() => openEditor(null)}
      >
        {tr('新建 Skill')}
      </Button>
    </>
  ) : (
    <ReadOnlyNote>{tr('访客不能新建 Skill')}</ReadOnlyNote>
  );

  const cardProps = (s: Skill): CardProps => ({
    skill: s,
    overridden: s.scope === 'builtin' && overridden.has(s.slug),
    editable: perm.canEdit(s),
    onOpen: () => setDetail(s),
    onEdit: () => openEditor(s),
    onDelete: () => {
      remove.reset();
      setDeleting(s);
    },
    onToggle: (enabled: boolean) =>
      update.mutate(
        { id: s.id, patch: { enabled } },
        { onError: (e) => toast.error(tr('没能切换'), errorMessage(e)) },
      ),
    toggling: update.isPending && update.variables?.id === s.id,
  });

  let body: ReactNode;
  if (skills.isPending) body = <SectionSkeleton rows={4} />;
  else if (skills.isError)
    body = <ErrorCard error={skills.error} onRetry={() => void skills.refetch()} />;
  else if (visible.length === 0)
    body =
      cat === 'mine' && !q && !discipline ? (
        <EmptyState
          framed
          icon={BookOpen}
          title={tr('还没有组内方法')}
          description={tr(
            '在库里打开一个 skill，点「存为组内方法」，就能改成组里自己的做法；也可以直接新建或导入 SKILL.md。',
          )}
        />
      ) : (
        <EmptyState
          framed
          icon={Search}
          title={tr('没有找到相符的 Skill')}
          description={tr('换个关键词，或者清除学科筛选再试。')}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setParams(
                  (p) => {
                    const next = new URLSearchParams(p);
                    next.delete('q');
                    next.delete('d');
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              {tr('清除筛选')}
            </Button>
          }
        />
      );
  else body = <SkillGrid list={visible} grouped={!deferredQ} cardProps={cardProps} />;

  return (
    <div className="flex flex-col gap-4">
      <SettingsCard
        title={tr('Skill 库')}
        description={tr(
          '可复用的科研做事流程。在输入框里用 /名字 点名，agent 也会按任务自己找来用。内置的可以存为组内方法，改成组里的做法。',
        )}
        actions={actions}
        className="pb-0"
      />

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="search"
            {...qInput.inputProps}
            placeholder={tr('搜名字、用途或方法，如「双重差分」「样本量」')}
            aria-label={tr('搜索 Skill')}
            leading={<Search strokeWidth={1.75} aria-hidden />}
            trailing={
              q ? (
                <IconButton label={tr('清除搜索')} size="sm" onClick={() => qInput.setValue('')}>
                  <X strokeWidth={1.75} aria-hidden />
                </IconButton>
              ) : undefined
            }
            wrapperClassName="sm:flex-1"
          />
          <Select
            aria-label={tr('按学科筛选')}
            value={discipline}
            onChange={(e) => setParam('d', e.target.value)}
            wrapperClassName="sm:w-44"
            options={[
              { value: '', label: tr('全部学科') },
              ...DISCIPLINE_ORDER.filter((d) => d !== 'general').map((d) => ({
                value: d,
                label: DISCIPLINE_LABEL[d],
              })),
            ]}
          />
        </div>
        <CategoryNav
          value={cat}
          counts={counts}
          onChange={(v) => setParam('cat', v === 'all' ? '' : v)}
        />
      </div>

      <div aria-live="polite" className="sr-only">
        {skills.isSuccess ? tr('找到 {count} 个 Skill', { count: visible.length }) : ''}
      </div>
      {body}

      <SkillDetailDialog
        pid={pid}
        skill={detail}
        open={detail !== null}
        onOpenChange={(v) => {
          if (!v) setDetail(null);
        }}
        onFork={canCreate && detail && !perm.canEdit(detail) ? doFork : undefined}
        forkLabel={forkLabel}
        forking={fork.isPending}
        onEdit={
          detail && perm.canEdit(detail)
            ? (s) => {
                setDetail(null);
                openEditor(s);
              }
            : undefined
        }
      />
      <SkillDialog
        key={editor.key}
        pid={pid}
        skill={editor.skill}
        open={editor.open}
        onOpenChange={(v) => {
          if (!v) setEditor((s) => ({ ...s, open: false }));
        }}
      />
      {canCreate && (
        <SkillImportDialog
          key={`import-${importKey}`}
          pid={pid}
          open={importOpen}
          onOpenChange={setImportOpen}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => {
          if (!v) setDeleting(null);
        }}
        title={tr('删除 Skill「{value}」？', { value: deleting ? skillName(deleting) : '' })}
        description={tr(
          '删除后 agent 和成员都不能再用它；如果有同名的内置 Skill，会恢复成内置版本。',
        )}
        confirmLabel={tr('删除 Skill')}
        loading={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : undefined}
        onConfirm={() => {
          if (!deleting) return;
          const target = deleting;
          remove.mutate(target.id, {
            onSuccess: () => {
              toast.success(tr('已删除「{name}」', { name: skillName(target) }));
              setDeleting(null);
            },
          });
        }}
      />
    </div>
  );
}

function CategoryNav({
  value,
  counts,
  onChange,
}: {
  value: CatFilter;
  counts: Map<CatFilter, number>;
  onChange: (v: CatFilter) => void;
}) {
  const items: { value: CatFilter; label: string; icon: LucideIcon; tone?: string }[] = [
    { value: 'all', label: tr('全部'), icon: ALL_ICON },
    { value: 'mine', label: tr('组内方法'), icon: GROUP_METHOD_ICON },
    ...CATEGORY_ORDER.filter((c) => counts.get(c)).map((c) => ({
      value: c as CatFilter,
      label: CATEGORY_LABEL[c],
      icon: CATEGORY_ICON[c],
      tone: CATEGORY_TONE[c],
    })),
  ];
  return (
    <nav aria-label={tr('Skill 分类')} className="-mx-1 overflow-x-auto px-1 pb-1">
      <ul className="flex w-max flex-wrap gap-1.5 sm:w-auto">
        {items.map((it) => {
          const active = it.value === value;
          return (
            <li key={it.value}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onChange(it.value)}
                style={it.tone ? toneStyle(it.tone) : undefined}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border ps-2.5 pe-3 text-small whitespace-nowrap',
                  'press duration-(--dur-fast) ease-(--ease-standard) pointer-coarse:h-11',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  active
                    ? 'border-transparent bg-accent-soft text-accent-text'
                    : 'border-line bg-surface text-fg-muted hover:border-line-strong hover:bg-subtle hover:text-fg',
                )}
              >
                <it.icon
                  size={14}
                  strokeWidth={1.75}
                  aria-hidden
                  className={cn('shrink-0', !active && it.tone && 'skill-tone-text')}
                />
                {it.label}
                <span className="text-caption tabular-nums opacity-70">
                  {counts.get(it.value) ?? 0}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

interface CardProps {
  skill: Skill;
  overridden: boolean;
  editable: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: (enabled: boolean) => void;
  toggling: boolean;
}

/** 按「组内方法 → 分类 → 子类」分节；搜索时不分节、按相关度排 */
function SkillGrid({
  list,
  grouped,
  cardProps,
}: {
  list: Skill[];
  grouped: boolean;
  cardProps: (s: Skill) => CardProps;
}) {
  if (!grouped) return <Cards list={list} cardProps={cardProps} />;
  const sections: {
    key: string;
    title: string;
    category: SkillCategory | null;
    list: Skill[];
  }[] = [];
  for (const s of list) {
    const category = isGroupMethod(s) ? null : (s.meta?.category ?? null);
    const title = isGroupMethod(s)
      ? tr('组内方法')
      : category
        ? `${CATEGORY_LABEL[category]}${s.meta?.group ? ` · ${groupLabel(s.meta.group)}` : ''}`
        : 'Skill';
    const last = sections[sections.length - 1];
    if (last && last.title === title) last.list.push(s);
    else sections.push({ key: `${title}-${sections.length}`, title, category, list: [s] });
  }
  return (
    <div className="flex flex-col gap-7">
      {sections.map((sec) => {
        const Icon = sec.category ? CATEGORY_ICON[sec.category] : GROUP_METHOD_ICON;
        return (
          <section key={sec.key} aria-label={sec.title} className="flex flex-col gap-2.5">
            <h3
              className="flex items-center gap-1.5 px-1 text-caption font-medium text-fg-muted"
              style={toneStyle(sec.category ? CATEGORY_TONE[sec.category] : FALLBACK_TONE)}
            >
              <Icon size={14} strokeWidth={1.75} aria-hidden className="skill-tone-text" />
              <span>{sec.title}</span>
              <span className="sr-only"> · </span>
              <span className="ms-0.5 rounded-full bg-subtle px-1.5 text-fg-subtle tabular-nums">
                {sec.list.length}
              </span>
            </h3>
            <Cards list={sec.list} cardProps={cardProps} />
          </section>
        );
      })}
    </div>
  );
}

function Cards({ list, cardProps }: { list: Skill[]; cardProps: (s: Skill) => CardProps }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {list.map((s) => (
        <SkillCard key={s.id} {...cardProps(s)} />
      ))}
    </ul>
  );
}

function SkillCard({
  skill: s,
  overridden,
  editable,
  onOpen,
  onEdit,
  onDelete,
  onToggle,
  toggling,
}: CardProps) {
  const example = s.meta?.examples[0];
  const count = s.usageCount ?? 0;
  return (
    <li
      className={cn(
        'group relative flex h-full flex-col gap-2.5 rounded-lg border border-line bg-surface p-4',
        '[contain-intrinsic-size:auto_196px] [content-visibility:auto]',
        'transition-[translate,border-color,box-shadow] duration-(--dur-base) ease-(--ease-out)',
        'hover:border-line-strong hover:shadow-md motion-safe:hover:-translate-y-0.5',
        'has-[[data-card-open]:focus-visible]:border-line-strong',
        !s.enabled && 'opacity-70',
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <SkillIcon
          skill={s}
          className={cn(
            'transition-[scale] duration-(--dur-base) ease-(--ease-out) motion-safe:group-hover:scale-105',
            !s.enabled && 'grayscale',
          )}
        />
        <div className="min-w-0 flex-1 pt-px">
          <button
            type="button"
            data-card-open
            onClick={onOpen}
            className="line-clamp-2 text-left text-body leading-snug font-medium text-fg after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none after:focus-visible:outline-2 after:focus-visible:-outline-offset-2 after:focus-visible:outline-accent"
          >
            {skillName(s)}
          </button>
          <code className="mt-0.5 block truncate font-mono text-caption text-fg-subtle">
            /{s.slug}
          </code>
        </div>
        <div className="relative z-10 -me-1 -mt-0.5 flex shrink-0 flex-wrap items-center justify-end gap-1">
          {isGroupMethod(s) && <Badge tone="accent">{SCOPE_LABEL[s.scope]}</Badge>}
          {overridden && <Badge tone="warning">{tr('已有组内版')}</Badge>}
          {!s.modelInvocable && s.userInvocable && <Badge>{tr('仅成员点名')}</Badge>}
          {!s.userInvocable && <Badge>{tr('仅 agent 自选')}</Badge>}
          {!s.enabled && <Badge>{tr('已停用')}</Badge>}
          {editable && (
            <Menu
              align="end"
              label={tr('{name} 的操作', { name: skillName(s) })}
              trigger={
                <IconButton label={tr('更多操作')} size="sm">
                  <MoreHorizontal strokeWidth={1.75} aria-hidden />
                </IconButton>
              }
            >
              <MenuItem icon={<Pencil strokeWidth={1.75} aria-hidden />} onSelect={onEdit}>
                {tr('编辑')}
              </MenuItem>
              <MenuSeparator />
              <MenuItem danger icon={<Trash2 strokeWidth={1.75} aria-hidden />} onSelect={onDelete}>
                {tr('删除')}
              </MenuItem>
            </Menu>
          )}
        </div>
      </div>
      <p className="line-clamp-2 text-small leading-relaxed text-pretty text-fg-muted">
        {skillSummary(s)}
      </p>
      {example && <PromptPreview prompt={example.prompt} />}
      <div className="mt-auto flex min-h-6 items-center gap-1.5 pt-0.5 text-caption text-fg-subtle">
        <span className="tabular-nums">v{s.version ?? 1}</span>
        <span aria-hidden className="size-0.5 rounded-full bg-current opacity-60" />
        <span
          className={cn(
            'inline-flex items-center gap-1 tabular-nums',
            count > 0 && 'text-fg-muted',
          )}
        >
          {count > 0 && <History size={12} strokeWidth={1.75} aria-hidden />}
          {count > 0 ? tr('本课题用过 {count} 次', { count }) : tr('本课题还没用过')}
        </span>
        {editable && (
          <span className="relative z-10 ml-auto">
            <Switch
              label={
                s.enabled
                  ? tr('停用「{name}」', { name: skillName(s) })
                  : tr('启用「{name}」', { name: skillName(s) })
              }
              checked={s.enabled}
              disabled={toggling}
              onCheckedChange={onToggle}
            />
          </span>
        )}
      </div>
    </li>
  );
}

/**
 * 示例指令预览：开头的 /命令 用等宽字，【】里要换成自己课题的地方加深一点，
 * 其余是正文字体；最多两行，超出用省略号截断。
 */
function PromptPreview({ prompt }: { prompt: string }) {
  const m = /^(\/[\w-]+)\s*/u.exec(prompt);
  const command = m?.[1];
  const rest = m ? prompt.slice(m[0].length) : prompt;
  const parts = rest.split(/(【[^】]*】)/u).filter(Boolean);
  return (
    <div data-prompt-preview className="rounded-md bg-subtle px-3 py-2">
      <p className="line-clamp-2 text-caption leading-relaxed text-fg-muted">
        {command && <code className="me-1 font-mono text-[0.95em] text-fg">{command}</code>}
        {parts.map((p, i) =>
          p.startsWith('【') ? (
            <mark key={i} className="bg-transparent text-fg">
              {p}
            </mark>
          ) : (
            <span key={i}>{p}</span>
          ),
        )}
      </p>
    </div>
  );
}
