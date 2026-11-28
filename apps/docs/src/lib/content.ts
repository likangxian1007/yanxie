import metas from 'virtual:docs-meta';
import type { PageMeta } from '../../content-plugin';
import type { Lang } from '../i18n';

export type { PageMeta };
export const SECTIONS = ['guide', 'learn', 'compare', 'engineering', 'faq'] as const;
export type Section = (typeof SECTIONS)[number];

export function isSection(s: string): s is Section {
  return (SECTIONS as readonly string[]).includes(s);
}

/** 正文分块：每页一个，按需加载 */
const bodies = import.meta.glob('../content/*/*/*.md', {
  query: '?raw',
  import: 'default',
}) as Record<string, () => Promise<string>>;

const key = (lang: string, section: string, slug: string) => `${lang}/${section}/${slug}`;
const byKey = new Map(metas.map((m) => [key(m.lang, m.section, m.slug), m]));

export interface ResolvedPage {
  meta: PageMeta;
  /** 英文缺页，退回中文 */
  fallback: boolean;
}

export function findPage(lang: Lang, section: string, slug: string): ResolvedPage | null {
  const own = byKey.get(key(lang, section, slug));
  if (own) return { meta: own, fallback: false };
  const zh = lang === 'en' ? byKey.get(key('zh', section, slug)) : undefined;
  return zh ? { meta: zh, fallback: true } : null;
}

/** 某语言下某分区的全部页面（英文缺页的用中文补上），按 order 排 */
export function pagesOf(lang: Lang, section: string): ResolvedPage[] {
  const slugs = new Set(metas.filter((m) => m.section === section).map((m) => m.slug));
  return [...slugs]
    .map((slug) => findPage(lang, section, slug))
    .filter((p): p is ResolvedPage => !!p)
    .sort((a, b) => a.meta.order - b.meta.order || a.meta.slug.localeCompare(b.meta.slug));
}

export interface NavGroup {
  name: string;
  pages: ResolvedPage[];
}

/** 侧栏分组：组的先后按组内最小 order */
export function groupsOf(lang: Lang, section: string): NavGroup[] {
  const groups = new Map<string, ResolvedPage[]>();
  for (const p of pagesOf(lang, section)) {
    const g = p.meta.group || '—';
    groups.set(g, [...(groups.get(g) ?? []), p]);
  }
  return [...groups.entries()]
    .map(([name, pages]) => ({ name, pages }))
    .sort((a, b) => a.pages[0]!.meta.order - b.pages[0]!.meta.order);
}

/** 这一页有没有英文原稿（不算退回中文的情况） */
export function hasEnglish(section: string, slug: string): boolean {
  return byKey.has(key('en', section, slug));
}

export async function loadBody(meta: PageMeta): Promise<string> {
  const load = bodies[`../content/${meta.lang}/${meta.section}/${meta.slug}.md`];
  if (!load) throw new Error(`missing page ${meta.lang}/${meta.section}/${meta.slug}`);
  const raw = await load();
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u, '');
}

/** 悬停预取：触发分块下载，不处理结果 */
export function prefetch(meta: PageMeta): void {
  void loadBody(meta).catch(() => undefined);
}

export function allMetas(): PageMeta[] {
  return metas;
}
