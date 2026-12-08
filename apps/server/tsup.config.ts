import { defineConfig } from 'tsup';

/**
 * 生产构建：打包服务、独立迁移与凭据维护命令，包含 @srh/shared。
 * 第三方依赖保持 external，由镜像里的 node_modules 提供。
 */
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    migrate: 'src/db/migrate-cli.ts',
    credentials: 'src/lib/credentials/cli.ts',
  },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: ['@srh/shared'],
});
