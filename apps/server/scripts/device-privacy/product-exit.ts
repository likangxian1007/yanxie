import { writeSync } from 'node:fs';
import process from 'node:process';

export const PRODUCT_EXIT_GRACE_MS = 20_000;

function terminateStalledProcess(phase: string): void {
  try {
    const resources = process.getActiveResourcesInfo().join(', ');
    writeSync(2, `已提交单样本回执，退出等待超时（${phase}；活动资源：${resources || '无'}）\n`);
  } finally {
    process.exit(process.exitCode ?? 0);
  }
}

/** Call only after the attempt receipt and the canonical receipt have both been published. */
export function watchCommittedProductExit(
  scope: { status: 'completed' | 'failed'; cases: number; interactive: boolean },
  phase: () => string,
  onStall = terminateStalledProcess,
) {
  if (scope.status !== 'completed' || scope.cases !== 1 || scope.interactive) return undefined;
  // Natural exit wins. A cleanup promise or retained resource must not hold a matrix slot forever.
  return setTimeout(() => onStall(phase()), PRODUCT_EXIT_GRACE_MS).unref();
}
