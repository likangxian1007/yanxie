/**
 * 打包研协本机助手（docs/desktop-client.md §5）：index.mjs + desktop.mjs + desktop-win.mjs
 * → 单个 CJS 文件 → Node SEA（单文件可执行程序）。
 *
 *   node tools/compute-node/build-desktop.mjs
 *
 * 产物在 tools/compute-node/dist/：研协本机助手.exe（Windows）与同内容的 ASCII 名 yanxie-desktop.exe。
 * 打包出来的 exe 启动后自动进入本机助手模式（index.mjs 里 node:sea 的 isSea()）。
 *
 * 同时打 Mac 的脚本安装包 yanxie-desktop-mac.tar.gz（index.mjs + desktop.mjs + desktop-mac.mjs +
 * install-mac.sh + README.txt）：Windows 上没法构建、签名 Mac 程序，Mac 版就用本机 Node 运行这几个文件。
 * 只打 Mac 包：node tools/compute-node/build-desktop.mjs --mac（= pnpm build:desktop:mac）。
 *
 * 需要：当前运行的 Node ≥ 22（用它自己的 node.exe 做底座）、esbuild（仓库里 tsup 带的那份即可）、
 * 能联网下载 postject（npx）。签名工具 signtool 有就先去掉 node.exe 原签名，没有就跳过
 * （注入后原签名本来就失效；正式发布再用自己的证书签名）。
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const HERE = import.meta.dirname;
const ROOT = resolve(HERE, '../..');
const DIST = join(HERE, 'dist');
const BUNDLE = join(DIST, 'yanxie-desktop.cjs');
const BLOB = join(DIST, 'yanxie-desktop.blob');
const SEA_CONFIG = join(DIST, 'sea-config.json');
const EXE_ASCII = join(
  DIST,
  process.platform === 'win32' ? 'yanxie-desktop.exe' : 'yanxie-desktop',
);
const EXE_CN = join(DIST, process.platform === 'win32' ? '研协本机助手.exe' : '研协本机助手');
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const POSTJECT = 'postject@1.0.0-alpha.6';

const log = (s) => console.log(`[build-desktop] ${s}`);

/** esbuild：先找自己能解析到的，再借 apps/server 的 tsup 依赖（不改 lockfile） */
async function loadEsbuild() {
  try {
    return await import('esbuild');
  } catch {
    const fromTsup = createRequire(
      createRequire(join(ROOT, 'apps/server/package.json')).resolve('tsup/package.json'),
    );
    return fromTsup('esbuild');
  }
}

