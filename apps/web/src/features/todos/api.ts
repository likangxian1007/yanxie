import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AnyProjectEvent,
  ProjectTodo,
  ProjectTodoCreateInput,
  ProjectTodoUpdateInput,
} from '@srh/shared';
import { api } from '@/lib/api';
import { useProjectEvent } from '@/lib/realtime';
import { removeTodo, upsertTodo } from './todo-logic';

/** 项目待办账本（API.md §2.27）：整个项目一份列表，线程视图在前端筛。 */
export const todoKeys = {
  project: (projectId: string) => ['p', projectId, 'project-todos'] as const,
};

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/project-todos`;

/** 把 project_todo.* 事件写进缓存 */
export function applyTodoEvent(
  setList: (fn: (list: ProjectTodo[] | undefined) => ProjectTodo[] | undefined) => void,
  event: AnyProjectEvent,
) {
  if (event.type === 'project_todo.created' || event.type === 'project_todo.updated')
    setList((list) => upsertTodo(list, event.payload));
  else if (event.type === 'project_todo.deleted')
    setList((list) => removeTodo(list, event.payload.id));
}

export function useProjectTodos(projectId: string) {
  const qc = useQueryClient();
  const key = todoKeys.project(projectId);
  useProjectEvent(projectId, (event) =>
    applyTodoEvent((fn) => qc.setQueryData<ProjectTodo[]>(key, fn), event),
  );
  return useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.get<ProjectTodo[]>(base(projectId), { signal }),
    // 接口异常或旧服务器返回非数组时按空列表处理，不让线程头部整块崩掉
    select: (data) => (Array.isArray(data) ? data : []),
    staleTime: 30_000,
    enabled: !!projectId,
  });
}

export function useTodoMutations(projectId: string) {
  const qc = useQueryClient();
  const key = todoKeys.project(projectId);
  const put = (todo: ProjectTodo) =>
    qc.setQueryData<ProjectTodo[]>(key, (list) => upsertTodo(list, todo));
  const add = useMutation({
    mutationFn: (input: ProjectTodoCreateInput) => api.post<ProjectTodo>(base(projectId), input),
    onSuccess: put,
  });
  const update = useMutation({
    mutationFn: ({ id, ...input }: ProjectTodoUpdateInput & { id: string }) =>
      api.patch<ProjectTodo>(`${base(projectId)}/${encodeURIComponent(id)}`, input),
    onSuccess: put,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`${base(projectId)}/${encodeURIComponent(id)}`),
    onSuccess: (_r, id) => qc.setQueryData<ProjectTodo[]>(key, (list) => removeTodo(list, id)),
  });
  return { add, update, remove };
}
