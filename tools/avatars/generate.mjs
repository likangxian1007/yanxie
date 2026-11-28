// 生成预置头像库：apps/web/public/avatars/*.svg + packages/shared/src/avatars-presets.ts
//
// 头像图形来自 DiceBear（代码 MIT），这里只选 CC0 1.0 的风格，另加 Bottts（作者声明可免费商用），
// 来源与许可证见 apps/web/public/avatars/CREDITS.md。生成结果提交进仓库，运行时不依赖 DiceBear。
//
// 重新生成：
//   cd tools/avatars
//   npm i --no-save @dicebear/core@10 @dicebear/styles@10
//   node generate.mjs
//
// 已上线的 id 不要删、不要改种子：用户选中的就是 `preset:<id>`。要加新头像，只在列表末尾追加。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Avatar, Style } from '@dicebear/core';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const require = createRequire(import.meta.url);
const outDir = join(root, 'apps/web/public/avatars');
mkdirSync(outDir, { recursive: true });

/** 柔和的底色：浅色、深色主题下都不刺眼，相邻头像也容易区分 */
const BG = [
  'dbeafe',
  'e0e7ff',
  'ede9fe',
  'fce7f3',
  'ffe4e6',
  'ffedd5',
  'fef3c7',
  'ecfccb',
  'dcfce7',
  'ccfbf1',
  'e0f2fe',
  'f1f5f9',
];

/** 分组 → [风格, 数量, 额外选项]；顺序就是选择器里的顺序 */
const GROUPS = [
  [
    'people',
    [
      ['notionists', 18, { scale: 1.08 }],
      ['lorelei', 18, {}],
      ['open-peeps', 18, { scale: 0.92 }],
    ],
  ],
  [
    'creatures',
    [
      ['critters', 14, {}],
      ['clay', 14, {}],
      ['sprouts', 8, {}],
      ['moods', 8, {}],
    ],
  ],
  [
    'robots',
    [
      ['bottts', 12, { scale: 0.9 }],
      ['voxel-bot', 10, {}],
    ],
  ],
  [
    'pixel',
    [
      ['pixel-art', 10, {}],
      ['voxel-art', 10, {}],
    ],
  ],
  [
    'nature',
    [
      ['planets', 8, {}],
      ['landscape', 8, {}],
    ],
  ],
  [
    'abstract',
    [
      ['patchwork', 10, {}],
      ['shapes', 10, {}],
    ],
  ],
];

const styleCache = new Map();
function styleOf(name) {
  if (!styleCache.has(name)) {
    const file = require.resolve(`@dicebear/styles/${name}.json`);
    styleCache.set(name, new Style(JSON.parse(readFileSync(file, 'utf8'))));
  }
  return styleCache.get(name);
}

const manifest = [];
let count = 0;
for (const [group, styles] of GROUPS) {
  const ids = [];
  for (const [name, n, extra] of styles) {
    for (let i = 1; i <= n; i++) {
      const id = `${name}-${String(i).padStart(2, '0')}`;
      // 底色按序轮换而不是随机，同一风格里相邻的头像底色一定不同
      const bg = BG[(i * 5 + name.length) % BG.length];
      const svg = new Avatar(styleOf(name), {
        seed: `yanxie-${name}-${i}`,
        backgroundColor: [bg],
        size: 128,
        ...extra,
      }).toString();
      writeFileSync(join(outDir, `${id}.svg`), svg);
      ids.push(id);
      count++;
    }
  }
  manifest.push([group, ids]);
}

const ts = `// 由 tools/avatars/generate.mjs 生成，不要手改。
// 预置头像：用户选中后 users.avatar_url 存 \`preset:<id>\`，图片在 apps/web/public/avatars/<id>.svg。

export const AVATAR_PRESET_GROUPS = [
${manifest
  .map(
    ([group, ids]) =>
      `  {\n    id: '${group}',\n    items: [\n${ids.map((id) => `      '${id}',`).join('\n')}\n    ],\n  },`,
  )
  .join('\n')}
] as const;
`;
writeFileSync(join(root, 'packages/shared/src/avatars-presets.ts'), ts);
// eslint-disable-next-line no-undef -- 命令行脚本
console.log(`generated ${count} avatars`);