function run(cmd, args, opts = {}) {
  log(`$ ${cmd} ${args.join(' ')}`);
  // Windows 上 npx 是 .cmd，只能经 shell 启动：自己把参数加引号拼成一条命令（路径里可能有空格）
  const r =
    process.platform === 'win32' && cmd === 'npx'
      ? spawnSync([cmd, ...args].map((a) => (/[\s"]/u.test(a) ? `"${a}"` : a)).join(' '), {
          stdio: 'inherit',
          shell: true,
          ...opts,
        })
      : spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} 失败（退出码 ${r.status}）`);
}

function findSigntool() {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync('where.exe', ['signtool'], { encoding: 'utf8', stdio: 'pipe' });
    return out.split(/\r?\n/u).find(Boolean) ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- Mac 版：脚本安装包

const MAC_TARBALL = join(DIST, 'yanxie-desktop-mac.tar.gz');
const MAC_FILES = ['index.mjs', 'desktop.mjs', 'desktop-mac.mjs', 'install-mac.sh'];
const MAC_README = `研协本机助手 · macOS 版（脚本安装）

需要 Node.js 22 或更新（https://nodejs.org/ 或 brew install node）。

  1. 解压后打开「终端」，进入这个目录：  cd ~/Downloads/yanxie-desktop-mac
  2. 安装并启动：                        bash install-mac.sh
     登录后自动启动：                    bash install-mac.sh --autostart
     卸载：                              bash install-mac.sh --uninstall
  3. 第一次启动会打开本机控制台，填入研协网页「算力 → 我的电脑」上的配对码。

电脑控制默认关闭；要用的话在本机控制台打开，并在 系统设置 → 隐私与安全性 里给
「辅助功能」「屏幕与系统录音」权限（安装脚本最后会打印详细步骤）。
紧急停止：Control+Option+Shift+Q，或菜单栏「研」→ 立即停止电脑控制。

说明：Mac 版还没有在真的 Mac 上完整验证过，遇到问题请反馈。详见仓库 docs/desktop-client.md。
`;

/** 最小的 ustar 打包（只有普通文件，不依赖系统 tar，Windows 上也能打出 Mac 用的包） */
function tarGz(entries) {
  const blocks = [];
  const field = (buf, off, len, str) => buf.write(str, off, len, 'utf8');
  const octal = (n, len) => `${n.toString(8).padStart(len - 1, '0')}\0`;
  const mtime = Math.floor(Date.now() / 1000);
  for (const { name, data, mode } of entries) {
    if (Buffer.byteLength(name) > 100) throw new Error(`文件名太长：${name}`);
    const h = Buffer.alloc(512);
    field(h, 0, 100, name);
    field(h, 100, 8, octal(mode, 8));
    field(h, 108, 8, octal(0, 8));
    field(h, 116, 8, octal(0, 8));
    field(h, 124, 12, octal(data.length, 12));
    field(h, 136, 12, octal(mtime, 12));
    field(h, 148, 8, '        ');
    field(h, 156, 1, '0');
    field(h, 257, 6, 'ustar\0');
    field(h, 263, 2, '00');
    let sum = 0;
    for (const b of h) sum += b;
    field(h, 148, 8, `${sum.toString(8).padStart(6, '0')}\0 `);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks), { level: 9 });
}

function buildMacTarball() {
  const dir = 'yanxie-desktop-mac';
  const entries = MAC_FILES.map((f) => ({
    name: `${dir}/${f}`,
    data: readFileSync(join(HERE, f)),
    mode: f.endsWith('.sh') ? 0o755 : 0o644,
  }));
  entries.push({ name: `${dir}/README.txt`, data: Buffer.from(MAC_README, 'utf8'), mode: 0o644 });
  mkdirSync(DIST, { recursive: true });
  writeFileSync(MAC_TARBALL, tarGz(entries));
  log(`完成：${MAC_TARBALL}（${(statSync(MAC_TARBALL).size / 1024).toFixed(0)} KB）`);
}

async function main() {
  // --mac：只打 Mac 的脚本安装包（不需要 esbuild / postject，任何系统上都能打）
  if (process.argv.includes('--mac')) {
    buildMacTarball();
    log('放到服务器 STORAGE_DIR/desktop/ 下，网页「算力 → 我的电脑」即可下载');
    return;
  }
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  buildMacTarball();

  // 1. 打成一个 CJS 文件。SEA 的主脚本是 CommonJS，只能 require 内置模块：
  //    - 相对路径的动态 import（./desktop.mjs、./desktop-win.mjs）由 esbuild 打进同一个文件；
  //    - import('node:sea') 等内置模块的动态 import 改写成 require（SEA 里没有 import() 回调）；
  //    - import.meta.url 换成可执行文件自己的路径：index.mjs 末尾「是不是被直接运行」的判断随之成立，
  //      config.json 也从 exe 所在目录找。
  const esbuild = await loadEsbuild();
  await esbuild.build({
    entryPoints: [join(HERE, 'index.mjs')],
    outfile: BUNDLE,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    supported: { 'dynamic-import': false },
    define: { 'import.meta.url': '__srhSelfUrl', 'import.meta.dirname': '__srhSelfDir' },
    banner: {
      js: [
        '"use strict";',
        'const __srhSelfPath = require("node:path").resolve(process.argv[1] || process.execPath);',
        'const __srhSelfUrl = require("node:url").pathToFileURL(__srhSelfPath).href;',
        'const __srhSelfDir = require("node:path").dirname(__srhSelfPath);',
      ].join('\n'),
    },
    legalComments: 'none',
    logLevel: 'warning',
  });
  log(`bundle: ${BUNDLE}（${(statSync(BUNDLE).size / 1024).toFixed(0)} KB）`);

  // 2. SEA 配置与 blob
  writeFileSync(
    SEA_CONFIG,
    JSON.stringify(
      {
        main: BUNDLE,
        output: BLOB,
        disableExperimentalSEAWarning: true,
        useSnapshot: false,
        useCodeCache: false,
      },
      null,
      2,
    ),
  );
  run(process.execPath, ['--experimental-sea-config', SEA_CONFIG]);

  // 3. 复制 node 底座，去签名（可选），注入 blob
  copyFileSync(process.execPath, EXE_ASCII);
  const signtool = findSigntool();
  if (signtool) run(signtool, ['remove', '/s', EXE_ASCII]);
  else if (process.platform === 'win32')
    log('没有找到 signtool，跳过去签名（注入后原签名失效，不影响运行）');
  const postjectArgs = [
    '--yes',
    POSTJECT,
    EXE_ASCII,
    'NODE_SEA_BLOB',
    BLOB,
    '--sentinel-fuse',
    FUSE,
  ];
  if (process.platform === 'darwin') postjectArgs.push('--macho-segment-name', 'NODE_SEA');
  run('npx', postjectArgs, { cwd: DIST });
  copyFileSync(EXE_ASCII, EXE_CN);

  for (const f of [EXE_ASCII, EXE_CN])
    log(`完成：${f}（${(statSync(f).size / 1024 / 1024).toFixed(1)} MB）`);
  log(`放到服务器 STORAGE_DIR/desktop/ 下，网页「算力 → 我的电脑」即可下载`);
}

main().catch((err) => {
  console.error(`[build-desktop] ${err.message ?? err}`);
  process.exit(1);
});
