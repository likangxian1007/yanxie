import type { ReactNode } from 'react';
import { ImageOff } from 'lucide-react';
import type { ResultMeta } from '@srh/shared';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';

/**
 * 成果卡的三个视觉零件：窗口框里的主图（带文件名）、论文式图注、一行等宽运行信息。
 * 版式参考 tsingyuai/scientify（MIT）的「一句指令，跑出来的真实结果」，图片和文字都是课题自己的。
 */

/** 窗口框：三个圆点 + 文件名，里面是主图 */
export function FigureWindow({
  src,
  name,
  alt,
  className,
  large,
}: {
  src: string | null;
  name: string | null;
  alt: string;
  className?: string;
  large?: boolean;
}) {
  return (
    <figure
      className={cn(
        'overflow-hidden rounded-xl border border-line-strong bg-elevated shadow-md',
        className,
      )}
    >
      <div className="flex h-8 items-center gap-1.5 border-b border-line bg-subtle px-3">
        <span aria-hidden className="size-2 rounded-full bg-line-strong" />
        <span aria-hidden className="size-2 rounded-full bg-line-strong" />
        <span aria-hidden className="size-2 rounded-full bg-line-strong" />
        <span className="ml-2 min-w-0 truncate rounded-sm bg-muted px-2 py-0.5 font-mono text-caption text-fg-subtle">
          {name ?? tr('没有主图')}
        </span>
      </div>
      {/* 图版是「纸面」：科研图大多按白底导出，透明背景的图在深色主题下也要看得清（同 PdfViewer 的页面） */}
      <div
        className={cn(
          'grid place-items-center bg-white',
          large ? 'min-h-48 p-3 sm:p-6' : 'aspect-16/10 p-2',
        )}
      >
        {src ? (
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            className={cn('max-w-full object-contain', large ? 'max-h-[70vh]' : 'size-full')}
          />
        ) : (
          <ImageOff size={20} strokeWidth={1.75} aria-hidden className="text-fg-subtle" />
        )}
      </div>
    </figure>
  );
}

/** 「图 1｜(a)…」 */
export function Caption({ text, className }: { text: string; className?: string }) {
  if (!text.trim()) return null;
  return (
    <p className={cn('text-small text-fg-muted', className)}>
      <span className="font-medium text-fg">{tr('图 1｜')}</span>
      {text}
    </p>
  );
}

function metaParts(meta: ResultMeta): string[] {
  return [meta.software, meta.scale, meta.duration, meta.keyNumbers].filter((x): x is string =>
    Boolean(x?.trim()),
  );
}

/** 运行信息：一行等宽字，用 · 分隔 */
export function MetaLine({ meta, className }: { meta: ResultMeta; className?: string }) {
  const parts = metaParts(meta);
  if (parts.length === 0) return null;
  return (
    <p className={cn('font-mono text-caption break-words text-fg-subtle', className)}>
      {parts.join(' · ')}
    </p>
  );
}

/** 原始指令：引号包起来 */
export function PromptQuote({ text, className }: { text: string; className?: string }) {
  if (!text.trim()) return null;
  return <p className={cn('text-small text-fg', className)}>{tr('「{text}」', { text })}</p>;
}

export function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-small font-semibold text-fg">{title}</h2>
      {children}
    </section>
  );
}
