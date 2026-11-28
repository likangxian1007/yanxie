import { DEFAULT_NOTEBOOK_ENV, type NotebookEnvId } from '@srh/shared';
import manifest from './manifest.generated.json';

/**
 * 计算环境目录：每个环境的名字、用途、主打包，以及从锁文件生成的完整包清单（manifest.generated.json）。
 * 镜像与锁文件在 deploy/kernel/envs/<id>/；改锁文件后运行 node deploy/kernel/envs/gen-manifest.mjs。
 *
 * 预计体积 extraMb：2026-11-25 用 uv 按 Linux x86_64 / Python 3.12 把锁文件实际装一遍量出的
 * 「比共用底层多出的安装体积」（共用底层 524 MB + 基础镜像与中文字体约 230 MB，所有环境共享一份）。
 * R 环境按 Debian trixie 软件包元数据（Installed-Size）累加依赖闭包得出。构建耗时是估算。
 */
export interface EnvDef {
  id: NotebookEnvId;
  name: string;
  summary: string;
  language: 'python' | 'r';
  /** Jupyter 内核名 */
  kernelName: string;
  /** 卡片上显示的代表性包（按顺序） */
  highlights: string[];
  /** 给 agent 的用法提示：一两句，哪些包对应哪些分析 */
  agentHint: string;
  estimate: { extraMb: number; buildMinutes: number };
}

