import { Marked, type Tokens } from 'marked';
import { escapeHtml, highlight } from './highlight';
import { makeSlugger } from './slug';

/**
 * Markdown → HTML（正文与更新日志共用）。
 *   - 标题带 id 与 # 锚点（id 规则与构建期目录一致，见 slug.ts）
 *   - 代码块：语言条 + 复制按钮 + 轻量着色
 *   - 表格外包可横向滚动的容器
 *   - 站内链接 /guide/x → /docs/guide/x，带 data-internal 交给前端路由；外链新窗口打开
 *   - :::tip|note|warning|danger [标题] … ::: 提示框；:::steps … ::: 步骤条；可嵌套
 *   - :::cols … ::: 并排的两栏（窄屏上下排），里面每栏写 :::col 栏标题 … :::（对比页用）
 *   - 单独一行 ::diagram[名字] → <div data-diagram="名字">，页面用 portal 挂示意图
 *   - 单独成段的 ![说明](shots/x.webp) → <figure class="shot">，点击放大（见 Lightbox）
 */

export const BASE = '/docs';

const ICONS: Record<string, string> = {
  tip: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.74V17h8v-2.26A7 7 0 0 0 12 2Z"/>',
  note: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  warning:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
  danger: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
};
const svg = (paths: string, cls: string) =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const EXTERNAL_ICON = svg('<path d="M7 17 17 7M7 7h10v10"/>', 'ext-icon');
const COPY_ICON = svg(
  '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  'copy-icon',
);

export interface RenderOptions {
  /** 「复制」按钮的文字 */
  copyLabel?: string;
  /** 更新日志等外部数据：关掉原样 HTML，并且不解析容器与示意图 */
  untrusted?: boolean;
  /** 相对路径图片的前缀，默认 import.meta.env.BASE_URL（线上是 /docs/） */
  assetBase?: string;
  /** 正文语言：en 时优先用 name.en.webp（有的话） */
  lang?: 'zh' | 'en';
  /** 截图尺寸表 { "name.webp": [w, h] }，给 img 写 width/height 免得加载时跳动 */
  sizes?: Record<string, [number, number]>;
}

function assetBaseOf(opts: RenderOptions): string {
  const b = opts.assetBase ?? import.meta.env?.BASE_URL ?? '/';
  return b.endsWith('/') ? b : `${b}/`;
}

/**
 * 正文图片 ![说明](shots/x.webp)：
 *   - 相对路径挂到 BASE_URL 下（/docs/shots/x.webp）
 *   - 英文页有 x.en.webp 就用它
 *   - 尺寸表里有 x-dark.webp 时，同时给暗色版，页面按主题切换
 *   - 单独成段的图片包成 <figure>，说明文字做 <figcaption>
 */
