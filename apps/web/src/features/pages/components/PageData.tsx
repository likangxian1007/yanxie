import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Link2, RefreshCw } from 'lucide-react';
import type { ProjectPageDetail } from '@srh/shared';
import { RelativeTime, Skeleton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import {
  pageShareUrl,
  pageSubmissionsCsvUrl,
  submitPageData,
  usePageShare,
  usePageSubmissions,
} from '../api';

const btn =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-small text-fg hover:bg-subtle disabled:opacity-50';

/** 分享设置：开启后得到免登录链接，可复制、重置（旧链接失效）、关闭。 */
export function PageShareBox({ pid, page }: { pid: string; page: ProjectPageDetail }) {
  const share = usePageShare(pid, page.id);
  const [copied, setCopied] = useState(false);
  const url = page.shareToken ? pageShareUrl(page.shareToken) : null;
  const copy = async () => {
    if (!url) return;
    await navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="w-[min(360px,90vw)] space-y-3 p-3">
      <div>
        <p className="text-body font-medium text-fg">{tr('公开分享')}</p>
        <p className="text-caption text-fg-muted">
          {tr('拿到链接的人不用登录就能打开和填写，看不到课题里的其他内容。')}
        </p>
      </div>
      {url ? (
        <>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={url}
              aria-label={tr('分享链接')}
              onFocus={(e) => e.currentTarget.select()}
              className="h-8 min-w-0 flex-1 rounded-md border border-line bg-subtle px-2 text-caption text-fg"
            />
            <button type="button" className={btn} onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? tr('已复制') : tr('复制')}
            </button>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className={btn}
              disabled={share.isPending}
              onClick={() => share.mutate('reset')}
            >
              <RefreshCw size={14} />
              {tr('重置链接')}
            </button>
            <button
              type="button"
              className={btn}
              disabled={share.isPending}
              onClick={() => share.mutate('disable')}
            >
              {tr('关闭分享')}
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          className={btn}
          disabled={share.isPending}
          onClick={() => share.mutate('enable')}
        >
          <Link2 size={14} />
          {tr('生成分享链接')}
        </button>
      )}
      {share.isError && <p className="text-caption text-danger">{tr('操作失败，请重试')}</p>}
    </div>
  );
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v))
    return v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('、');
  return JSON.stringify(v);
}

/** 页面收到的数据：表格（新的在前），每 10 秒刷新，可导出 CSV。 */
export function PageSubmissionsView({ pid, page }: { pid: string; page: ProjectPageDetail }) {
  const q = usePageSubmissions(pid, page.id, true);
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const keys = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const it of [...items].reverse())
      for (const k of Object.keys(it.data))
        if (!seen.has(k)) {
          seen.add(k);
          out.push(k);
        }
    return out;
  }, [items]);
  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <p className="flex-1 text-small text-fg-muted">{tr('共 {n} 条', { n: items.length })}</p>
        <a className={btn} href={pageSubmissionsCsvUrl(pid, page.id)} download>
          <Download size={14} />
          {tr('导出 CSV')}
        </a>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {q.isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        ) : items.length === 0 ? (
          <p className="p-6 text-center text-small text-fg-muted">
            {page.shareToken
              ? tr('还没有人提交。把分享链接发出去，提交的内容会出现在这里。')
              : tr(
                  '还没有人提交。页面里的提交按钮会把数据存到这里；要让课题外的人填写，先生成分享链接。',
                )}
          </p>
        ) : (
          <table className="w-full border-collapse text-small">
            <thead className="sticky top-0 bg-subtle text-left text-caption text-fg-muted">
              <tr>
                <th className="whitespace-nowrap px-3 py-2 font-medium">{tr('提交时间')}</th>
                <th className="whitespace-nowrap px-3 py-2 font-medium">{tr('来源')}</th>
                {keys.map((k) => (
                  <th key={k} className="whitespace-nowrap px-3 py-2 font-medium">
                    {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-t border-line align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-fg-muted">
                    <RelativeTime iso={it.createdAt} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-fg-muted">
                    {it.source === 'member' ? tr('成员') : tr('分享链接')}
                  </td>
                  {keys.map((k) => (
                    <td key={k} className="max-w-[280px] px-3 py-2 text-fg">
                      {cell(it.data[k])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/**
 * 面板里页面的 window.srh.submit：页面 postMessage 过来，这里以当前成员身份提交，再把结果回给页面。
 * 只接受来自面板里那个 iframe 的消息。
 */
export function usePanelSubmitBridge(pid: string, pageId: string | null, onDone: () => void) {
  useEffect(() => {
    if (!pid || !pageId) return;
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; id?: number; data?: unknown } | null;
      if (!m || m.type !== 'srh:submit' || typeof m.id !== 'number') return;
      const frame = document.querySelector<HTMLIFrameElement>('[data-page-panel] iframe');
      if (!frame || e.source !== frame.contentWindow) return;
      const reply = (msg: Record<string, unknown>) =>
        (e.source as Window).postMessage({ type: 'srh:submit:result', id: m.id, ...msg }, '*');
      submitPageData(pid, pageId, m.data ?? {})
        .then((r) => {
          reply({ ok: true, result: r });
          onDone();
        })
        .catch((err: unknown) =>
          reply({ ok: false, error: err instanceof Error ? err.message : tr('提交失败') }),
        );
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [pid, pageId, onDone]);
}
