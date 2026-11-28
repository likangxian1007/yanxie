import { TodosView } from '@/features/todos/components/Todos';

export function RightPanelTodos({ projectId }: { projectId: string }) {
  return <TodosView projectId={projectId} />;
}
