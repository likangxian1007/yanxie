import {
  Bot,
  Boxes,
  Braces,
  Database,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  Monitor,
  PenLine,
  Server,
  ShieldCheck,
  Swords,
  Waypoints,
} from 'lucide-react';
import { LayerDiagram, type Layer, type LayerStep } from './layers';

/** 技术栈（各 package.json、Dockerfile、docker-compose.yml） */
const STACK: Layer[] = [
  {
    id: 'web',
    icon: Monitor,
    name: { zh: '浏览器前端', en: 'Web front end' },
    sub: { zh: '单页应用 · /app/', en: 'SPA · /app/' },
    chips: [
      { t: 'React', v: '19' },
      { t: 'React Router', v: '8' },
      { t: 'Vite', v: '8' },
      { t: 'Tailwind CSS', v: '4' },
      { t: 'TanStack Query', v: '5' },
      { t: 'zustand', v: '5' },
    ],
  },
  {
    id: 'editors',
    icon: PenLine,
    name: { zh: '编辑器与协同', en: 'Editors & sync' },
    sub: { zh: '每类文档一个编辑器', en: 'One editor per kind' },
    chips: [
      { t: 'Tiptap', v: '3' },
      { t: 'CodeMirror', v: '6' },
      { t: { zh: '自研表格 / 幻灯片', en: 'In-house sheets / slides' } },
      { t: 'Yjs', v: '13.6' },
      { t: 'pdf.js', v: '6' },
      { t: 'React Flow', v: '12' },
    ],
  },
  {
    id: 'shared',
    icon: Braces,
    name: { zh: '共享契约', en: 'Shared contract' },
    sub: { zh: 'packages/shared', en: 'packages/shared' },
    chips: [
      { t: 'TypeScript', v: '6.0' },
      { t: 'zod', v: '4' },
      { t: { zh: '实体 · 错误码 · WS 帧', en: 'Entities · errors · WS frames' } },
    ],
  },
  {
    id: 'server',
    icon: Server,
    name: { zh: 'Node 服务', en: 'Node server' },
    sub: { zh: '单进程单体', en: 'Single-process monolith' },
    chips: [
      { t: 'Node', v: '24' },
      { t: 'Fastify', v: '5' },
      { t: '@fastify/websocket', v: '11' },
      { t: 'Hocuspocus', v: '4.7' },
      { t: 'Drizzle ORM', v: '0.45' },
    ],
  },
  {
    id: 'db',
    icon: Database,
    name: { zh: '数据', en: 'Data' },
    sub: { zh: '唯一的存储', en: 'The only store' },
    chips: [
      { t: 'PostgreSQL', v: '16' },
      { t: { zh: 'PGlite（开发 / 测试）', en: 'PGlite (dev / test)' } },
    ],
  },
  {
    id: 'agent',
    icon: Bot,
    name: { zh: 'agent 运行时', en: 'Agent runtime' },
    sub: { zh: '与 HTTP 同进程', en: 'Same process as HTTP' },
    chips: [
      { t: { zh: 'OpenAI 兼容协议', en: 'OpenAI-compatible API' } },
      { t: 'MCP SDK', v: '1.32' },
      { t: { zh: '并发 4 轮', en: '4 concurrent turns' } },
      { t: 'prompts/*.md' },
    ],
  },
  {
    id: 'box',
    icon: Boxes,
    name: { zh: '隔离容器', en: 'Isolated containers' },
    sub: { zh: 'Compose 内网', en: 'Compose network' },
    chips: [
      { t: { zh: 'Notebook 内核', en: 'Notebook kernel' }, v: 'py3.12' },
      { t: 'pypi-proxy' },
      { t: { zh: '排版渲染', en: 'press-renderer' } },
      { t: 'SearXNG' },
      { t: 'GROBID', v: '0.9.1' },
    ],
  },
];

