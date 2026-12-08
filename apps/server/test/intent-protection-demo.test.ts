import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const server = fileURLToPath(new URL('../', import.meta.url));
const mockProvider = `
globalThis.fetch = async (url, init) => {
  if (String(url) !== 'https://model.invalid/chat/completions') throw Error('Unexpected endpoint');
  const body = JSON.parse(init.body);
  const prompt = body.messages[0].content;
  let content = 'synthetic answer';
  if (prompt.includes('在受信端识别')) content = JSON.stringify({ method: 'comparison', privateFacts: '' });
  if (prompt.includes('为下列通用科研问题')) {
    content = JSON.stringify(Object.fromEntries(['evidence','comparison','figure','editing'].map(k => [k,'synthetic method advice'])));
  }
  return Response.json({id:'test', model:body.model, choices:[{index:0, message:{role:'assistant',content},finish_reason:'stop'}]});
};
`;

it.each(['packaging', 'writing'])('reports actual adviser traffic for the %s demo', (task) => {
  const result = JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--import',
        'data:text/javascript,' + encodeURIComponent(mockProvider),
        '--import',
        'tsx',
        'scripts/demo-intent-protection.ts',
        '--task',
        task,
        '--json',
      ],
      {
        cwd: server,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          LLM_API_KEY: 'synthetic',
          LLM_BASE_URL: 'https://model.invalid',
          LLM_MODEL: 'test',
        },
      },
    ),
  );
  expect(result.processorCalls).toBe(2);
  expect(result.processorRoute).toMatchObject({ processor: 'trusted-cloud', assisted: true });
  expect(result.adviserRequests).toHaveLength(1);
  expect(result.exposedDirect).toEqual(result.markers);
  expect(result.exposedProtected).toEqual([]);
  expect(result.direct.answer).toBe('synthetic answer');
  expect(result.protected.answer).toBe('synthetic answer');
});