function renderImage(token: Tokens.Image, opts: RenderOptions): string {
  const raw = (token.href ?? '').trim();
  if (/^\s*javascript:/iu.test(raw)) return '';
  const alt = token.text ?? '';
  const sizes = opts.sizes ?? {};
  const relative = !/^(?:[a-z]+:|\/)/iu.test(raw);
  let file = raw.replace(/^\.\//u, '');
  if (relative && opts.lang === 'en') {
    const en = file.replace(/\.(\w+)$/u, '.en.$1');
    const key = en.replace(/^shots\//u, '');
    if (sizes[key]) file = en;
  }
  const src = relative ? `${assetBaseOf(opts)}${file}` : raw;
  const key = file.replace(/^shots\//u, '');
  const size = sizes[key];
  const dim = size ? ` width="${size[0]}" height="${size[1]}"` : '';
  const darkKey = key.replace(/(\.en)?\.(\w+)$/u, '-dark$1.$2');
  const dark =
    relative && sizes[darkKey]
      ? ` data-dark-src="${escapeHtml(`${assetBaseOf(opts)}shots/${darkKey}`)}"`
      : '';
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async"${dim}${dark}>`;
}

function isInternal(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//') && !/^\/app(?:\/|$)/u.test(href);
}

function internalHref(href: string): string {
  if (href.startsWith(`${BASE}/`) || href === BASE) return href;
  return `${BASE}${href}`;
}

function createMarked(opts: RenderOptions) {
  const slug = makeSlugger();
  const m = new Marked({ gfm: true });
  m.use({
    renderer: {
      heading(
        this: { parser: { parseInline: (t: Tokens.Generic[]) => string } },
        token: Tokens.Heading,
      ) {
        const inner = this.parser.parseInline(token.tokens);
        const d = token.depth;
        if (d === 1) return `<h2>${inner}</h2>\n`;
        if (d > 4) return `<h${d}>${inner}</h${d}>\n`;
        const id = slug(token.text);
        return `<h${d} id="${escapeHtml(id)}">${inner}<a class="anchor" href="#${escapeHtml(id)}" aria-hidden="true" tabindex="-1">#</a></h${d}>\n`;
      },
      code(token: Tokens.Code) {
        const lang = (token.lang ?? '').trim().split(/\s+/u)[0] ?? '';
        const label = escapeHtml(lang || 'text');
        const copy = escapeHtml(opts.copyLabel ?? 'Copy');
        return (
          `<div class="code-block"><div class="code-lang"><span>${label}</span>` +
          `<button type="button" class="copy-btn" aria-label="${copy}">${COPY_ICON}<span>${copy}</span></button></div>` +
          `<pre><code>${highlight(token.text, lang)}</code></pre></div>\n`
        );
      },
      link(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Link) {
        const text = this.parser.parseInline(token.tokens);
        const href = token.href ?? '';
        const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
        if (/^\s*javascript:/iu.test(href)) return text;
        if (href.startsWith('#')) return `<a href="${escapeHtml(href)}"${title}>${text}</a>`;
        if (isInternal(href))
          return `<a href="${escapeHtml(internalHref(href))}" data-internal${title}>${text}</a>`;
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"${title}>${text}${EXTERNAL_ICON}</a>`;
      },
      image(token: Tokens.Image) {
        if (opts.untrusted) return false;
        return renderImage(token, opts);
      },
      paragraph(
        this: { parser: { parseInline: (t: Tokens.Generic[]) => string } },
        token: Tokens.Paragraph,
      ) {
        const only = token.tokens.filter((t) => !(t.type === 'text' && !t.raw.trim()));
        if (opts.untrusted || only.length !== 1 || only[0]!.type !== 'image') return false;
        const img = only[0] as Tokens.Image;
        const caption = img.text
          ? `<figcaption>${m.parseInline(img.text, { async: false })}</figcaption>`
          : '';
        return `<figure class="shot">${renderImage(img, opts)}${caption}</figure>\n`;
      },
      html(token: Tokens.HTML | Tokens.Tag) {
        if (opts.untrusted) return escapeHtml(token.text);
        return token.text.replace(/<script[\s\S]*?<\/script>/giu, '');
      },
    },
  });
  return m;
}

/** 把 ::: 容器与 ::diagram 切出来；容器内部递归渲染。代码块里的内容不解析。 */
function renderBlocks(md: string, m: Marked, opts: RenderOptions): string {
  const lines = md.split(/\r?\n/u);
  let out = '';
  let buf: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (buf.length) out += m.parse(buf.join('\n'), { async: false });
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();
    const f = /^(```+|~~~+)/u.exec(trimmed);
    if (f) {
      if (!fence) fence = f[1]!;
      else if (trimmed.startsWith(fence) && trimmed.replace(/[`~]/gu, '') === '') fence = null;
      buf.push(line);
      continue;
    }
    if (fence || opts.untrusted) {
      buf.push(line);
      continue;
    }
    const dia = /^::diagram\[([\w-]+)\]\s*$/u.exec(trimmed);
    if (dia) {
      flush();
      out += `<div class="diagram-slot" data-diagram="${escapeHtml(dia[1]!)}"></div>\n`;
      continue;
    }
    const open = /^:::(tip|note|warning|danger|steps|cols|col)(?:\s+(.*))?$/u.exec(trimmed);
    if (open) {
      // 找配对的 :::（计数嵌套，跳过代码块）
      let depth = 1;
      let j = i + 1;
      let innerFence: string | null = null;
      for (; j < lines.length; j++) {
        const t = lines[j]!.trim();
        const ff = /^(```+|~~~+)/u.exec(t);
        if (ff) {
          if (!innerFence) innerFence = ff[1]!;
          else if (t.startsWith(innerFence)) innerFence = null;
          continue;
        }
        if (innerFence) continue;
        if (/^:::(tip|note|warning|danger|steps|cols|col)\b/u.test(t)) depth += 1;
        else if (t === ':::') {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      flush();
      const inner = renderBlocks(lines.slice(i + 1, j).join('\n'), m, opts);
      const kind = open[1]!;
      if (kind === 'steps') out += `<div class="steps">${inner}</div>\n`;
      else if (kind === 'cols') out += `<div class="cols">${inner}</div>\n`;
      else if (kind === 'col') {
        const title = open[2]?.trim();
        const titleHtml = title
          ? `<p class="col-title">${m.parseInline(title, { async: false })}</p>`
          : '';
        out += `<section class="col">${titleHtml}${inner}</section>\n`;
      } else {
        const title = open[2]?.trim();
        const titleHtml = title
          ? `<p class="callout-title">${m.parseInline(title, { async: false })}</p>`
          : '';
        out += `<div class="callout callout-${kind}" role="note">${svg(ICONS[kind]!, 'callout-icon')}<div class="callout-body">${titleHtml}${inner}</div></div>\n`;
      }
      i = j;
      continue;
    }
    buf.push(line);
  }
  flush();
  return out;
}

export function renderMarkdown(md: string, opts: RenderOptions = {}): string {
  const m = createMarked(opts);
  const html = renderBlocks(md, m, opts);
  return html
    .replace(/<table>/gu, '<div class="table-wrap"><table>')
    .replace(/<\/table>/gu, '</table></div>');
}

/** 外部来源（更新日志）的 HTML 再过一遍：去掉危险元素与属性 */
export function sanitizeHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild!;
  root
    .querySelectorAll('script,style,iframe,object,embed,form,link,meta')
    .forEach((el) => el.remove());
  root.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const n = attr.name.toLowerCase();
      if (n.startsWith('on')) el.removeAttribute(attr.name);
      if ((n === 'href' || n === 'src') && /^\s*javascript:/iu.test(attr.value))
        el.removeAttribute(attr.name);
    }
  });
  return root.innerHTML;
}
