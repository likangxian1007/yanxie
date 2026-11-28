import type { NotebookEnvId } from '@srh/shared';
import { useNotebookEnvs } from '../../api';
import { envName } from './env-meta';

/** Notebook 工具栏和单元格用的环境名与语言（环境列表还没加载时按 id 推断） */
export function useEnvLabel(pid: string, env: NotebookEnvId) {
  const info = useNotebookEnvs(pid).data?.envs.find((e) => e.id === env);
  const language: 'python' | 'r' = info?.language ?? (env === 'r' ? 'r' : 'python');
  const label = info ? envName(info) : language === 'r' ? 'R' : 'Python 3';
  return { label, language };
}