export const ENV_DEFS: EnvDef[] = [
  {
    id: 'general',
    name: '通用数据科学',
    summary: '数据清洗、统计检验、回归、机器学习入门与画图，适合大多数课题。',
    language: 'python',
    kernelName: 'python3',
    highlights: [
      'numpy',
      'pandas',
      'scipy',
      'matplotlib',
      'seaborn',
      'scikit-learn',
      'statsmodels',
    ],
    agentHint:
      'pandas 读写 CSV / Excel / Parquet，scipy.stats 做检验，statsmodels 做回归，scikit-learn 做建模。',
    estimate: { extraMb: 102, buildMinutes: 4 },
  },
  {
    id: 'social',
    name: '社会科学定量',
    summary: '问卷信效度、因子分析、结构方程、面板回归、生存分析，直接读 SPSS / Stata 数据。',
    language: 'python',
    kernelName: 'python3',
    highlights: [
      'statsmodels',
      'linearmodels',
      'pingouin',
      'semopy',
      'factor-analyzer',
      'lifelines',
      'pyreadstat',
    ],
    agentHint:
      '问卷信度用 pingouin.cronbach_alpha；KMO / Bartlett / EFA 用 factor_analyzer；CFA / SEM 用 semopy；' +
      '面板固定效应用 linearmodels.PanelOLS；稳健标准误用 statsmodels 的 cov_type="HC3"；' +
      '读 .sav / .dta 用 pyreadstat（保留变量标签）；生存分析用 lifelines。',
    estimate: { extraMb: 133, buildMinutes: 5 },
  },
  {
    id: 'text',
    name: '文本与社会网络',
    summary: '中文分词、情感倾向、主题模型、词向量、社会网络分析与中文词云。',
    language: 'python',
    kernelName: 'python3',
    highlights: ['jieba', 'snownlp', 'gensim', 'nltk', 'networkx', 'igraph', 'wordcloud'],
    agentHint:
      '中文分词用 jieba（jieba.analyse 提关键词），情感用 snownlp，主题模型 / 词向量用 gensim，' +
      'NLTK 的 punkt_tab、stopwords、wordnet、vader_lexicon 语料已预装；网络分析用 networkx 或 igraph；' +
      '词云 WordCloud 默认就是中文字体（环境变量 FONT_PATH），不用传 font_path。',
    estimate: { extraMb: 212, buildMinutes: 5 },
  },
  {
    id: 'bio',
    name: '生命医学',
    summary: '单细胞分析、差异表达、序列处理与生存分析。',
    language: 'python',
    kernelName: 'python3',
    highlights: ['scanpy', 'anndata', 'pydeseq2', 'biopython', 'lifelines', 'leidenalg'],
    agentHint:
      '单细胞流程用 scanpy（聚类 sc.tl.leiden(flavor="igraph")），差异表达用 pydeseq2，序列用 biopython，' +
      '生存分析用 lifelines。内核只能访问 PyPI，scanpy.datasets 等需要下载数据的函数用不了，数据请上传到课题文件。',
    estimate: { extraMb: 340, buildMinutes: 7 },
  },
  {
    id: 'chem',
    name: '化学与材料',
    summary: '分子描述符、晶体结构、原子模拟、小体系量子化学与分子动力学轨迹分析。',
    language: 'python',
    kernelName: 'python3',
    highlights: ['rdkit', 'ase', 'pymatgen', 'pyscf', 'mdanalysis'],
    agentHint:
      '分子用 rdkit，原子模拟用 ase，晶体结构与对称性用 pymatgen，量子化学用 pyscf（内存上限 2 GB，' +
      '只适合小分子小基组），轨迹分析用 MDAnalysis。Materials Project 等在线数据库连不上。',
    estimate: { extraMb: 413, buildMinutes: 7 },
  },
  {
    id: 'ml',
    name: '机器学习',
    summary: 'PyTorch（CPU）、Transformers、XGBoost 与 LightGBM，适合中小规模模型。',
    language: 'python',
    kernelName: 'python3',
    highlights: ['torch', 'torchvision', 'transformers', 'xgboost-cpu', 'lightgbm', 'scikit-learn'],
    agentHint:
      'PyTorch 是 CPU 版（没有 GPU），内核 2 核 2 GB；Transformers 不能从 Hugging Face 下载预训练模型，' +
      '只能用随机初始化或用户上传的权重；表格数据优先用 xgboost / lightgbm。',
    estimate: { extraMb: 916, buildMinutes: 10 },
  },
  {
    id: 'r',
    name: 'R 统计',
    summary: '用 R 做混合模型、面板数据、结构方程和量表分析，ggplot2 出图。',
    language: 'r',
    kernelName: 'ir',
    highlights: ['lme4', 'plm', 'lavaan', 'psych', 'ggplot2', 'haven', 'emmeans'],
    agentHint:
      '这是 R 内核（IRkernel），单元格写 R 代码。混合模型用 lme4 / lmerTest，面板用 plm，SEM / CFA 用 lavaan，' +
      '信度用 psych::alpha，读 SPSS 用 haven，画图用 ggplot2（中文字体用 theme(text = element_text(family = "Noto Sans CJK SC"))）。' +
      'install.packages() 连不上 CRAN，只能用预装的包；srh.log_metric 只在 Python 环境里有。',
    estimate: { extraMb: 453, buildMinutes: 6 },
  },
];

interface ManifestEnv {
  lockHash: string;
  direct: string[];
  python: [string, string][];
  apt: [string, string][];
}

const MANIFEST = (manifest as unknown as { envs: Record<string, ManifestEnv> }).envs;

export function envDef(id: string | null | undefined): EnvDef {
  return ENV_DEFS.find((e) => e.id === id) ?? ENV_DEFS.find((e) => e.id === DEFAULT_NOTEBOOK_ENV)!;
}

export function envManifest(id: NotebookEnvId): ManifestEnv {
  const m = MANIFEST[id];
  if (!m)
    throw new Error(`计算环境 ${id} 没有包清单，运行 node deploy/kernel/envs/gen-manifest.mjs`);
  return m;
}

/** R 包的 Debian 包名 r-cran-xxx → R 包名（大小写以 highlights 里的为准） */
export function rPackageName(debName: string): string | null {
  return debName.startsWith('r-cran-') ? debName.slice('r-cran-'.length) : null;
}
