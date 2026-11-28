import { Copy, Download, FileText } from 'lucide-react';
import {
  RESULT_METHOD_KEYS,
  resultMethodLabel,
  type ResultAttachment,
  type ResultMeta,
  type ResultMethod,
} from '@srh/shared';
import { toast } from '@/components/ui';
import { copyText } from '@/lib/clipboard';
import { tr } from '@/lib/i18n';
import { Caption, FigureWindow, MetaLine, PromptQuote, Section } from './ResultParts';

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export interface ResultView {
  title: string;
  prompt: string;
  caption: string;
  meta: ResultMeta;
  method: ResultMethod;
  figure: number | null;
  attachments: ResultAttachment[];
  contentHash: string;
}

/**
 * 成果详情的正文：课题内详情页和免登录公开页共用。
 * fileUrl 决定文件从哪里读（课题内接口或公开接口），两边都是发布时固定的快照。
 */
export function ResultBody({
  result,
  fileUrl,
}: {
  result: ResultView;
  fileUrl: (index: number, download?: boolean) => string;
}) {
  const fig = result.figure === null ? null : (result.attachments[result.figure] ?? null);
  const methodRows = RESULT_METHOD_KEYS.flatMap((k) => {
    const m = result.method[k];
    return m ? [{ key: k, ...m }] : [];
  });
  const copy = (text: string) =>
    void copyText(text).then((ok) =>
      ok ? toast.success(tr('已复制')) : toast.error(tr('复制失败')),
    );

  return (
    <article>
      <PromptQuote text={result.prompt} className="text-body" />
      <FigureWindow
        large
        className="mt-4"
        src={fig ? fileUrl(fig.index) : null}
        name={fig?.name ?? null}
        alt={result.caption || result.title}
      />
      <Caption text={result.caption} className="mt-3" />
      <MetaLine meta={result.meta} className="mt-2" />

      {methodRows.length > 0 && (
        <Section title={tr('方法依据')}>
          <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
            {methodRows.map((m) => {
              const file = m.attachment === null ? null : result.attachments[m.attachment];
              return (
                <div key={m.key} className="grid gap-1 p-3 sm:grid-cols-[8rem_1fr] sm:gap-4">
                  <dt className="text-small text-fg-muted">{resultMethodLabel(m.key)}</dt>
                  <dd className="min-w-0 text-small text-fg">
                    {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                    {file && (
                      <a
                        href={fileUrl(file.index)}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-flex max-w-full items-center gap-1 font-mono text-caption text-accent-text hover:underline"
                      >
                        <FileText size={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
                        <span className="truncate">{file.name}</span>
                      </a>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </Section>
      )}

      {result.attachments.length > 0 && (
        <Section title={tr('文件与校验值')}>
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {result.attachments.map((a) => (
              <li key={a.index} className="flex min-w-0 items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-small text-fg">
                    {a.label}
                    {a.role === 'figure' && (
                      <span className="ml-2 text-caption text-fg-muted">{tr('主图')}</span>
                    )}
                  </p>
                  <button
                    type="button"
                    title={tr('复制 SHA-256')}
                    onClick={() => copy(a.sha256)}
                    className="mt-0.5 inline-flex max-w-full items-center gap-1 font-mono text-caption text-fg-subtle hover:text-fg"
                  >
                    <span className="truncate">
                      {a.name} · {formatBytes(a.size)} · sha256 {a.sha256.slice(0, 12)}…
                    </span>
                    <Copy size={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
                  </button>
                </div>
                <a
                  href={fileUrl(a.index, true)}
                  aria-label={tr('下载 {name}', { name: a.name })}
                  className="grid size-9 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-subtle hover:text-fg max-md:size-11"
                >
                  <Download size={16} strokeWidth={1.75} aria-hidden />
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-2 font-mono text-caption break-all text-fg-subtle">
            {tr('内容指纹 {hash}', { hash: result.contentHash })}
          </p>
        </Section>
      )}
    </article>
  );
}
