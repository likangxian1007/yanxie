import { ProjectTodoCreateInput, ProjectTodoListQuery, ProjectTodoUpdateInput } from '@srh/shared';
import { parse } from '../../lib/http';
import { requireProject } from '../auth/guard';
import type { ModuleDef } from '../types';
import {
  createProjectTodo,
  deleteProjectTodo,
  listProjectTodos,
  updateProjectTodo,
} from './service';

/**
 * 项目待办账本（API.md §2.27）。成员和 agent 都能记、改；只有成员能删。
 *
 *   GET    /projects/:projectId/project-todos            ?threadId=&status=all|open|done
 *   POST   /projects/:projectId/project-todos            ProjectTodoCreateInput → 201 ProjectTodo
 *   PATCH  /projects/:projectId/project-todos/:todoId    ProjectTodoUpdateInput（完成须带依据）
 *   DELETE /projects/:projectId/project-todos/:todoId    204
 */
type P = { projectId: string };
type PT = P & { todoId: string };

export const projectTodosModule: ModuleDef = {
  name: 'project-todos',
  owner: 'backend',
  register(app) {
    const ctx = app.ctx;

    app.get<{ Params: P }>('/projects/:projectId/project-todos', async (req) => {
      await requireProject(req, req.params.projectId, 'view');
      const q = parse(ProjectTodoListQuery, req.query ?? {});
      return listProjectTodos(ctx, req.params.projectId, {
        threadId: q.threadId === 'none' ? null : q.threadId,
        status: q.status,
      });
    });

    app.post<{ Params: P }>('/projects/:projectId/project-todos', async (req, reply) => {
      const { user, actor } = await requireProject(req, req.params.projectId, 'write');
      const input = parse(ProjectTodoCreateInput, req.body);
      const { todo, created } = await createProjectTodo(ctx, actor, req.params.projectId, {
        text: input.text,
        threadId: input.threadId ?? null,
        note: input.note,
        requestedBy: user.id,
      });
      return reply.status(created ? 201 : 200).send(todo);
    });

    app.patch<{ Params: PT }>('/projects/:projectId/project-todos/:todoId', async (req) => {
      const { actor } = await requireProject(req, req.params.projectId, 'write');
      const input = parse(ProjectTodoUpdateInput, req.body ?? {});
      return updateProjectTodo(ctx, actor, req.params.projectId, req.params.todoId, input);
    });

    app.delete<{ Params: PT }>('/projects/:projectId/project-todos/:todoId', async (req, reply) => {
      const { actor } = await requireProject(req, req.params.projectId, 'write');
      await deleteProjectTodo(ctx, actor, req.params.projectId, req.params.todoId);
      return reply.status(204).send();
    });
  },
};
