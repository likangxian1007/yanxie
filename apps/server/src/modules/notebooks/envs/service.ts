import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import {
  DEFAULT_NOTEBOOK_ENV,
  NotebookEnvId,
  type ActorRef,
  type NotebookEnv,
  type NotebookEnvCheck,
  type NotebookEnvDetail,
  type NotebookEnvList,
  type NotebookEnvPackage,
  type NotebookEnvSelfTest,
} from '@srh/shared';
import type { AppContext } from '../../../context';
import { notebookProjectSettings } from '../../../db/schema';
import type { KernelHost } from '../kernel/host';
import { DockerHost } from '../kernel/host';
import { ENV_DEFS, envDef, envManifest, rPackageName, type EnvDef } from './catalog';

/**
 * 计算环境的状态：镜像在不在、自检报告（「已自检 · 日期」、检查项、图、实测包版本）。
 *
 * 自检报告来源：
 *   docker  模式：镜像标签 srh.env.report（build-env.sh 写入，gzip + base64 的 JSON）
 *   gateway 模式：KERNEL_ENV_REPORT_DIR/<环境>.json（本地开发；selftest.py --out 生成）
 */

/** deploy/kernel/selftest/srh_selftest.py 写出的报告 */
export interface EnvReport {
  schema: number;
  env: string;
  at: string;
  passed: boolean;
  durationMs: number;
  python: string;
  r?: string;
  local?: string | null;
  checks: NotebookEnvCheck[];
  figure: { title: string; png: string } | null;
  packages: [string, string][];
  rPackages?: [string, string][];
}

interface EnvState {
  available: boolean;
  report: EnvReport | null;
  buildSeconds: number | null;
  imageMb: number | null;
}

/** 底层设施包：不算「主打包」，但仍在完整清单里 */
const INFRA = new Set([
  'jupyter-kernel-gateway',
  'ipykernel',
  'ipywidgets',
  'tqdm',
  'pyarrow',
  'openpyxl',
]);

// 报告按镜像 ID 缓存（镜像不变报告就不变）；本地文件按路径 + 修改时间缓存
const imageCache = new Map<string, EnvState>();
const CACHE_MS = 60_000;
let snapshot: { at: number; host: KernelHost | null; states: Map<NotebookEnvId, EnvState> } | null =
  null;

export function decodeReportLabel(label: string | undefined): EnvReport | null {
  if (!label) return null;
  try {
    return JSON.parse(gunzipSync(Buffer.from(label, 'base64')).toString('utf8')) as EnvReport;
  } catch {
    return null;
  }
}

async function dockerState(host: DockerHost, env: NotebookEnvId): Promise<EnvState> {
  const image = await host.resolveImage(env).catch(() => null);
  if (!image) return { available: false, report: null, buildSeconds: null, imageMb: null };
  const cached = imageCache.get(image.id);
  if (cached) return cached;
  let state: EnvState = { available: true, report: null, buildSeconds: null, imageMb: null };
  try {
    const res = await host.docker.request('GET', `/images/${encodeURIComponent(image.id)}/json`);
    if (res.status === 200) {
      const j = JSON.parse(res.body.toString('utf8')) as {
        Size?: number;
        Config?: { Labels?: Record<string, string> | null };
      };
      const labels = j.Config?.Labels ?? {};
      const secs = Number(labels['srh.env.buildSeconds']);
      state = {
        available: true,
        report: decodeReportLabel(labels['srh.env.report']),
        buildSeconds: Number.isFinite(secs) && secs > 0 ? secs : null,
        imageMb: j.Size ? Math.round(j.Size / 1024 / 1024) : null,
      };
    }
  } catch {
    /* 读不到标签：当作没有报告 */
  }
  imageCache.set(image.id, state);
  return state;
}

async function fileState(dir: string, env: NotebookEnvId): Promise<EnvState> {
  let report: EnvReport | null = null;
  if (dir) {
    try {
      report = JSON.parse(await readFile(join(dir, `${env}.json`), 'utf8')) as EnvReport;
    } catch {
      report = null;
    }
  }
  return { available: true, report, buildSeconds: null, imageMb: null };
}

/** 所有环境的状态（短缓存：列表页、agent 工具频繁读） */
export async function envStates(
  ctx: AppContext,
  host: KernelHost | null,
): Promise<Map<NotebookEnvId, EnvState>> {
  if (snapshot && snapshot.host === host && Date.now() - snapshot.at < CACHE_MS)
    return snapshot.states;
  const states = new Map<NotebookEnvId, EnvState>();
  for (const def of ENV_DEFS) {
    if (!host)
      states.set(def.id, { available: false, report: null, buildSeconds: null, imageMb: null });
    else if (host instanceof DockerHost) states.set(def.id, await dockerState(host, def.id));
    else states.set(def.id, await fileState(ctx.config.KERNEL_ENV_REPORT_DIR, def.id));
  }
  snapshot = { at: Date.now(), host, states };
  return states;
}

/** 测试用：清掉缓存 */
export function resetEnvStateCache() {
  snapshot = null;
  imageCache.clear();
}

