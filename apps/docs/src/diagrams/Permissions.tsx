import { Check, Minus } from 'lucide-react';
import { DiagramFrame } from './frame';
import { useLang } from '../i18n';
import { useBi } from './hooks';
import type { Bi } from './types';

/**
 * 角色 × 能力矩阵（modules/auth/guard.ts 的 CAPS；各模块路由实际要求的能力）。
 * 按能力分组逐组点亮。
 */
type Cell = 'y' | 'n' | 'p';
interface Row {
  label: Bi;
  cells: [Cell, Cell, Cell, Cell];
  /** 属于哪一组（对应步骤 1–4） */
  group: number;
}

const ROLES: { zh: string; en: string; code: string; short: string }[] = [
  { zh: '负责人', en: 'Owner', code: 'owner', short: 'Owner' },
  { zh: '导师', en: 'Advisor', code: 'advisor', short: 'Adv.' },
  { zh: '成员', en: 'Member', code: 'member', short: 'Mem.' },
  { zh: '访客', en: 'Guest', code: 'guest', short: 'Guest' },
];

const CAPS: Bi[] = [
  { zh: 'view · write · manage · delete', en: 'view · write · manage · delete' },
  { zh: 'view · write · manage', en: 'view · write · manage' },
  { zh: 'view · write', en: 'view · write' },
  { zh: 'view', en: 'view' },
];

const ROWS: Row[] = [
  {
    group: 1,
    label: { zh: '看项目、时间线、文档、记忆', en: 'See project, timeline, docs, memory' },
    cells: ['y', 'y', 'y', 'y'],
  },
  {
    group: 2,
    label: { zh: '发言、开线程、驱动 agent', en: 'Post, open threads, drive agents' },
    cells: ['y', 'y', 'y', 'n'],
  },
  {
    group: 2,
    label: { zh: '编辑团队空间内容', en: 'Edit team-space content' },
    cells: ['y', 'y', 'y', 'n'],
  },
  {
    group: 2,
    label: { zh: '处理改动提案、项目待办', en: 'Review proposals, project to-dos' },
    cells: ['y', 'y', 'y', 'n'],
  },
  {
    group: 3,
    label: { zh: '项目设置、默认模型、服务商', en: 'Settings, default model, providers' },
    cells: ['y', 'y', 'n', 'n'],
  },
  {
    group: 3,
    label: { zh: '邀请、调整角色、移出成员', en: 'Invite, change roles, remove' },
    cells: ['y', 'p', 'n', 'n'],
  },
  {
    group: 3,
    label: { zh: '释放别人的认领、改记忆文件', en: 'Release others’ claims, edit memory' },
    cells: ['y', 'y', 'n', 'n'],
  },
  {
    group: 3,
    label: { zh: '团队积分充值、成员月度上限', en: 'Top up team credits, member caps' },
    cells: ['y', 'y', 'n', 'n'],
  },
  {
    group: 4,
    label: { zh: '设负责人、删除（归档）项目', en: 'Make owners, delete (archive) project' },
    cells: ['y', 'n', 'n', 'n'],
  },
];

const STEPS: { caption: Bi; ms?: number }[] = [
  {
    caption: {
      zh: '每个项目成员有一个角色。各模块不直接比较角色，而是先把角色折算成四种能力：view、write、manage、delete，再只问“有没有这项能力”。',
      en: 'Every project member has one role. Modules never compare roles directly: a role folds into four capabilities, view, write, manage and delete, and code only asks “has this capability?”.',
    },
    ms: 3400,
  },
  {
    caption: {
      zh: 'view：四种角色都能看项目、时间线、团队空间的文档和文献、项目记忆。访客到这里为止，改东西会被拦下：“访客只能查看，不能修改。”',
      en: 'view: all four roles can see the project, timeline, team documents and papers, and project memory. Guests stop here; any edit is refused with “guests can only view”.',
    },
    ms: 3200,
  },
  {
    caption: {
      zh: 'write：负责人、导师和成员能在协作台和线程里发言、驱动 agent、编辑团队空间、处理改动提案和项目待办。',
      en: 'write: owners, advisors and members can post in the hub and threads, drive agents, edit team space, and handle proposals and project to-dos.',
    },
  },
  {
    caption: {
      zh: 'manage：负责人和导师管项目设置、模型服务商、邀请与角色、别人的认领、记忆文件和团队积分。导师能调整成员角色，但不能动负责人。',
      en: 'manage: owners and advisors handle settings, model providers, invites and roles, others’ claims, memory files and team credits. Advisors can change roles but cannot touch owners.',
    },
    ms: 3400,
  },
  {
    caption: {
      zh: 'delete 只有负责人有：把人设为负责人、降级或移出负责人，以及删除（归档）整个项目。',
      en: 'delete is owner-only: making someone an owner, demoting or removing owners, and deleting (archiving) the whole project.',
    },
  },
  {
    caption: {
      zh: '这些判定都在服务端：网页、API 令牌、入站 MCP、/ws、/collab 走同一套。前端的按钮隐藏只是体验；不是成员一律 404。',
      en: 'All of this is enforced on the server, and the web, API tokens, inbound MCP, /ws and /collab share it. Hidden buttons in the UI are just convenience; non-members always get 404.',
    },
    ms: 3400,
  },
];

