/** tools/compute-node/index.mjs 的类型声明（只给 apps/server 的测试用） */
import type { Server } from 'node:http';

export const AGENT_VERSION: string;
export const GATEWAY_PORT: number;
export const TEMPLATE_SCRIPT: string;
export const TEMPLATE_BENCHMARK: string;
export const PY_RUNNER: string;
export const PY_BENCHMARK: string;
export function parseArgs(argv: string[]): Record<string, string | true>;
export function parseServiceArg(
  kind: string,
  spec: string,
): { kind: string; baseUrl: string; model: string | null; device: string | null };
export function loadConfig(argv?: string[], env?: Record<string, string | undefined>): NodeConfig;
export function templateList(jobs: Record<string, unknown>): {
  name: string;
  description?: string;
  params: { name: string; required: boolean; label?: string }[];
}[];
export function buildJobCommand(
  jobs: Record<string, unknown>,
  name: string,
  params?: Record<string, string>,
): { cmd: string; args: string[]; cwd: string | null; timeoutSec: number };
export function parseWindowsSample(
  state: { winGpus?: unknown; npu?: number | null; onBattery?: boolean | null },
  line: string,
): void;

export interface NodeConfig {
  server: string;
  token: string;
  allowScripts: boolean;
  maxCores: number | null;
  dataDirs: string[];
  workRoot: string;
  keepWorkDirs: boolean;
  pythonPath?: string | null;
  pythonInfo?: {
    version: string;
    numpy: string | null;
    scipy: string | null;
    blas: string | null;
    mkl: boolean;
  } | null;
  services: {
    kind: string;
    baseUrl: string;
    model: string | null;
    device: string | null;
    apiKey?: string | null;
  }[];
  gateway: {
    enabled: boolean;
    port: number;
    origins: string[];
    whisperUrl: string | null;
    whisperModel: string | null;
    whisperDevice: string | null;
  };
  [k: string]: unknown;
}

export function detectPython(
  preferred?: string | null,
): Promise<{ path: string; info: NonNullable<NodeConfig['pythonInfo']> } | null>;
export function scrubEnv(
  env: Record<string, string | undefined>,
): Record<string, string | undefined>;
export function resolveDataPath(dataDirs: string[], p: string): Promise<string>;
export function scienceTemplates(
  cfg: Partial<NodeConfig>,
): { name: string; description: string; params: [] }[];
export function runScience(
  cfg: Partial<NodeConfig>,
  msg: { template: string; payload?: Record<string, unknown> },
  hooks: { log: (stream: string, text: string) => void; started?: (child: unknown) => void },
): Promise<{
  result: {
    metrics: Record<string, unknown>;
    results: unknown[];
    files: unknown[];
    benchmark?: unknown;
  };
  exitCode: number;
  status: 'succeeded' | 'failed';
  error: string | null;
}>;
export function gatewayKeyFromTokenHash(tokenHash: string): Buffer;
export function gatewayKeyFromNodeToken(token: string): Buffer;
export function verifyGatewayToken(
  token: string | undefined,
  key: Buffer | null,
  now?: number,
): { nodeId: string; userId: string; exp: number } | null;
export function createGateway(deps: {
  cfg: Partial<NodeConfig> & { gateway: NodeConfig['gateway'] };
  key: () => Buffer | null;
  services: () => NodeConfig['services'];
  health: () => unknown;
  runJob: (body: unknown) => unknown;
  getJob: (id: string) => unknown;
}): Server;
export function localJobRunner(
  cfg: Partial<NodeConfig>,
  cap?: number,
): {
  runJob: (body: Record<string, unknown>) => { id: string; status: string };
  getJob: (id: string) => unknown;
};
export function fitResult<T extends { files: unknown[]; results: unknown[] }>(
  result: T,
  note?: (text: string) => void,
  max?: number,
): T;
