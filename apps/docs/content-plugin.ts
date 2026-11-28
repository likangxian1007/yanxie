import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';
import { makeSlugger, plainHeading } from './src/lib/slug';

/**
 * 内容管线：读 src/content/<lang>/<section>/<slug>.md，生成两个虚拟模块。
 *   virtual:docs-meta    每页的 frontmatter、标题目录、阅读时长（首屏就要，体积小）
 *   virtual:docs-search  按「页 × 小节」切好的纯文本（第一次打开搜索时才加载）
 * 正文本身由前端 import.meta.glob(?raw) 懒加载，每页一个分块。
 */

export interface PageMeta {
  lang: 'zh' | 'en';
  section: string;
  slug: string;
  title: string;
  description: string;
  group: string;
  order: number;
  updated: string;
  headings: { depth: 2 | 3; text: string; id: string }[];
  minutes: number;
}

export interface SearchEntry {
  lang: 'zh' | 'en';
  section: string;
  slug: string;
  pageTitle: string;
  headingId: string | null;
  heading: string | null;
  text: string;
}

const META_ID = 'virtual:docs-meta';
const SEARCH_ID = 'virtual:docs-search';

export function parseFrontmatter(src: string): { data: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(src);
  if (!m) return { data: {}, body: src };
  const data: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/u)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    let value = line.slice(i + 1).trim();
    if (/^(['"]).*\1$/u.test(value)) value = value.slice(1, -1);
    data[key] = value;
  }
  return { data, body: src.slice(m[0].length) };
}

/** 去掉 Markdown 记号，留下可搜索的纯文本 */
export function toPlain(md: string): string {
  return md
    .replace(/^:::\w*.*$/gmu, '')
    .replace(/^::diagram\[[^\]]*\]\s*$/gmu, '')
    .replace(/^```.*$/gmu, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/<\/?[a-z][^>]*>/giu, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gmu, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gmu, '')
    .replace(/^\s*>\s?/gmu, '')
    .replace(/^\|?[\s:|-]+\|[\s:|-]*$/gmu, '')
    .replace(/\|/gu, ' ')
    .replace(/[*_`~]/gu, '')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\n{2,}/gu, '\n')
    .trim();
}

/** 读时长：中文按 400 字/分钟，英文按 220 词/分钟 */
function minutesOf(text: string, lang: string): number {
  if (lang === 'en') return Math.max(1, Math.round(text.split(/\s+/u).length / 220));
  const cjk = text.match(/[\u4e00-\u9fff]/gu)?.length ?? 0;
  const words = text
    .replace(/[\u4e00-\u9fff]/gu, ' ')
    .split(/\s+/u)
    .filter(Boolean).length;
  return Math.max(1, Math.round((cjk + words * 2) / 400));
}

export function analyze(
  lang: 'zh' | 'en',
  section: string,
  slug: string,
  src: string,
): { meta: PageMeta; search: SearchEntry[] } {
  const { data, body } = parseFrontmatter(src);
  const slugger = makeSlugger();
  const headings: PageMeta['headings'] = [];
  const parts: { id: string | null; heading: string | null; lines: string[] }[] = [
    { id: null, heading: null, lines: [] },
  ];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/u)) {
    const f = /^(```+|~~~+)/u.exec(line.trim());
    if (f) {
      if (!fence) fence = f[1]!;
      else if (line.trim().startsWith(fence)) fence = null;
      parts[parts.length - 1]!.lines.push(line);
      continue;
    }
    const h = fence ? null : /^(#{2,4})\s+(.+?)\s*#*\s*$/u.exec(line);
    if (h) {
      const depth = h[1]!.length;
      const text = plainHeading(h[2]!);
      const id = slugger(h[2]!);
      if (depth <= 3) {
        headings.push({ depth: depth as 2 | 3, text, id });
        parts.push({ id, heading: text, lines: [] });
      } else parts[parts.length - 1]!.lines.push(text);
      continue;
    }
    parts[parts.length - 1]!.lines.push(line);
  }
  const title = data.title || slug;
  const meta: PageMeta = {
    lang,
    section,
    slug,
    title,
    description: data.description ?? '',
    group: data.group ?? '',
    order: Number(data.order ?? 999) || 999,
    updated: data.updated ?? '',
    headings,
    minutes: minutesOf(toPlain(body), lang),
  };
  const search: SearchEntry[] = parts
    .map((p) => ({
      lang,
      section,
      slug,
      pageTitle: title,
      headingId: p.id,
      heading: p.heading,
      text: toPlain(p.lines.join('\n')),
    }))
    .filter((e, i) => i === 0 || e.text || e.heading);
  if (meta.description) search[0]!.text = `${meta.description}\n${search[0]!.text}`.trim();
  return { meta, search };
}

function walk(dir: string): string[] {
  let out: string[] = [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out = out.concat(walk(p));
    else if (name.endsWith('.md')) out.push(p);
  }
  return out;
}

export function collect(contentDir: string): { metas: PageMeta[]; search: SearchEntry[] } {
  const metas: PageMeta[] = [];
  const search: SearchEntry[] = [];
  for (const file of walk(contentDir).sort()) {
    const rel = relative(contentDir, file).split(sep);
    if (rel.length !== 3) continue;
    const [lang, section, name] = rel as [string, string, string];
    if (lang !== 'zh' && lang !== 'en') continue;
    const r = analyze(lang, section, name.replace(/\.md$/u, ''), readFileSync(file, 'utf8'));
    metas.push(r.meta);
    search.push(...r.search);
  }
  return { metas, search };
}

export function docsContent(): Plugin {
  let contentDir = '';
  let server: ViteDevServer | null = null;
  return {
    name: 'srh-docs-content',
    configResolved(cfg) {
      contentDir = resolve(cfg.root, 'src/content');
    },
    configureServer(s) {
      server = s;
      s.watcher.add(contentDir);
      const reload = (file: string) => {
        if (!file.startsWith(contentDir) || !file.endsWith('.md')) return;
        for (const id of [`\0${META_ID}`, `\0${SEARCH_ID}`]) {
          const mod = s.moduleGraph.getModuleById(id);
          if (mod) s.moduleGraph.invalidateModule(mod);
        }
        s.ws.send({ type: 'full-reload' });
      };
      s.watcher.on('add', reload);
      s.watcher.on('unlink', reload);
      s.watcher.on('change', reload);
    },
    resolveId(id) {
      if (id === META_ID || id === SEARCH_ID) return `\0${id}`;
      return null;
    },
    load(id) {
      if (id !== `\0${META_ID}` && id !== `\0${SEARCH_ID}`) return null;
      for (const f of walk(contentDir)) this.addWatchFile(f);
      void server;
      const { metas, search } = collect(contentDir);
      return id === `\0${META_ID}`
        ? `export default ${JSON.stringify(metas)};`
        : `export default ${JSON.stringify(search)};`;
    },
  };
}