export function Permissions() {
  return (
    <DiagramFrame title={{ zh: '角色 × 能力', en: 'Roles × capabilities' }} steps={STEPS}>
      {(s) => <Body step={s.step} narrow={s.narrow} />}
    </DiagramFrame>
  );
}

function CellMark({ v, on, lit }: { v: Cell; on: boolean; lit: boolean }) {
  if (v === 'n')
    return <Minus aria-hidden className="size-3.5 text-faint opacity-60" strokeWidth={2} />;
  return (
    <span
      className={`relative grid size-[20px] place-items-center rounded-full border transition-[border-color,background-color,transform,opacity] duration-500 ${
        on ? 'border-accent text-agent' : 'border-line-strong text-muted'
      }`}
      style={{
        background: on
          ? 'color-mix(in srgb, var(--color-accent) 12%, var(--color-canvas))'
          : 'var(--color-canvas)',
        transform: lit ? 'scale(1)' : 'scale(0.6)',
        opacity: lit ? 1 : 0,
      }}
    >
      <Check className="size-3" strokeWidth={2.6} />
      {v === 'p' && (
        <span className="absolute -right-1.5 -top-1.5 font-mono text-[11px] leading-none text-warning">
          *
        </span>
      )}
    </span>
  );
}

function Body({ step, narrow }: { step: number; narrow: boolean }) {
  const tr = useBi();
  const { lang } = useLang();
  const final = step === STEPS.length - 1;
  const col = narrow ? 'w-[40px]' : 'w-[92px]';
  return (
    <div className={narrow ? 'px-3 py-4' : 'px-5 py-5'}>
      <div className="overflow-hidden rounded-xl border border-line bg-canvas">
        {/* 表头：角色 */}
        <div className="flex items-end border-b border-line px-3 pb-2 pt-2.5">
          <div className="min-w-0 flex-1 text-[11px] text-faint">
            {tr({ zh: '操作', en: 'Action' })}
          </div>
          {ROLES.map((r) => (
            <div key={r.code} className={`${col} shrink-0 text-center`}>
              <div className="truncate text-[12px] font-medium">
                {narrow && lang === 'en' ? r.short : tr(r)}
              </div>
              {!narrow && <div className="font-mono text-[11px] text-faint">{r.code}</div>}
            </div>
          ))}
        </div>
        {/* 能力行 */}
        <div
          className="flex items-center border-b border-line px-3 py-2 transition-colors duration-500"
          style={{
            background:
              step === 0
                ? 'color-mix(in srgb, var(--color-accent) 7%, var(--color-canvas))'
                : 'var(--color-surface)',
          }}
        >
          <div
            className={`min-w-0 flex-1 text-[12px] font-medium ${step === 0 ? 'text-agent' : 'text-muted'}`}
          >
            {tr({ zh: '折算成能力', en: 'Capabilities' })}
          </div>
          {CAPS.map((c, i) => (
            <div key={i} className={`${col} flex shrink-0 justify-center`}>
              {narrow ? (
                <span className="font-mono text-[11px] text-agent">{4 - i}</span>
              ) : (
                <span className="px-1 text-center font-mono text-[10.5px] leading-[14px] text-agent">
                  {tr(c).replace(/ · /gu, ' ')}
                </span>
              )}
            </div>
          ))}
        </div>
        {ROWS.map((r, i) => {
          const lit = step >= r.group;
          const on = step === r.group || final;
          return (
            <div
              key={i}
              className={`flex items-center px-3 py-[7px] transition-[opacity,background-color] duration-500 ${
                i < ROWS.length - 1 ? 'border-b border-line' : ''
              }`}
              style={{
                opacity: lit ? 1 : 0.38,
                background:
                  step === r.group
                    ? 'color-mix(in srgb, var(--color-accent) 6%, var(--color-canvas))'
                    : 'transparent',
              }}
            >
              <div
                className={`min-w-0 flex-1 pr-2 leading-[17px] ${narrow ? 'text-[12px]' : 'text-[12.5px]'}`}
              >
                {tr(r.label)}
              </div>
              {r.cells.map((v, j) => (
                <div key={j} className={`${col} flex shrink-0 justify-center`}>
                  <CellMark v={v} on={on && v !== 'n'} lit={lit} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11.5px] text-muted">
        <span>
          <span className="font-mono text-warning">*</span>{' '}
          {tr({ zh: '不能动负责人', en: 'cannot touch owners' })}
          {narrow && (
            <span className="text-faint">
              {' · '}
              {tr({ zh: '数字 = 能力个数', en: 'number = capability count' })}
            </span>
          )}
        </span>
        <span
          className="rounded-full border border-accent px-2 py-0.5 text-agent transition-opacity duration-500"
          style={{ opacity: final ? 1 : 0 }}
          aria-hidden={!final}
        >
          {tr({ zh: '服务端判定 · 非成员 404', en: 'Server-side · non-members get 404' })}
        </span>
      </div>
    </div>
  );
}
