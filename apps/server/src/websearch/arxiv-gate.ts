/**
 * arXiv API 的全进程闸门：arXiv 要求同一来源「每 3 秒最多 1 个请求、只用一个连接」，
 * 并发调用会被 429/503。学术检索（websearch/scholarly.ts）和文献库取元数据
 * （modules/library/metadata.ts）都走这里，串行排队、两次请求之间至少隔 3 秒。
 * 只管 export.arxiv.org/api；下载 arxiv.org/pdf 的 PDF 不经过这里。
 */
export const ARXIV_GAP_MS = 3_000;

let chain: Promise<unknown> = Promise.resolve();
let last = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function arxivSlot<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = last + ARXIV_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      last = Date.now();
    }
  });
  chain = run.catch(() => undefined);
  return run;
}
