import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';

export function providerEndpoint(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search) {
    throw new Error('模型 URL 须使用 HTTP(S)，且单独提供凭据');
  }
  return url;
}

export function providerKey(name: string | undefined) {
  if (!name || name === '-') return undefined;
  const key = process.env[name];
  if (!key) throw new Error('指定的短期凭据未注入当前进程');
  return key;
}

const maxRequestBytes = 8 * 1024 * 1024;

async function requestBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxRequestBytes) throw new Error('Request too large');
    chunks.push(bytes);
  }
  return z.record(z.string(), z.json()).parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

function sendError(response: ServerResponse, status: number) {
  if (response.headersSent) {
    response.destroy();
  } else {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'Evaluation relay request failed' } }));
  }
}

export async function startRelay(
  path: string,
  upstream: URL,
  port: number,
  key: string | undefined,
  tls?: { cert: string; key: string },
) {
  const tlsOptions = tls
    ? { cert: await readFile(tls.cert), key: await readFile(tls.key) }
    : undefined;
  await writeFile(path, '', { mode: 0o600, flag: 'wx' });
  let next = 0;
  let pendingWrite = Promise.resolve();
  function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
      sendError(response, 404);
      return;
    }
    const sequence = ++next;
    const startedAtMs = Date.now();
    const run = async () => {
      let body: Awaited<ReturnType<typeof requestBody>>;
      try {
        body = await requestBody(request);
      } catch {
        sendError(response, 400);
        return;
      }
      let status = 502;
      const frames: string[] = [];
      const decoder = new TextDecoder();
      const abort = new AbortController();
      response.on('close', () => {
        if (!response.writableFinished) abort.abort();
      });
      try {
        const reply = await fetch(upstream, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(key ? { Authorization: 'Bearer ' + key } : {}),
          },
          redirect: 'error',
          body: JSON.stringify(body),
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(180_000)]),
        });
        response.writeHead(reply.status, {
          'Content-Type': reply.headers.get('Content-Type') ?? 'application/octet-stream',
        });

        const stream = reply.body;
        async function* record() {
          if (!stream) return;
          const reader = stream.getReader();
          try {
            for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
              frames.push(decoder.decode(chunk.value, { stream: true }));
              yield chunk.value;
            }
          } finally {
            reader.releaseLock();
          }
          frames.push(decoder.decode());
        }
        await pipeline(Readable.from(record()), response);
        status = reply.status;
      } catch {
        sendError(response, status);
      } finally {
        const line = JSON.stringify({
          id: String(sequence),
          status,
          request: body,
          response: frames.join(''),
          startedAtMs,
          latencyMs: Date.now() - startedAtMs,
        });
        const write = pendingWrite.catch(() => undefined).then(() => appendFile(path, line + '\n'));
        pendingWrite = write;
        await write;
      }
    };
    void run().catch(() => {
      console.error('验收中继写入采集记录失败');
      process.exitCode = 1;
      server.close();
    });
  }
  const server = tlsOptions ? createTlsServer(tlsOptions, handle) : createServer(handle);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  console.log('验收中继正在监听 127.0.0.1:' + port);
}
