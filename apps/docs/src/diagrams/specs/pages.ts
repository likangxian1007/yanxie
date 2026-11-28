import { AppWindow, Bot, Database, History, MessageSquare, ShieldCheck } from 'lucide-react';
import type { FlowSpec } from '../types';

/**
 * 交互页面（modules/pages：service.ts publishPage / getPageVersion；agents/tools/pages.ts publish_page；
 * agents/tools/messaging.ts 校验 kind=page 的产出；web features/pages PageViewerPanel 的沙箱 iframe）
 */
export const interactivePages: FlowSpec = {
  title: { zh: '一个交互页面从发布到打开', en: 'An interactive page, from publish to open' },
  height: 300,
  narrowHeight: 560,
  nodes: [
    {
      id: 'agent',
      x: 80,
      y: 72,
      w: 128,
      tone: 'agent',
      icon: Bot,
      label: { zh: 'agent', en: 'Agent' },
      sub: { zh: 'publish_page', en: 'publish_page' },
      narrow: { x: 92, y: 36, w: 150 },
    },
    {
      id: 'store',
      x: 300,
      y: 72,
      w: 150,
      tone: 'service',
      icon: Database,
      label: { zh: '页面与版本', en: 'Page + versions' },
      sub: { zh: 'project_page_versions', en: 'project_page_versions' },
      narrow: { x: 268, y: 36, w: 150 },
    },
    {
      id: 'hist',
      x: 540,
      y: 72,
      w: 140,
      tone: 'neutral',
      icon: History,
      label: { zh: '再次发布', en: 'Republish' },
      sub: { zh: '同一 page_id · 新版本', en: 'Same page_id · new version' },
      narrow: { x: 180, y: 140, w: 190 },
    },
    {
      id: 'reply',
      x: 80,
      y: 200,
      w: 128,
      tone: 'model',
      icon: MessageSquare,
      label: { zh: '回复卡片', en: 'Reply card' },
      sub: { zh: 'outputs kind=page', en: 'outputs kind=page' },
      narrow: { x: 92, y: 252, w: 150 },
    },
    {
      id: 'panel',
      x: 300,
      y: 200,
      w: 150,
      tone: 'user',
      icon: AppWindow,
      label: { zh: '聊天旁的面板', en: 'Side panel' },
      sub: { zh: '版本切换', en: 'Version switcher' },
      narrow: { x: 268, y: 252, w: 150 },
    },
    {
      id: 'sandbox',
      x: 540,
      y: 200,
      w: 140,
      tone: 'neutral',
      icon: ShieldCheck,
      label: { zh: '沙箱 iframe', en: 'Sandboxed iframe' },
      sub: { zh: '不同源 · 无登录态', en: 'Opaque origin · no session' },
      narrow: { x: 180, y: 380, w: 190 },
    },
  ],
  edges: [
    { id: 'a-s', from: 'agent', to: 'store' },
    { id: 's-h', from: 'store', to: 'hist', dashed: true },
    { id: 'a-r', from: 'agent', to: 'reply' },
    { id: 'r-p', from: 'reply', to: 'panel' },
    {
      id: 's-p',
      from: 'store',
      to: 'panel',
      label: { zh: '按版本取 HTML', en: 'HTML by version' },
      hideNarrowLabel: true,
    },
    { id: 'p-x', from: 'panel', to: 'sandbox', tone: 'success' },
  ],
  steps: [
    {
      caption: {
        zh: 'agent 调 publish_page，交一段 HTML（上限 512 KB）。片段会被补成完整文档，再写进页面表和版本表，返回 page_id 和版本号。',
        en: 'The agent calls publish_page with up to 512 KB of HTML. A fragment is wrapped into a full document, written to the page and version tables, and the call returns the page_id and version.',
      },
      nodes: ['agent', 'store'],
      edges: ['a-s'],
      packets: [{ edge: 'a-s', label: { zh: 'HTML', en: 'HTML' } }],
      ms: 3600,
    },
    {
      caption: {
        zh: '带上同一个 page_id 再发布，就在同一页面下加一版；加版本时锁住页面行，两次并发发布不会撞号。旧版本一直保留。',
        en: 'Publishing again with the same page_id adds a version to that page. The page row is locked while the version is added, so two concurrent publishes never share a number, and old versions are kept.',
      },
      nodes: ['store', 'hist'],
      edges: ['s-h'],
      packets: [{ edge: 's-h' }],
      ms: 3400,
    },
    {
      caption: {
        zh: 'agent 在回复的 outputs 里附上 {kind: page}。发出前服务端核对页面确实属于这个课题、当前请求人看得到，回复上才出现卡片。',
        en: 'The agent attaches {kind: page} to its reply outputs. Before sending, the server checks the page belongs to this project and the requester can see it; only then does the card appear on the reply.',
      },
      nodes: ['agent', 'reply'],
      edges: ['a-r'],
      packets: [{ edge: 'a-r', label: { zh: '卡片', en: 'card' } }],
      ms: 3600,
    },
    {
      caption: {
        zh: '点卡片，地址栏记下 ?page=…&pv=…，聊天旁打开面板，按版本取 HTML。刷新或把链接发给同组成员，打开的还是同一版。',
        en: 'Clicking the card records ?page=…&pv=… in the URL and opens the side panel, which fetches the HTML for that version. Refreshing or sharing the link opens the same version.',
      },
      nodes: ['reply', 'panel', 'store'],
      edges: ['r-p', 's-p'],
      packets: [{ edge: 's-p' }],
      ms: 3600,
    },
    {
      caption: {
        zh: '页面放进 srcdoc 的 iframe，sandbox 只允许脚本、表单、弹窗和下载，不给 allow-same-origin：页面是不透明源，读不到研协的 Cookie 和 localStorage，也带不上登录态调接口。',
        en: 'The page runs in a srcdoc iframe whose sandbox allows scripts, forms, popups and downloads but not allow-same-origin. It has an opaque origin, so it cannot read 研协 cookies or localStorage or call the API with the session.',
      },
      nodes: ['panel', 'sandbox'],
      edges: ['p-x'],
      packets: [{ edge: 'p-x', tone: 'success' }],
      ms: 4000,
    },
  ],
};
