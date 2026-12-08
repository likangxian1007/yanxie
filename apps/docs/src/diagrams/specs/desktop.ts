import { Bot, Cpu, FileLock2, Laptop, MonitorSmartphone, Server, ShieldCheck } from 'lucide-react';
import type { FlowSpec } from '../types';

/**
 * 研协本机助手的电脑控制（agents/tools/computer.ts、modules/compute/desktop.ts、
 * tools/compute-node/desktop.mjs、desktop-win.mjs；docs/desktop-client.md）
 */
export const desktopControl: FlowSpec = {
  title: {
    zh: '研协本机助手：一次电脑控制怎么走',
    en: 'Desktop client: one computer-control request, end to end',
  },
  height: 330,
  narrowHeight: 620,
  nodes: [
    {
      id: 'agent',
      x: 72,
      y: 80,
      w: 120,
      tone: 'agent',
      icon: Bot,
      label: { zh: 'agent', en: 'Agent' },
      sub: { zh: 'computer 工具', en: 'computer tool' },
      narrow: { x: 90, y: 40, w: 150 },
    },
    {
      id: 'server',
      x: 236,
      y: 80,
      w: 130,
      tone: 'service',
      icon: Server,
      label: { zh: '研协主站', en: 'Thinkloft server' },
      sub: { zh: '只发给电脑主人', en: 'Owner only' },
      narrow: { x: 90, y: 190, w: 150 },
    },
    {
      id: 'client',
      x: 414,
      y: 80,
      w: 140,
      tone: 'user',
      icon: Laptop,
      label: { zh: '本机助手', en: 'Desktop client' },
      sub: { zh: '能力开关 · 再核主人', en: 'Switches · owner check' },
      narrow: { x: 90, y: 350, w: 150 },
    },
    {
      id: 'helper',
      x: 574,
      y: 80,
      w: 120,
      tone: 'neutral',
      icon: Cpu,
      label: { zh: '原生辅助进程', en: 'Native helper' },
      sub: { zh: 'UIA · SendInput', en: 'UIA · SendInput' },
      narrow: { x: 90, y: 500, w: 150 },
    },
    {
      id: 'panel',
      x: 236,
      y: 250,
      w: 130,
      tone: 'neutral',
      icon: MonitorSmartphone,
      label: { zh: '网页「我的电脑」', en: 'My computers (web)' },
      sub: { zh: '操作记录 · 收回', en: 'Activity · revoke' },
      narrow: { x: 270, y: 190, w: 150 },
    },
    {
      id: 'approve',
      x: 414,
      y: 250,
      w: 140,
      tone: 'user',
      icon: ShieldCheck,
      label: { zh: '本机确认', en: 'Local approval' },
      sub: { zh: '15 / 60 分钟', en: '15 / 60 min' },
      badge: { text: { zh: '红框', en: 'red frame' }, tone: 'danger' },
      narrow: { x: 270, y: 350, w: 150 },
    },
    {
      id: 'audit',
      x: 574,
      y: 250,
      w: 120,
      tone: 'store',
      icon: FileLock2,
      label: { zh: 'audit.log', en: 'audit.log' },
      sub: { zh: 'sha256 哈希链', en: 'sha256 chain' },
      narrow: { x: 270, y: 500, w: 150 },
    },
  ],
  edges: [
    { id: 'a-s', from: 'agent', to: 'server', label: { zh: 'cu.action', en: 'cu.action' } },
    {
      id: 's-c',
      from: 'server',
      to: 'client',
      label: { zh: '本机外连的 wss', en: 'outbound wss' },
      hideNarrowLabel: true,
    },
    { id: 'c-h', from: 'client', to: 'helper' },
    {
      id: 'c-ap',
      from: 'client',
      to: 'approve',
      label: { zh: '首次', en: 'first time' },
      hideNarrowLabel: true,
    },
    { id: 'c-au', from: 'client', to: 'audit', bend: 18 },
    {
      id: 's-p',
      from: 'server',
      to: 'panel',
      label: { zh: 'desk.audit', en: 'desk.audit' },
      hideNarrowLabel: true,
    },
  ],
  steps: [
    {
      caption: {
        zh: 'agent 调 computer。主站只把 cu.action 发给「发起会话的成员 = 电脑主人」的那台电脑，别人的会话直接拒绝（not-owner）；电脑主动外连主站，本机不开任何对外端口。',
        en: 'The agent calls computer. The server only sends cu.action to a computer whose owner is the member the session works for; anyone else is refused (not-owner). The computer dialed out to the server, so it opens no inbound port.',
      },
      nodes: ['agent', 'server', 'client'],
      edges: ['a-s', 's-c'],
      packets: [
        { edge: 'a-s', label: { zh: 'observe', en: 'observe' } },
        { edge: 's-c', label: { zh: 'cu.action', en: 'cu.action' }, delay: 1100 },
      ],
      ms: 4200,
    },
    {
      caption: {
        zh: '本机再查两遍：「电脑控制」开关只能在本机控制台打开，没开就回 disabled；发起人必须是配对时记下的主人。网页和主站都改不了这两条。',
        en: 'The client checks twice more: the “Computer control” switch can only be turned on in the local console (off → disabled), and the requester must be the owner recorded at pairing. Neither the web page nor the server can change these.',
      },
      nodes: ['client'],
      edges: [],
      ms: 3800,
    },
    {
      caption: {
        zh: '这个会话第一次控制时，电脑上弹窗显示发起人和会话，主人选「允许 15 分钟 / 1 小时」或拒绝；60 秒不答按拒绝。授权期间屏幕四周红框、顶部横幅、托盘变红。',
        en: 'The first time a session asks, a dialog on the computer shows who and which session; the owner allows 15 minutes or 1 hour, or declines. No answer in 60 seconds means no. While granted, a red frame, a top banner and a red tray icon stay on screen.',
      },
      nodes: ['client', 'approve'],
      edges: ['c-ap'],
      packets: [
        { edge: 'c-ap', label: { zh: '允许？', en: 'allow?' } },
        {
          edge: 'c-ap',
          reverse: true,
          tone: 'success',
          label: { zh: '15 分钟', en: '15 min' },
          delay: 1400,
        },
      ],
      ms: 4400,
    },
    {
      caption: {
        zh: '辅助进程用 UI Automation 读前台窗口，把按钮、输入框、文字变成带编号的清单（最多 120 个）经 cu.result 交回；DeepSeek 不用看图，按编号点「[3] Button「保存」」即可。',
        en: 'The helper reads the foreground window with UI Automation and returns buttons, fields and text as a numbered list (up to 120) in cu.result. DeepSeek needs no vision: it clicks “[3] Button Save” by number.',
      },
      nodes: ['client', 'helper', 'server', 'agent'],
      edges: ['c-h', 's-c', 'a-s'],
      packets: [
        { edge: 'c-h', label: { zh: 'uia', en: 'uia' } },
        { edge: 's-c', reverse: true, label: { zh: 'cu.result', en: 'cu.result' }, delay: 1200 },
        { edge: 'a-s', reverse: true, label: { zh: '[1]…[n]', en: '[1]…[n]' }, delay: 2200 },
      ],
      ms: 4600,
    },
    {
      caption: {
        zh: '每个动作都写进本机 audit.log（每行带上一行的 sha256，删改能查出来），同时以 desk.audit 报到网页「我的电脑」。输入的文字只记长度，不记内容。',
        en: 'Every action goes into the local audit.log (each line carries the previous line’s sha256, so edits are detectable) and is mirrored to “My computers” as desk.audit. Typed text is logged by length only.',
      },
      nodes: ['client', 'audit', 'server', 'panel'],
      edges: ['c-au', 's-c', 's-p'],
      packets: [
        { edge: 'c-au', label: { zh: '输入 12 个字符', en: 'typed 12 chars' } },
        { edge: 's-c', reverse: true, label: { zh: 'desk.audit', en: 'desk.audit' }, delay: 900 },
        { edge: 's-p', delay: 1800 },
      ],
      ms: 4200,
    },
    {
      caption: {
        zh: '随时能停：按 Ctrl+Alt+Shift+Q、点横幅上的「停止」或托盘菜单，立即收回全部授权；网页上点「立即收回」会发 cu.revoke。',
        en: 'Stop any time: Ctrl+Alt+Shift+Q, the banner’s Stop button or the tray menu revokes every grant at once; “Revoke now” on the web page sends cu.revoke.',
      },
      nodes: ['panel', 'server', 'client', 'approve'],
      edges: ['s-p', 's-c', 'c-ap'],
      packets: [
        { edge: 's-p', reverse: true, tone: 'danger', label: { zh: '收回', en: 'revoke' } },
        { edge: 's-c', tone: 'danger', label: { zh: 'cu.revoke', en: 'cu.revoke' }, delay: 1000 },
        { edge: 'c-ap', tone: 'danger', delay: 2000 },
      ],
      ms: 4400,
    },
  ],
};
