import { execSync } from 'node:child_process';
import type { Plugin } from 'vite';

/**
 * 构建信息：版本号（北京时间构建日期 YYYY.MM.DD）、提交短哈希、构建时间。
 * - 编译进前端（__BUILD_INFO__），左上角版本徽标显示；
 * - 同时写一份 version.json 到产物根目录（服务端按 no-cache 托管），
 *   已打开的旧页面定期拉它，发现服务器上已是更新的构建就提示「立即更新」。
 * 提交哈希优先取 VITE_BUILD_SHA（Docker 构建上下文里没有 .git，由 deploy.sh 传入），其次本地 git。
 */
export interface BuildInfo {
  version: string;
  sha: string;
  builtAt: string;
}

function gitSha(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return '';
  }
}

export function readBuildInfo(now = new Date()): BuildInfo {
  // 北京时间的日期，和更新日志的版本号（2026.11.26.13）前缀一致
  const bj = new Date(now.getTime() + 8 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const version = `${bj.getUTCFullYear()}.${pad(bj.getUTCMonth() + 1)}.${pad(bj.getUTCDate())}`;
  const sha = (process.env.VITE_BUILD_SHA ?? '').trim() || gitSha() || 'dev';
  return { version, sha, builtAt: now.toISOString() };
}

export function buildInfoPlugin(info: BuildInfo): Plugin {
  const json = JSON.stringify(info);
  return {
    name: 'srh-build-info',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0]?.endsWith('/version.json')) {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(json);
          return;
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: json });
    },
  };
}
