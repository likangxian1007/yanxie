import { spawn } from 'node:child_process';
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import { mkdir, open, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { parseArgs } from 'node:util';

const arms = ['strong-direct', 'strong-masked', 'light-alone', 'fixed', 'adaptive'];
const formalCases = Array.from({ length: 32 }, (_, index) => String(index + 1).padStart(2, '0'));

function positive(value, name) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`${name} 需要正整数`);
  return number;
}

function selection(value, allowed, label) {
  const requested = value.split(',').map((entry) => entry.trim());
  if (
    new Set(requested).size !== requested.length ||
    requested.some((entry) => !allowed.includes(entry))
  )
    throw new Error(`${label} 包含未知或重复的值`);
  return requested;
}

async function run() {
  const { values } = parseArgs({
    options: {
      fixtures: { type: 'string' },
      out: { type: 'string' },
      runner: { type: 'string' },
      arms: { type: 'string' },
      cases: { type: 'string' },
      workers: { type: 'string', default: '1' },
      all: { type: 'boolean' },
      retry: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(
      'product-matrix.mjs --fixtures <dir> --out <dir> (--cases 01,02|dev-01 | --all) [--runner <shell wrapper>] [--arms <comma-separated arms>] [--workers 2] [--retry] [--dry-run]',
    );
    return;
  }
  if (!values.fixtures || !values.out || Boolean(values.all) === Boolean(values.cases))
    throw new Error('请指定 --fixtures、--out，以及 --cases 或 --all 其中之一');
  const requestedArms = values.arms ? selection(values.arms, arms, '--arms') : arms;
  const cases = values.all
    ? formalCases
    : selection(values.cases, ['dev-01', ...formalCases], '--cases');
  const workers = positive(values.workers, '--workers');
  const jobs = cases.flatMap((caseId) => requestedArms.map((arm) => ({ arm, caseId })));
  if (values['dry-run']) {
    console.log(JSON.stringify({ workers, jobs }, null, 2));
    return;
  }

  const out = resolve(values.out);
  const executable = values.runner ? 'sh' : process.execPath;
  const command = values.runner
    ? [resolve(values.runner)]
    : ['--import', 'tsx', 'scripts/device-privacy/product.ts'];
  const cwd = values.runner ? process.cwd() : fileURLToPath(new URL('../../', import.meta.url));
  const runId = randomUUID();
  const lockPath = join(out, '.product-matrix.lock');
  await mkdir(out, { mode: 0o700, recursive: true });
  const lock = await open(lockPath, 'wx', 0o600).catch((error) => {
    if (error.code === 'EEXIST') throw new Error(`输出目录已有矩阵锁：${lockPath}`);
    throw error;
  });
  const children = new Set();
  let stopped = false;
  const stop = () => {
    stopped = true;
    for (const child of children) {
      if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch (error) {
          if (error.code !== 'ESRCH') console.error(error.message);
        }
      }
    }
  };

  const runJob = async ({ arm, caseId }) => {
    const id = `${arm}-${caseId}`;
    const state = join(out, '.matrix-state', runId, id);
    const log = join(out, '.matrix-logs', id + '.log');
    const stream = await open(log, 'a', 0o600);
    if (stopped) {
      await stream.close();
      return;
    }
    try {
      await stream.write(`\n[${new Date().toISOString()}] ${id} ${runId}\n`);
      if (stopped) return;
      const args = [
        ...command,
        '--arm',
        arm,
        '--fixtures',
        resolve(values.fixtures),
        '--out',
        out,
        '--state',
        state,
        '--cases',
        caseId,
        ...(values.retry ? ['--retry'] : []),
      ];
      const child = spawn(executable, args, {
        cwd,
        detached: true,
        stdio: ['ignore', stream.fd, stream.fd],
      });
      children.add(child);
      const status = await new Promise((finish) => {
        child.once('error', (error) => finish({ exitCode: null, error: error.code ?? error.name }));
        child.once('close', (exitCode, signal) => finish({ exitCode, signal }));
      });
      children.delete(child);
      console.log(JSON.stringify({ id, ...status }));
      if (status.exitCode !== 0) process.exitCode = 1;
    } finally {
      await stream.close();
    }
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    await lock.writeFile(
      JSON.stringify({ pid: process.pid, runId, startedAt: new Date().toISOString() }),
    );
    await mkdir(join(out, '.matrix-logs'), { mode: 0o700, recursive: true });
    let cursor = 0;
    const consume = async () => {
      while (!stopped && cursor < jobs.length) {
        const job = jobs[cursor++];
        await runJob(job);
      }
    };
    const settled = await Promise.allSettled(
      Array.from({ length: Math.min(workers, jobs.length) }, consume),
    );
    const failure = settled.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
    if (stopped) process.exitCode = 1;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await lock.close();
    await unlink(lockPath);
  }
}

await run().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