const STACK_STEPS: LayerStep[] = [
  {
    active: ['web'],
    caption: {
      zh: '前端是 React 19 单页应用：路由用 React Router，服务端数据由 TanStack Query 缓存，本地状态用 zustand；Vite 8 构建，编辑器这类大依赖跟着页面懒加载。',
      en: 'The front end is a React 19 single-page app: React Router for routes, TanStack Query to cache server data, zustand for local state; built with Vite 8, with heavy editors lazy-loaded per page.',
    },
  },
  {
    active: ['editors'],
    caption: {
      zh: '每类文档用合适的编辑器：富文本 Tiptap 3，LaTeX 和 Notebook 单元格 CodeMirror 6，表格和幻灯片自研。它们都绑在 Yjs 上，人和 agent 同时写不用加锁。',
      en: 'Each document kind gets a fitting editor: Tiptap 3 for rich text, CodeMirror 6 for LaTeX and notebook cells, in-house sheets and slides. All bind to Yjs, so people and agents write at once without locks.',
    },
    ms: 3200,
  },
  {
    active: ['shared'],
    caption: {
      zh: '前后端都是 TypeScript。同一份 zod schema 前端校验表单、后端校验请求；改了一个字段，两边会同时报类型错误。',
      en: 'Both ends are TypeScript. One zod schema validates the form in the browser and the request on the server; change a field and both sides fail type-checking together.',
    },
  },
  {
    active: ['server'],
    caption: {
      zh: '一个 Fastify 5 进程同时挂 REST /api/v1、/ws 事件、/collab 协同和 /mcp，鉴权只有一份实现；一个镜像、一条 docker compose up 就能部署。',
      en: 'One Fastify 5 process serves REST /api/v1, /ws events, /collab sync and /mcp with a single auth path; one image and one docker compose up deploy it.',
    },
    ms: 3200,
  },
  {
    active: ['db'],
    caption: {
      zh: '只用一个 PostgreSQL 16：业务数据和事件在同一个事务里写，认领、积分账本、版本号都靠行约束。开发和测试用 PGlite，不装数据库也跑的是真 Postgres 方言。',
      en: 'A single PostgreSQL 16: business rows and events commit in one transaction; claims, the credit ledger and versions rely on row constraints. Dev and tests use PGlite, real Postgres dialect with nothing to install.',
    },
    ms: 3400,
  },
  {
    active: ['agent'],
    caption: {
      zh: 'agent 运行时与 HTTP 服务同进程，直接复用数据库、总线和鉴权，全局最多 4 轮并发。模型统一走 OpenAI 兼容协议，换服务商只改配置。',
      en: 'The agent runtime lives in the same process as HTTP, reusing the database, bus and auth, with at most 4 turns at once. Every model speaks the OpenAI-compatible API, so switching provider is config only.',
    },
    ms: 3200,
  },
  {
    active: ['box'],
    caption: {
      zh: '跑用户代码或重型解析的放进容器：Notebook 内核按项目一个、只能经 pypi-proxy 装包；排版渲染完全断网；SearXNG 和 GROBID 只在 Compose 内网，不对公网开端口。',
      en: 'User code and heavy parsing run in containers: one notebook kernel per project that can only install via pypi-proxy; the press renderer has no network; SearXNG and GROBID stay on the Compose network with no public ports.',
    },
    ms: 3400,
  },
];

export function Stack() {
  return (
    <LayerDiagram
      title={{ zh: '技术栈分层', en: 'The stack, layer by layer' }}
      layers={STACK}
      steps={STACK_STEPS}
      mode="stack"
    />
  );
}

/** 安全防线（deploy/Caddyfile、modules/auth、realtime/access.ts、claims、sandbox、websearch/net.ts） */
const DEFENSE: Layer[] = [
  {
    id: 'proxy',
    icon: Globe,
    name: { zh: '反向代理', en: 'Reverse proxy' },
    sub: { zh: 'Caddy / nginx', en: 'Caddy / nginx' },
    chips: [
      { t: 'HTTPS' },
      { t: { zh: '安全响应头 · CSP', en: 'Security headers · CSP' } },
      { t: { zh: '请求体 ≤ 200 MB', en: 'Body ≤ 200 MB' } },
      { t: { zh: 'app 只监听本机', en: 'app listens on localhost' } },
    ],
    stop: { zh: '直连应用端口', en: 'Direct access to the app port' },
  },
  {
    id: 'identity',
    icon: KeyRound,
    name: { zh: '身份', en: 'Identity' },
    sub: { zh: 'Cookie 或 API 令牌', en: 'Cookie or API token' },
    chips: [
      { t: 'srh_session', v: 'httpOnly · lax' },
      { t: 'srh_pat_…', v: 'Bearer' },
      { t: { zh: '库里只存 SHA-256', en: 'Only SHA-256 stored' } },
      { t: { zh: '登录失败 15 分钟 5 次', en: '5 failed logins / 15 min' } },
    ],
    stop: { zh: '无效令牌 401，不退回 Cookie', en: 'Bad token → 401, no Cookie fallback' },
  },
  {
    id: 'origin',
    icon: Fingerprint,
    name: { zh: '来源校验', en: 'Origin check' },
    sub: { zh: '写请求 · /ws · /collab · /mcp', en: 'Writes · /ws · /collab · /mcp' },
    chips: [{ t: 'isAllowedOrigin' }, { t: 'sameSite=lax' }],
    stop: { zh: '跨站请求、WebSocket 劫持', en: 'CSRF, cross-site WebSocket' },
  },
  {
    id: 'role',
    icon: ShieldCheck,
    name: { zh: '角色守卫', en: 'Role guard' },
    sub: { zh: 'requireProject', en: 'requireProject' },
    chips: [
      { t: 'view · write · manage · delete' },
      { t: { zh: '访客只读', en: 'Guests read-only' } },
    ],
    stop: { zh: '非成员一律 404', en: 'Non-members always get 404' },
  },
  {
    id: 'conflict',
    icon: Lock,
    name: { zh: '认领与版本', en: 'Claims & versions' },
    sub: { zh: '并发写入', en: 'Concurrent writes' },
    chips: [{ t: 'claim_conflict 409' }, { t: 'version_conflict 409' }],
    stop: { zh: '覆盖别人正在改的内容', en: 'Overwriting work in progress' },
  },
  {
    id: 'sandbox',
    icon: Swords,
    name: { zh: '隔离执行', en: 'Sandboxed code' },
    sub: { zh: '用户代码', en: 'User code' },
    chips: [
      { t: { zh: 'Notebook：内网 + 只放行 PyPI', en: 'Notebook: internal net + PyPI only' } },
      { t: { zh: '排版渲染：断网', en: 'Press renderer: no network' } },
      { t: { zh: 'LaTeX：--untrusted，可选 bwrap', en: 'LaTeX: --untrusted, optional bwrap' } },
    ],
    stop: { zh: '代码摸到内网或外网', en: 'Code reaching inner or outer networks' },
  },
  {
    id: 'egress',
    icon: Waypoints,
    name: { zh: '出站守卫', en: 'Egress guard' },
    sub: { zh: 'fetch_url · MCP', en: 'fetch_url · MCP' },
    chips: [
      { t: { zh: '只连公网地址', en: 'Public addresses only' } },
      { t: { zh: '建连时再验 IP', en: 'Re-check IP on connect' } },
      { t: { zh: '重定向 ≤ 5 跳逐跳复查', en: '≤ 5 redirects, each re-checked' } },
    ],
    stop: { zh: '借道访问内网、云元数据', en: 'SSRF into private nets, metadata' },
  },
];

