/**
 * 把 apps/server/skill-library/<category>/<slug>.md 编译成 src/modules/harness/skill-library.generated.json。
 *   pnpm --filter @srh/server skills:build          生成
 *   pnpm --filter @srh/server skills:build --check  只校验、不写文件（不一致时退出码 1）
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GROUP_ORDER,
  parseSkillMarkdown,
  sortLibrary,
  type LibrarySkill,
} from '../src/modules/harness/skill-library-parse';

const here = dirname(fileURLToPath(import.meta.url));
export const SOURCE_DIR = join(here, '..', 'skill-library');
export const OUTPUT_FILE = join(
  here,
  '..',
  'src',
  'modules',
  'harness',
  'skill-library.generated.json',
);

export function readLibrary(dir = SOURCE_DIR): LibrarySkill[] {
  const out: LibrarySkill[] = [];
  const errors: string[] = [];
  const seen = new Map<string, string>();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const f of readdirSync(join(dir, entry.name))) {
      if (!f.endsWith('.md')) continue;
      const path = join(dir, entry.name, f);
      const rel = relative(dir, path).replaceAll('\\', '/');
      try {
        const s = parseSkillMarkdown(readFileSync(path, 'utf8'), rel);
        if (s.category !== entry.name) throw new Error(`${rel}: category 与目录不一致`);
        if (`${s.slug}.md` !== f) throw new Error(`${rel}: 文件名应为 ${s.slug}.md`);
        if (!GROUP_ORDER[s.category].includes(s.group))
          throw new Error(`${rel}: group「${s.group}」不在 ${s.category} 的子类里`);
        const dup = seen.get(s.slug);
        if (dup) throw new Error(`${rel}: slug 与 ${dup} 重复`);
        seen.set(s.slug, rel);
        out.push(s);
      } catch (err) {
        errors.push((err as Error).message);
      }
    }
  }
  if (errors.length) throw new Error(`skill 库有 ${errors.length} 处问题：\n${errors.join('\n')}`);
  return sortLibrary(out);
}

export function renderLibrary(skills: LibrarySkill[]): string {
  return `${JSON.stringify(skills, null, 2)}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = renderLibrary(readLibrary());
  if (process.argv.includes('--check')) {
    const cur = readFileSync(OUTPUT_FILE, 'utf8');
    if (cur !== text) {
      console.error(
        'skill-library.generated.json 与源文件不一致，运行 pnpm --filter @srh/server skills:build',
      );
      process.exit(1);
    }
    console.log('skill 库一致');
  } else {
    writeFileSync(OUTPUT_FILE, text);
    console.log(`已生成 ${relative(process.cwd(), OUTPUT_FILE)}`);
  }
}
