/* global process, console */
// 从依赖锁生成服务端的包清单（apps/server/src/modules/notebooks/envs/manifest.generated.json）。
// 界面上「计算环境」的包清单、agent 看到的预装包都来自这里；镜像构建后的自检报告会再给出实测版本。
//   node deploy/kernel/envs/gen-manifest.mjs
// 服务端测试会核对这个文件与锁文件一致（apps/server/test/notebooks/envs.test.ts）。
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../../apps/server/src/modules/notebooks/envs/manifest.generated.json');

/** requirements.lock / apt.lock → [[名字, 版本], …]（按名字排序） */
export function parseLock(text, sep) {
  const rows = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line || line.startsWith('-')) continue;
    const i = line.indexOf(sep);
    if (i <= 0) continue;
    rows.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + sep.length).trim()]);
  }
  return rows.sort((a, b) => a[0].localeCompare(b[0]));
}

/** requirements.in 里直接写的包（展开 -r 引用的文件）：界面上的「主打包」 */
export function directNames(file) {
  const names = [];
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('-r ')) names.push(...directNames(resolve(dirname(file), line.slice(3).trim())));
    else if (!line.startsWith('-')) names.push(line.split(/[<>=!~;[ ]/)[0].toLowerCase().replace(/_/g, '-'));
  }
  return names;
}

export function buildManifest(envsDir = here) {
  const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
  const envs = {};
  for (const id of readdirSync(envsDir).sort()) {
    const dir = join(envsDir, id);
    if (!statSync(dir).isDirectory()) continue;
    const lock = readFileSync(join(dir, 'requirements.lock'), 'utf8');
    const apt = existsSync(join(dir, 'apt.lock')) ? readFileSync(join(dir, 'apt.lock'), 'utf8') : '';
    envs[id] = {
      lockHash: sha(lock + apt),
      direct: [...new Set(directNames(join(dir, 'requirements.in')))],
      python: parseLock(lock, '=='),
      apt: parseLock(apt, '='),
    };
  }
  return { generatedBy: 'deploy/kernel/envs/gen-manifest.mjs', envs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(out, `${JSON.stringify(buildManifest(), null, 1)}\n`);
  console.log(`已写入 ${out}`);
}