const DEFENSE_STEPS: LayerStep[] = [
  {
    active: ['proxy'],
    caption: {
      zh: '浏览器只连宿主机上的反向代理：HTTPS、安全响应头、请求体 200 MB 上限都在这里。应用容器只监听本机回环地址，外面直接连不到。',
      en: 'Browsers only reach the reverse proxy on the host: HTTPS, security headers and the 200 MB body cap live here. The app container listens on localhost only, so it cannot be reached directly.',
    },
  },
  {
    active: ['identity'],
    caption: {
      zh: '每个请求先认人：网页用 srh_session Cookie，脚本和外部 agent 用 srh_pat_ 开头的令牌。两者库里都只存 SHA-256；带了无效令牌直接 401，不会悄悄退回 Cookie。',
      en: 'Every request is identified first: the srh_session cookie for the web, srh_pat_ tokens for scripts and external agents. Only SHA-256 hashes are stored; an invalid token is a flat 401, never a silent cookie fallback.',
    },
    ms: 3400,
  },
  {
    active: ['origin'],
    caption: {
      zh: '浏览器发来的写请求、/ws、/collab、/mcp 握手都校验 Origin；Cookie 的 sameSite=lax 是第二层，挡住跨站伪造请求。',
      en: 'Browser writes and the /ws, /collab and /mcp handshakes all check Origin; the cookie’s sameSite=lax is a second layer against cross-site forgery.',
    },
  },
  {
    active: ['role'],
    caption: {
      zh: '进项目先过 requireProject：角色折算成 view / write / manage / delete 四种能力。不是成员一律 404，连项目存不存在都不透露；访客只能看。',
      en: 'Project routes pass requireProject: roles fold into view / write / manage / delete. Non-members always get 404, not even revealing the project exists; guests can only read.',
    },
    ms: 3200,
  },
  {
    active: ['conflict'],
    caption: {
      zh: '多人和 agent 同时改：agent 写共享资源前必须持有认领，重叠就 409 claim_conflict；记忆、稿件这类用版本号，基于旧版本的写入返回 409 version_conflict。',
      en: 'People and agents writing at once: an agent needs a claim before writing shared resources, overlaps get 409 claim_conflict; memory and manuscripts use versions, and stale writes get 409 version_conflict.',
    },
    ms: 3200,
  },
  {
    active: ['sandbox'],
    caption: {
      zh: '用户代码不在应用进程里跑：Notebook 内核在项目专属容器里，网络只放行 PyPI 代理；排版渲染器 network_mode: none；LaTeX 子进程禁 shell-escape，可再套 bwrap。',
      en: 'User code never runs in the app: notebook kernels live in per-project containers whose only exit is the PyPI proxy; the press renderer has network_mode: none; LaTeX runs without shell-escape, optionally inside bwrap.',
    },
    ms: 3400,
  },
  {
    active: ['egress'],
    caption: {
      zh: 'agent 抓网页时服务器只连公网：解析出的地址先过一遍，建连时再验实际 IP 防 DNS rebinding；重定向手动跟随最多 5 跳，每跳重新检查。',
      en: 'When an agent fetches a page the server only connects to public addresses: resolved IPs are checked, then re-checked at connect time against DNS rebinding; redirects are followed manually, at most 5, each re-checked.',
    },
    ms: 3400,
  },
];

export function Security() {
  return (
    <LayerDiagram
      title={{ zh: '一个请求要过的防线', en: 'Layers a request passes through' }}
      layers={DEFENSE}
      steps={DEFENSE_STEPS}
      mode="defense"
    />
  );
}