function selfTestOf(state: EnvState): NotebookEnvSelfTest {
  const r = state.report;
  const base = { buildSeconds: state.buildSeconds, imageMb: state.imageMb };
  if (!r) {
    return {
      status: state.available ? 'unknown' : 'missing',
      at: null,
      total: 0,
      passed: 0,
      durationMs: null,
      python: null,
      r: null,
      local: null,
      ...base,
    };
  }
  return {
    status: r.passed ? 'passed' : 'failed',
    at: r.at,
    total: r.checks.length,
    passed: r.checks.filter((c) => c.ok).length,
    durationMs: r.durationMs ?? null,
    python: r.python ?? null,
    r: r.r ?? null,
    local: r.local ?? null,
    ...base,
  };
}

/** 环境的完整包清单：锁文件为准，自检报告里有实测版本时用实测的 */
export function envPackages(def: EnvDef, report: EnvReport | null = null): NotebookEnvPackage[] {
  const m = envManifest(def.id);
  const direct = new Set(m.direct.filter((n) => !INFRA.has(n)));
  const measured = new Map((report?.packages ?? []).map(([n, v]) => [n, v]));
  const out: NotebookEnvPackage[] = m.python.map(([name, version]) => ({
    name,
    version: measured.get(name) ?? version,
    kind: 'python' as const,
    key: direct.has(name),
  }));
  if (def.language === 'r') {
    const measuredR = new Map((report?.rPackages ?? []).map(([n, v]) => [n, v]));
    for (const [deb, version] of m.apt) {
      const r = rPackageName(deb);
      if (deb === 'r-base-core') {
        out.push({ name: 'R', version: report?.r ?? debUpstream(version), kind: 'r', key: true });
      } else if (r) {
        const shown = def.highlights.find((h) => h.toLowerCase() === r) ?? r;
        out.push({
          name: shown,
          version: measuredR.get(r) ?? debUpstream(version),
          kind: 'r',
          key: true,
        });
      } else {
        out.push({ name: deb, version, kind: 'system', key: false });
      }
    }
    for (const p of out) if (p.kind === 'python') p.key = false;
  }
  return out.sort(
    (a, b) =>
      Number(b.key) - Number(a.key) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
  );
}

/** Debian 版本号 → 上游版本：1:2.4.12-1 → 2.4.12，1.10.7+dfsg-1 → 1.10.7 */
export function debUpstream(version: string): string {
  const noEpoch = version.replace(/^\d+:/, '');
  const i = noEpoch.lastIndexOf('-');
  return (i > 0 ? noEpoch.slice(0, i) : noEpoch).replace(/\+dfsg.*$/, '');
}

function highlightsOf(def: EnvDef, pkgs: NotebookEnvPackage[]) {
  const by = new Map(pkgs.map((p) => [p.name.toLowerCase(), p.version]));
  return def.highlights.map((name) => ({ name, version: by.get(name.toLowerCase()) ?? '' }));
}

export function toEnv(def: EnvDef, state: EnvState): NotebookEnv {
  const pkgs = envPackages(def, state.report);
  return {
    id: def.id,
    name: def.name,
    summary: def.summary,
    language: def.language,
    highlights: highlightsOf(def, pkgs),
    packageCount: pkgs.length,
    estimate: def.estimate,
    selfTest: selfTestOf(state),
    available: state.available,
  };
}

export function toEnvDetail(def: EnvDef, state: EnvState): NotebookEnvDetail {
  const r = state.report;
  return {
    ...toEnv(def, state),
    packages: envPackages(def, r),
    checks: r?.checks ?? [],
    figure: r?.figure
      ? { title: r.figure.title, src: `data:image/png;base64,${r.figure.png}` }
      : null,
  };
}

export async function projectDefaultEnv(
  ctx: AppContext,
  projectId: string,
): Promise<NotebookEnvId> {
  const [row] = await ctx.db.db
    .select({ env: notebookProjectSettings.defaultEnv })
    .from(notebookProjectSettings)
    .where(eq(notebookProjectSettings.projectId, projectId));
  const parsed = NotebookEnvId.safeParse(row?.env);
  return parsed.success ? parsed.data : DEFAULT_NOTEBOOK_ENV;
}

export async function setProjectDefaultEnv(
  ctx: AppContext,
  projectId: string,
  env: NotebookEnvId,
  actor: ActorRef,
) {
  const now = new Date();
  await ctx.db.db
    .insert(notebookProjectSettings)
    .values({ projectId, defaultEnv: env, updatedBy: actor, updatedAt: now })
    .onConflictDoUpdate({
      target: notebookProjectSettings.projectId,
      set: { defaultEnv: env, updatedBy: actor, updatedAt: now },
    });
}

export async function listEnvs(
  ctx: AppContext,
  host: KernelHost | null,
  projectId: string,
): Promise<NotebookEnvList> {
  const states = await envStates(ctx, host);
  return {
    defaultEnv: await projectDefaultEnv(ctx, projectId),
    envs: ENV_DEFS.map((d) => toEnv(d, states.get(d.id)!)),
  };
}

export async function getEnvDetail(
  ctx: AppContext,
  host: KernelHost | null,
  env: NotebookEnvId,
): Promise<NotebookEnvDetail> {
  const states = await envStates(ctx, host);
  return toEnvDetail(envDef(env), states.get(env)!);
}

/** 在哪些环境里预装了这个包（agent 遇到 ModuleNotFoundError 时给建议） */
export function envsWithPackage(name: string): NotebookEnvId[] {
  const n = name.toLowerCase().replace(/_/g, '-');
  return ENV_DEFS.filter((d) => {
    const m = envManifest(d.id);
    return m.python.some(([p]) => p === n) || m.apt.some(([p]) => rPackageName(p) === n);
  }).map((d) => d.id);
}
