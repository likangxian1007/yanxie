import { z } from 'zod';
import { ActorRef } from './entities';

/**
 * 项目待办（长期账本）：成员被欠下的结果，不是进度清单。
 * 线程开工时协调者自动记一条；agent 交付时附上完成依据再打勾，上下文压缩后也不会丢。
 * 与已下线的看板待办（`todos` / `todo.*`）无关，路径和事件都用 `project-todos` / `project_todo.*`。
 */
export const PROJECT_TODO_STATUSES = ['open', 'doing', 'blocked', 'done', 'dropped'] as const;
export const ProjectTodoStatus = z.enum(PROJECT_TODO_STATUSES);
export type ProjectTodoStatus = z.infer<typeof ProjectTodoStatus>;

/** 未完成的三种状态 */
export const PROJECT_TODO_OPEN_STATUSES: readonly ProjectTodoStatus[] = [
  'open',
  'doing',
  'blocked',
];
export function isOpenTodoStatus(status: ProjectTodoStatus): boolean {
  return PROJECT_TODO_OPEN_STATUSES.includes(status);
}

export const PROJECT_TODO_TEXT_MAX = 300;
export const PROJECT_TODO_NOTE_MAX = 1000;
/** 一个项目最多这么多条未完成的待办 */
export const PROJECT_TODO_OPEN_LIMIT = 300;

export const ProjectTodo = z.object({
  id: z.string(),
  projectId: z.string(),
  /** 所属线程；null = 整个项目（协调者的） */
  threadId: z.string().nullable(),
  text: z.string(),
  status: ProjectTodoStatus,
  /** 在等什么 / 为什么放弃 */
  note: z.string().nullable(),
  /** 完成依据：成员拿到了什么 */
  evidence: z.string().nullable(),
  /** 提出这件事的成员 */
  requestedBy: z.string().nullable(),
  createdBy: ActorRef,
  /** 线程开工时自动记下的 */
  auto: z.boolean(),
  /** 成员提出它的那条消息 */
  messageId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  doneAt: z.string().nullable(),
});
export type ProjectTodo = z.infer<typeof ProjectTodo>;

export const ProjectTodoCreateInput = z.object({
  text: z.string().trim().min(1).max(PROJECT_TODO_TEXT_MAX),
  threadId: z.string().nullable().optional(),
  note: z.string().trim().max(PROJECT_TODO_NOTE_MAX).optional(),
});
export type ProjectTodoCreateInput = z.infer<typeof ProjectTodoCreateInput>;

/** 改状态 / 文字 / 备注 / 依据。标记完成必须有依据（本次传入或已有）。 */
export const ProjectTodoUpdateInput = z.object({
  status: ProjectTodoStatus.optional(),
  text: z.string().trim().min(1).max(PROJECT_TODO_TEXT_MAX).optional(),
  /** "" 清空 */
  note: z.string().trim().max(PROJECT_TODO_NOTE_MAX).optional(),
  evidence: z.string().trim().max(PROJECT_TODO_NOTE_MAX).optional(),
});
export type ProjectTodoUpdateInput = z.infer<typeof ProjectTodoUpdateInput>;

export const ProjectTodoListQuery = z.object({
  /** 只看某线程；`none` = 不属于任何线程的 */
  threadId: z.string().optional(),
  /** open（默认全部）：open / doing / blocked；done：done / dropped */
  status: z.enum(['all', 'open', 'done']).optional(),
});
export type ProjectTodoListQuery = z.infer<typeof ProjectTodoListQuery>;

export const PROJECT_TODO_EVENT_PAYLOADS = {
  'project_todo.created': ProjectTodo,
  'project_todo.updated': ProjectTodo,
  'project_todo.deleted': z.object({ id: z.string(), threadId: z.string().nullable() }),
} as const;

/** 辅助面板的标签：线程固定在最前，其余可以隐藏和排序（跟账号走） */
export const PANEL_VIEW_IDS = ['threads', 'todos', 'activity', 'usage', 'outputs'] as const;
/** 默认不显示、要从「+」里添加的标签（以前存过偏好的账号也按这个补上） */
export const PANEL_VIEW_HIDDEN_BY_DEFAULT: readonly PanelViewId[] = ['outputs'];
export const PanelViewId = z.enum(PANEL_VIEW_IDS);
export type PanelViewId = z.infer<typeof PanelViewId>;
export const PanelViewPref = z.object({ id: PanelViewId, shown: z.boolean() });
export type PanelViewPref = z.infer<typeof PanelViewPref>;

/** 跟账号走的界面偏好（GET / PUT /auth/me/ui-prefs） */
export const UiPrefs = z.object({
  panelViews: z.array(PanelViewPref).max(PANEL_VIEW_IDS.length).nullable(),
});
export type UiPrefs = z.infer<typeof UiPrefs>;
export const UiPrefsUpdateInput = z.object({
  panelViews: z.array(PanelViewPref).max(PANEL_VIEW_IDS.length).nullable().optional(),
});
export type UiPrefsUpdateInput = z.infer<typeof UiPrefsUpdateInput>;
