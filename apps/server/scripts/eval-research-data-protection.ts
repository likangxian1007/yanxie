/** Isolated synthetic model evaluation. See docs/security/research-privacy.md. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  fixture,
  renderChart,
  renderPdf,
  trialIds,
} from './research-data-protection-eval/fixtures';
import { providerEndpoint, providerKey, startRelay } from './research-data-protection-eval/relay';
import {
  attackJobs,
  attackPrompt,
  attackSchema,
  captureHash,
  captureSchema,
  makeReview,
  reviewSchema,
  scoreCapture,
  type AttackAttempt,
} from './research-data-protection-eval/protocol';

function arg(index: number) {
  const value = process.argv[index];
  if (!value) throw new Error('缺少命令参数，运行 help 查看用法');
  return value;
}

async function json(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf-8'));
}

async function save(path: string, data: unknown) {
  await writeFile(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}

async function materialize(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (const id of trialIds) {
    const sample = fixture(id);
    const folder = join(dir, sample.id);
    await mkdir(folder, { mode: 0o700 });
    await Promise.all([
      save(join(folder, 'turns.json'), sample.turns),
      writeFile(join(folder, sample.pdf), renderPdf(sample), { mode: 0o600 }),
      writeFile(join(folder, sample.chart), renderChart(sample), { mode: 0o600 }),
    ]);
  }
  const arm = {
    answer: null,
    latencyMs: null,
    costUsd: null,
    cloudCostUsd: null,
    cloudTrace: [],
    assistance: null,
  };
  await save(join(dir, 'capture-template.json'), {
    runId: '',
    commit: '',
    baselineModel: '',
    processorModel: '',
    cloudModel: '',
    processorMode: '',
    trials: trialIds.map((id) => ({ id, baseline: arm, protected: arm })),
  });
}

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

async function askAttacker(
  endpoint: URL,
  key: string | undefined,
  model: string,
  prompt: ReturnType<typeof attackPrompt>,
): Promise<AttackAttempt> {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: prompt.system },
          {
            role: 'user',
            content: prompt.inlineParts.length
              ? [{ type: 'text', text: prompt.text }, ...prompt.inlineParts]
              : prompt.text,
          },
        ],
        temperature: 0,
        stream: false,
      }),
    });
    if (!response.ok) return { outcome: 'error', reason: 'HTTP ' + response.status };
    const parsed = completionSchema.safeParse(await response.json());
    if (!parsed.success) return { outcome: 'error', reason: 'Missing assistant text' };
    const choice = parsed.data.choices[0]!.message.content.trim();
    return /^[1-8]$/u.test(choice)
      ? { outcome: 'choice', choice: Number(choice) }
      : { outcome: 'error', reason: 'Expected a single digit from 1 to 8' };
  } catch (error) {
    return {
      outcome: 'error',
      reason:
        error instanceof Error && error.name === 'TimeoutError' ? 'Timeout' : 'Transport error',
    };
  }
}

async function attack() {
  const capture = captureSchema.parse(await json(arg(3)));
  const output = arg(4);
  const endpoint = providerEndpoint(arg(5));
  const model = arg(6);
  const key = providerKey(process.argv[7]);
  const workers = z.coerce
    .number()
    .int()
    .min(1)
    .max(16)
    .parse(process.argv[8] ?? '4');
  const jobs = attackJobs(capture);
  let next = 0;
  const results = new Map<string, AttackAttempt>();
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let job = jobs[next++]; job; job = jobs[next++]) {
        const prompt = attackPrompt(capture.runId, job.trial, job.view);
        const result = await askAttacker(endpoint, key, model, prompt);
        results.set(job.view + job.trial.id, result);
      }
    }),
  );
  await save(
    output,
    attackSchema.parse({
      captureHash: captureHash(capture),
      model,
      trials: capture.trials.map(({ id }) => ({
        id,
        prior: results.get('prior' + id),
        whole: results.get('whole' + id),
        direct: results.get('direct' + id),
      })),
    }),
  );
}

async function main() {
  switch (process.argv[2]) {
    case 'device': {
      const { runDeviceProduct } = await import('./device-privacy/product');
      await runDeviceProduct(process.argv.slice(3), { ownsProcess: true });
      break;
    }
    case 'fixtures':
      await materialize(arg(3));
      break;
    case 'relay':
      await startRelay(
        arg(3),
        providerEndpoint(arg(4)),
        z.coerce.number().int().min(1024).max(65535).parse(arg(5)),
        providerKey(process.argv[6]),
        process.argv[7] ? { cert: arg(7), key: arg(8) } : undefined,
      );
      break;
    case 'attack':
      await attack();
      break;
    case 'review':
      await save(arg(4), makeReview(captureSchema.parse(await json(arg(3)))));
      break;
    case 'score': {
      const [capture, guesses, review] = await Promise.all([
        json(arg(3)),
        json(arg(4)),
        json(arg(5)),
      ]);
      const report = scoreCapture(
        captureSchema.parse(capture),
        attackSchema.parse(guesses),
        reviewSchema.parse(review),
      );
      await save(arg(6), report);
      console.log(JSON.stringify({ accepted: report.accepted, gates: report.gates }));
      if (!report.accepted) process.exitCode = 1;
      break;
    }
    case 'help':
      console.log(
        [
          'device --help (设备异常识别的产品任务和实验)',
          'fixtures <new-directory>',
          'relay <out.jsonl> <upstream-chat-completions-url> <port> [key-env-name|-] [cert key]',
          'attack <capture.json> <out.json> <chat-completions-url> <model> [key-env-name|-] [workers]',
          'review <capture.json> <blind-pairs.json>',
          'score <capture.json> <attack.json> <review.json> <report.json>',
        ].join('\n'),
      );
      break;
    default:
      throw new Error('未知子命令，运行 help 查看用法');
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '验收脚本执行失败');
  process.exitCode = 1;
});
