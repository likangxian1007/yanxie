/**
 * 标题锚点：构建期（content-plugin 生成目录和搜索索引）与运行期（Markdown 渲染）共用，保证 id 一致。
 * 中文原样保留，空白变 `-`，去掉标点；同一页重复的标题依次加 -2、-3。
 */
export function plainHeading(raw: string): string {
  return raw
    .replace(/<[^>]+>/gu, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/[`*_~]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function slugify(text: string): string {
  const s = plainHeading(text)
    .toLowerCase()
    .replace(/[\s/]+/gu, '-')
    .replace(/[^\p{L}\p{N}\-_.]/gu, '')
    .replace(/\.+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-|-$/gu, '');
  return s || 'section';
}

export function makeSlugger(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = slugify(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  };
}
