/// <reference types="vite/client" />

/** 前端构建版本（apps/web/package.json 的 version，vite define 注入） */
declare const __APP_VERSION__: string;

/** 构建信息：版本号（北京时间日期）、提交短哈希、构建时间（apps/web/tooling/build-info.ts） */
declare const __BUILD_INFO__: { version: string; sha: string; builtAt: string };
