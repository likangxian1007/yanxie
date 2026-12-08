/** A provider can return 200 after using its entire allowance for hidden reasoning.
 * Wait for visible content or a tool call before attributing the route to that provider. */
function hasOutput(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  const part = value as {
    content?: unknown;
    refusal?: unknown;
    tool_calls?: unknown;
    function_call?: unknown;
  };
  return Boolean(
    (typeof part.content === 'string' && part.content.trim()) ||
    part.refusal ||
    (Array.isArray(part.tool_calls) && part.tool_calls.length) ||
    part.function_call,
  );
}

export class StructuredAnswerError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super('处理端的 JSON 结果未通过核验');
    this.issues = issues;
  }
}

type CheckStructuredAnswer = {
  validate(text: string): string[];
  allowTools: boolean;
};

type CompletionPart = { content?: unknown; tool_calls?: unknown; function_call?: unknown };
type Choice = {
  index?: number;
  delta?: CompletionPart;
  message?: CompletionPart;
  finish_reason?: string | null;
};

function hasToolCall(part: CompletionPart | undefined): boolean {
  return Boolean(
    part?.function_call || (Array.isArray(part?.tool_calls) && part.tool_calls.length > 0),
  );
}

const STRUCTURED_REPLY_LIMIT = 4 * 1024 * 1024;

async function boundedReply(response: Response): Promise<Buffer> {
  if (!response.body) throw new StructuredAnswerError(['处理端未返回结果']);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let ended = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        ended = true;
        return Buffer.concat(chunks, length);
      }
      length += chunk.value.byteLength;
      if (length > STRUCTURED_REPLY_LIMIT)
        throw new StructuredAnswerError(['处理端的结构化结果超过大小上限']);
      chunks.push(chunk.value);
    }
  } finally {
    if (!ended) await reader.cancel().catch(() => undefined);
  }
}

function structuredContent(body: string, streaming: boolean) {
  let content = '';
  let toolCall = false;
  let finish: string | null | undefined;
  let ended = false;
  const read = (choices: Choice[] | undefined) => {
    if (!Array.isArray(choices) || choices.length > 1)
      throw new StructuredAnswerError(['结构化请求必须返回单一结果']);
    const choice = choices[0];
    if (!choice) return;
    if (choice.index !== undefined && choice.index !== 0)
      throw new StructuredAnswerError(['结构化请求必须返回单一结果']);
    const part = streaming ? choice.delta : choice.message;
    if (typeof part?.content === 'string') content += part.content;
    toolCall ||= hasToolCall(part);
    finish = choice.finish_reason ?? finish;
  };
  if (!streaming) {
    read((JSON.parse(body) as { choices?: Choice[] }).choices);
    ended = true;
  } else {
    for (const event of body.split(/\r?\n\r?\n/u)) {
      const data = event
        .split(/\r?\n/u)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
        .trim();
      if (!data) continue;
      if (ended) throw new StructuredAnswerError(['处理端返回了无效的流式结束信号']);
      if (data === '[DONE]') ended = true;
      else read((JSON.parse(data) as { choices?: Choice[] }).choices);
    }
  }
  if (
    finish === 'length' ||
    finish === 'content_filter' ||
    (!ended && finish !== 'stop' && finish !== 'tool_calls' && finish !== 'function_call')
  ) {
    throw new StructuredAnswerError(['处理端的 JSON 输出不完整']);
  }
  return { content, toolCall };
}

async function verifiedCompletion(
  response: Response,
  streaming: boolean,
  check: CheckStructuredAnswer,
): Promise<Response> {
  const bytes = await boundedReply(response);
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const { content, toolCall } = structuredContent(text, streaming);
    // 组内工具的中间回合没有正文，原格式透传。任何正文都必须先满足 JSON 契约。
    if (content.trim() || !check.allowTools || !toolCall) {
      const issues = check.validate(content);
      if (issues.length) throw new StructuredAnswerError(issues);
    }
  } catch (err) {
    if (err instanceof StructuredAnswerError) throw err;
    throw new StructuredAnswerError(['处理端返回了无效的 JSON 数据']);
  }
  return new Response(bytes, { status: response.status, headers: response.headers });
}

export async function usableCompletion(
  response: Response,
  streaming: boolean,
  check?: CheckStructuredAnswer,
): Promise<Response | null> {
  if (check) return verifiedCompletion(response, streaming, check);
  if (!response.body) return null;
  if (!streaming) {
    // Recreate the response so the SDK receives the same JSON, without leaving an unread tee branch.
    const bytes = await response.arrayBuffer();
    try {
      const json = JSON.parse(new TextDecoder().decode(bytes));
      if (!json.choices?.some((choice: { message?: unknown }) => hasOutput(choice.message)))
        return null;
    } catch {
      return null;
    }
    return new Response(bytes, { status: response.status, headers: response.headers });
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const prefix: Uint8Array[] = [];
  let length = 0;
  let pending = '';
  let released = false;
  try {
    while (length < 256 * 1024) {
      const { done, value } = await reader.read();
      if (done) return null;
      prefix.push(value);
      length += value.byteLength;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === '[DONE]') return null;
        const frame = JSON.parse(data);
        if (!frame.choices?.some((c: { delta?: unknown }) => hasOutput(c.delta))) continue;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            for (const bytes of prefix) controller.enqueue(bytes);
          },
          async pull(controller) {
            const chunk = await reader.read();
            if (chunk.done) controller.close();
            else controller.enqueue(chunk.value);
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        });
        released = true;
        return new Response(stream, { status: response.status, headers: response.headers });
      }
    }
    return null;
  } finally {
    if (!released) await reader.cancel().catch(() => undefined);
  }
}
