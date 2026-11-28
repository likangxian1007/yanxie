import {
  Atom,
  Brain,
  ChartColumn,
  Dna,
  MessagesSquare,
  Sigma,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { NotebookEnv, NotebookEnvId, NotebookEnvSelfTest } from '@srh/shared';
import { tr } from '@/lib/i18n';

/** 计算环境的图标（名字和说明由服务端给，界面只决定图标） */
export const ENV_ICON: Record<NotebookEnvId, LucideIcon> = {
  general: ChartColumn,
  social: Users,
  text: MessagesSquare,
  bio: Dna,
  chem: Atom,
  ml: Brain,
  r: Sigma,
};

/** 环境名、说明在服务端是中文，英文界面用这里的翻译（tr 的 key 与服务端原文相同） */
export function envName(env: Pick<NotebookEnv, 'name'>): string {
  return tr(env.name);
}
export function envSummary(env: Pick<NotebookEnv, 'summary'>): string {
  return tr(env.summary);
}

// 服务端原文登记到词典（dictionary.test 只认字面量 tr()）
export const ENV_TEXTS = [
  tr('通用数据科学'),
  tr('社会科学定量'),
  tr('文本与社会网络'),
  tr('生命医学'),
  tr('化学与材料'),
  tr('机器学习'),
  tr('R 统计'),
  tr('数据清洗、统计检验、回归、机器学习入门与画图，适合大多数课题。'),
  tr('问卷信效度、因子分析、结构方程、面板回归、生存分析，直接读 SPSS / Stata 数据。'),
  tr('中文分词、情感倾向、主题模型、词向量、社会网络分析与中文词云。'),
  tr('单细胞分析、差异表达、序列处理与生存分析。'),
  tr('分子描述符、晶体结构、原子模拟、小体系量子化学与分子动力学轨迹分析。'),
  tr('PyTorch（CPU）、Transformers、XGBoost 与 LightGBM，适合中小规模模型。'),
  tr('用 R 做混合模型、面板数据、结构方程和量表分析，ggplot2 出图。'),
];

/** 2026-11-25 这样的日期（「已自检 · 日期」用） */
export function shortDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export type SelfTestTone = 'success' | 'warning' | 'danger' | 'neutral';

/** 自检状态的一行文字和色调 */
export function selfTestLabel(st: NotebookEnvSelfTest): { text: string; tone: SelfTestTone } {
  switch (st.status) {
    case 'passed':
      return {
        text: st.local
          ? tr('本机验证 · {date}', { date: shortDate(st.at) })
          : tr('已自检 · {date}', { date: shortDate(st.at) }),
        tone: st.local ? 'warning' : 'success',
      };
    case 'failed':
      return { text: tr('自检未通过 · {date}', { date: shortDate(st.at) }), tone: 'danger' };
    case 'missing':
      return { text: tr('服务器未安装'), tone: 'neutral' };
    default:
      return { text: tr('未自检'), tone: 'neutral' };
  }
}

/** 预计占用：比共用底层多出的部分 */
export function formatMb(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}
