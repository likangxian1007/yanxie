import Fastify from 'fastify';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppContext } from '../src/context';
import { registerErrorHandling } from '../src/lib/http';
import { createOperationCatalog } from '../src/modules/integrations/catalog';
import { installIntegrationRuntime } from '../src/modules/integrations/runtime';
import {
  pdfEngineTicket,
  registerProtectedPdfEngine,
} from '../src/modules/pdf-translate/protected-engine';
import { loadConfig } from '../src/config';

const app = Fastify();
const config = loadConfig({
  YANXIE_SECURITY: 'protected',
  TRUSTED_PROCESSOR_BASE_URL: 'https://processor.invalid/v1',
  TRUSTED_PROCESSOR_MODEL: 'trusted-text',
});
beforeAll(async () => {
  app.decorate('ctx', { config } as AppContext);
  registerErrorHandling(app);
  installIntegrationRuntime(app, createOperationCatalog());
  await app.register(async (api) => registerProtectedPdfEngine(api), { prefix: '/api/v1' });
  await app.ready();
});
afterAll(async () => app.close());

it('回调凭单个活动票据收文字，受托模型接手时上报实际角色，拒绝原件与已撤销的任务', async () => {
  const observe = vi.fn();
  const ticket = pdfEngineTicket(config, observe);
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      expect(String(url)).toBe('https://processor.invalid/v1/chat/completions');
      calls.push(String(init.body));
      const content = '段落译文';
      return Response.json({
        choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
      });
    }),
  );
  const call = (token: string, content: unknown) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/internal/pdf-engine/chat/completions',
      headers: { authorization: 'Bearer ' + token },
      payload: { messages: [{ role: 'user', content }] },
    });
  try {
    expect((await call('unknown', '文稿')).statusCode).toBe(404);
    expect(
      (await call(ticket.key, [{ type: 'file', file: { file_data: 'hidden-pdf-bytes' } }]))
        .statusCode,
    ).toBe(422);
    expect(calls).toHaveLength(0);
    const translated = await call(ticket.key, '只翻译这个段落');
    expect(translated.statusCode, translated.body).toBe(200);
    expect(translated.json().choices[0].message.content).toBe('段落译文');
    expect(observe).toHaveBeenCalledWith({
      processor: 'trusted-cloud',
      assisted: false,
      model: 'trusted-text',
    });
    ticket.release();
    expect((await call(ticket.key, '另一段')).statusCode).toBe(404);
    expect(calls).toHaveLength(1);
  } finally {
    ticket.release();
    vi.unstubAllGlobals();
  }
});

it('保护档校验跨机器明文、受托角色与组内角色的配置', () => {
  for (const setting of [
    'PUBLIC_URL',
    'LOCAL_LLM_BASE_URL',
    'GROBID_URL',
    'PDF_TRANSLATE_URL',
    'PROTECTED_PDF_CALLBACK_URL',
  ])
    expect(() =>
      loadConfig({ YANXIE_SECURITY: 'protected', [setting]: 'http://remote.example/v1' }),
    ).toThrow(/HTTPS/u);
  expect(() =>
    loadConfig({ YANXIE_SECURITY: 'protected', TRUSTED_PROCESSOR_MODEL: 'cloud-text' }),
  ).toThrow(/同时/u);
  expect(() =>
    loadConfig({
      YANXIE_SECURITY: 'protected',
      LOCAL_LLM_BASE_URL: 'https://example.org/lab',
      LLM_API_KEY: 'synthetic',
      LLM_BASE_URL: 'https://example.org/cloud',
    }),
  ).toThrow(/受托/u);
});
