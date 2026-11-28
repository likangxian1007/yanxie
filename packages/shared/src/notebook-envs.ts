import { z } from 'zod';

/**
 * Notebook 计算环境：预装好某个领域软件的内核镜像。归属：modules/notebooks。端点见 API.md §2.13.1。
 *
 * 每个环境一个镜像（deploy/kernel/envs/<id>/），版本由锁文件固定，构建最后一步跑自检；
 * 自检报告（导入、小计算、出一张带中文的图）打进镜像标签，服务端读出来给界面和 agent。
 * 同一课题里不同环境各起一个容器，共用课题数据卷（/home/jovyan/work）。
 */
export const NOTEBOOK_ENV_IDS = ['general', 'social', 'text', 'bio', 'chem', 'ml', 'r'] as const;
export const NotebookEnvId = z.enum(NOTEBOOK_ENV_IDS);
export type NotebookEnvId = z.infer<typeof NotebookEnvId>;
export const DEFAULT_NOTEBOOK_ENV: NotebookEnvId = 'general';

export const NotebookEnvCheck = z.object({
  name: z.string(),
  ok: z.boolean(),
  /** 耗时（毫秒） */
  ms: z.number(),
  /** 一行结果，例如「α = 0.812」 */
  detail: z.string(),
});
export type NotebookEnvCheck = z.infer<typeof NotebookEnvCheck>;

/**
 * 自检结果。status：
 *   passed   最近一次构建自检全部通过
 *   failed   有检查项没通过（构建会失败，所以只会出现在本机验证报告里）
 *   missing  服务器上还没有这个环境的镜像
 *   unknown  镜像在，但没有自检报告（旧方式构建的镜像）
 */
export const NotebookEnvSelfTest = z.object({
  status: z.enum(['passed', 'failed', 'missing', 'unknown']),
  /** 自检时间（ISO） */
  at: z.string().nullable(),
  /** 检查项数 / 通过数 */
  total: z.number().int(),
  passed: z.number().int(),
  durationMs: z.number().nullable(),
  python: z.string().nullable(),
  /** R 版本（只有 R 环境有） */
  r: z.string().nullable(),
  /** 不是镜像构建时的自检，而是本机虚拟环境里跑的验证时，写明在哪里跑的 */
  local: z.string().nullable(),
  /** 镜像构建耗时（秒，build-env.sh 记在标签里） */
  buildSeconds: z.number().nullable(),
  /** 镜像大小（MB，含与其他环境共用的层） */
  imageMb: z.number().nullable(),
});
export type NotebookEnvSelfTest = z.infer<typeof NotebookEnvSelfTest>;

/** 环境概要（列表用） */
export const NotebookEnv = z.object({
  id: NotebookEnvId,
  name: z.string(),
  /** 一句话：适合做什么 */
  summary: z.string(),
  /** 内核语言 */
  language: z.enum(['python', 'r']),
  /** 代表性的包（界面卡片上显示），带锁定版本 */
  highlights: z.array(z.object({ name: z.string(), version: z.string() })),
  /** 锁文件里的包数（Python 包 + R / 系统包） */
  packageCount: z.number().int(),
  /** 预计镜像大小与构建耗时（规划用；实际构建后以 selfTest 里的实测为准） */
  estimate: z.object({ extraMb: z.number(), buildMinutes: z.number() }),
  selfTest: NotebookEnvSelfTest,
  /** 服务器上能不能用（镜像已构建；本地网关模式下始终为 true） */
  available: z.boolean(),
});
export type NotebookEnv = z.infer<typeof NotebookEnv>;

export const NotebookEnvPackage = z.object({
  name: z.string(),
  version: z.string(),
  /** python = PyPI 包；r = R 包；system = Debian 系统包 */
  kind: z.enum(['python', 'r', 'system']),
  /** 是不是这个环境的主打包（requirements.in 里直接写的） */
  key: z.boolean(),
});
export type NotebookEnvPackage = z.infer<typeof NotebookEnvPackage>;

/** 环境详情：完整包清单、自检项目和自检出的图 */
export const NotebookEnvDetail = NotebookEnv.extend({
  packages: z.array(NotebookEnvPackage),
  checks: z.array(NotebookEnvCheck),
  /** 自检出的图：data:image/png;base64,… */
  figure: z.object({ title: z.string(), src: z.string() }).nullable(),
});
export type NotebookEnvDetail = z.infer<typeof NotebookEnvDetail>;

export const NotebookEnvList = z.object({
  /** 本课题新建 Notebook 的默认环境 */
  defaultEnv: NotebookEnvId,
  envs: z.array(NotebookEnv),
});
export type NotebookEnvList = z.infer<typeof NotebookEnvList>;

export const NotebookEnvDefaultInput = z.object({ env: NotebookEnvId });
export type NotebookEnvDefaultInput = z.input<typeof NotebookEnvDefaultInput>;
