import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { docsContent } from './content-plugin';
import { docsSeo } from './seo-plugin';

/**
 * 使用说明站：静态站点，挂在 https://co.thinkloft.io/docs/ 。
 * 更新日志读平台的公开接口（同域 /app/api/v1/public/changelog），本地开发时代理到 :8787。
 */
export default defineConfig({
  base: '/docs/',
  plugins: [react(), tailwindcss(), docsContent(), docsSeo()],
  server: {
    port: 5190,
    proxy: {
      '/app/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/app/u, ''),
      },
    },
  },
  preview: { port: 4190 },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'motion',
              test: /[\\/]node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/,
              priority: 30,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    testTimeout: 20_000,
  },
});
