declare module 'virtual:docs-meta' {
  import type { PageMeta } from '../content-plugin';
  const metas: PageMeta[];
  export default metas;
}
declare module 'virtual:docs-search' {
  import type { SearchEntry } from '../content-plugin';
  const entries: SearchEntry[];
  export default entries;
}
