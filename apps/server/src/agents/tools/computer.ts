import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { DesktopActionKind } from '@srh/shared';
import { users } from '../../db/schema';
import { DesktopDenied } from '../../modules/compute/desktop';
import { computeFor, type LiveNode } from '../../modules/compute/service';
import { describeImage } from '../vision';
import { memberOf } from './compute';
import { defineTool, ToolError, WORKER_ROLES, type ToolContext } from './types';

/**
 * computer：通过成员电脑上的「研协本机助手」看屏幕、点、输入（docs/desktop-client.md §3）。
 *
 * - 只能控制发起成员本人的电脑；本机主人要先在本机助手里打开「电脑控制」，
 *   每个会话第一次控制时本机还会弹窗确认（限时授权），主站代替不了这一步。
 * - DeepSeek 看不了图：observe 把前台窗口的界面元素（UI Automation）变成带编号的文字，
 *   click / type 直接按编号点；配置了看图模型时 screenshot 再给一段画面描述。
 * - 元素编号只对最近一次 observe 有效（存在主站内存里，按会话 + 电脑区分）。
 */

const MAX_ELEMENTS = 120;
const AFTER_ACTION_MS = 700;

interface Element {
  type: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  value?: string;
  disabled?: boolean;
}
interface Win {
  hwnd: number;
  title: string;
  process: string;
  rect: number[];
  minimized: boolean;
  foreground: boolean;
}
interface Observation {
  /** macOS 版本机助手会带 platform: 'darwin' */
  screen: { width: number; height: number; left: number; top: number; platform?: string };
  windows: Win[];
  window: string;
  hwnd: number;
  elements: Element[];
  truncated: boolean;
}

/** 会话 + 电脑 → 最近一次 observe 的元素与窗口（编号从 1 开始） */
const lastSeen = new Map<string, { elements: Element[]; windows: Win[]; at: number }>();
const keyOf = (sessionId: string, nodeId: string) => `${sessionId}|${nodeId}`;

/** 测试用 */
export function resetComputerState() {
  lastSeen.clear();
}

function hubOf(tc: ToolContext) {
  const hub = computeFor(tc.ctx.config);
  if (!hub) throw new ToolError('服务器没有开启算力网络（COMPUTE_NODES_ENABLED），用不了电脑控制');
  return hub;
}

/** 选电脑：指定 computer_id，或发起成员唯一一台打开了电脑控制的在线电脑 */
function pickNode(tc: ToolContext, userId: string, id: string | undefined): LiveNode {
  const hub = hubOf(tc);
  const mine = [...hub.live.values()].filter(
    (n) => n.userId === userId && n.tier === 'pc' && n.info?.desktop,
  );
  if (id) {
    const n = mine.find((x) => x.id === id);
    if (!n)
      throw new ToolError('这台电脑不在线，或不是这位成员的（computer_id 用 observe 返回的）');
    return n;
  }
  const usable = mine.filter(
    (n) =>
      (hub.desktop.states.get(n.id)?.capabilities ?? n.info?.desktop?.capabilities)?.computerUse,
  );
  if (usable.length === 1) return usable[0]!;
  if (usable.length > 1)
    throw new ToolError('成员有多台电脑打开了电脑控制，用 computer_id 指定一台', {
      computers: usable.map((n) => ({ computer_id: n.id, name: n.name })),
    });
  if (mine.length)
    throw new ToolError(
      `成员的电脑「${mine[0]!.name}」在线，但没有打开「电脑控制」。请成员在电脑托盘里的研协本机助手 → 本机控制台打开它（只能在电脑上打开）`,
    );
  throw new ToolError(
    '成员没有在线的研协本机助手。请成员在电脑上安装并运行研协本机助手（网页「算力 → 我的电脑」里下载并配对）',
  );
}

function formatObservation(o: Observation) {
  const lines = o.elements.map((e, i) => {
    const bits = [`[${i + 1}]`, e.type, e.name ? `「${e.name}」` : ''];
    if (e.value !== undefined && e.value !== '') bits.push(`值=「${e.value}」`);
    if (e.disabled) bits.push('(不可用)');
    bits.push(`@${e.x},${e.y}`);
    return bits.filter(Boolean).join(' ');
  });
  return {
    screen: `${o.screen.width}×${o.screen.height}`,
    ...(o.screen.platform === 'darwin'
      ? {
          os: 'macOS',
          os_note:
            'Mac 的快捷键用 cmd（cmd+s 保存、cmd+c / cmd+v 复制粘贴、cmd+tab 切换程序、cmd+space 搜索），ctrl 是另一个键；alt 即 option',
        }
      : {}),
    foreground_window: o.window,
    windows: o.windows.slice(0, 20).map((w, i) => ({
      window: i + 1,
      title: w.title,
      app: w.process,
      ...(w.foreground ? { foreground: true } : {}),
      ...(w.minimized ? { minimized: true } : {}),
    })),
    elements:
      lines.join('\n') ||
      '（前台窗口没有读到可操作的界面元素：网页 / 游戏 / 远程桌面等自绘界面常这样，可用 screenshot 看画面，再按坐标点）',
    ...(o.truncated ? { elements_truncated: true } : {}),
  };
}

async function requesterOf(tc: ToolContext, userId: string) {
  const [u] = await tc.ctx.db.db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, userId));
  return { userId, name: u?.name ?? '成员' };
}

export const computerTools = [
  defineTool({
    name: 'computer',
    description:
      '通过发起成员自己电脑上的「研协本机助手」操作这台电脑（computer use）：看屏幕上的窗口和界面元素、点击、输入、按快捷键、滚动、切换窗口、打开程序 / 文件 / 网址。' +
      '用法：先 action=observe，得到前台窗口里带编号的界面元素（[3] Button「保存」@x,y）和窗口列表；再用 click / type 等按 element 编号（或 x,y 坐标）操作；每个动作做完会自动再 observe 一次，返回新的编号。' +
      '编号只对最近一次 observe 有效。自绘界面（网页内容、游戏）读不到元素时用 screenshot 看画面（question 问你关心的东西），再按坐标点（坐标就是屏幕像素）。' +
      '每个会话第一次控制时，成员要在电脑上点「允许」（限时 15 或 60 分钟），没开「电脑控制」或成员拒绝时会返回原因，照实告诉成员，不要反复重试。' +
      '只能操作发起成员本人的电脑。不要替成员输入密码、付款或删除文件；遇到这些停下来问成员。',
    roles: WORKER_ROLES,
    enabled: (ctx) => ctx.config.COMPUTE_NODES_ENABLED,
    schema: z.object({
      action: z
        .enum([
          'observe',
          'screenshot',
          'click',
          'double_click',
          'right_click',
          'type',
          'key',
          'scroll',
          'drag',
          'focus_window',
          'open',
        ])
        .describe('要做的动作'),
      element: z.number().int().min(1).optional().describe('最近一次 observe 里的元素编号'),
      x: z.number().int().optional().describe('屏幕坐标（没有 element 时用）'),
      y: z.number().int().optional(),
      to_x: z.number().int().optional().describe('drag 的终点'),
      to_y: z.number().int().optional(),
      text: z.string().max(4000).optional().describe('type 要输入的文字（给了 element 会先点它）'),
      keys: z
        .string()
        .max(60)
        .optional()
        .describe(
          'key 的按键组合，如 ctrl+s、alt+tab、enter、ctrl+shift+n；Mac（observe 里 os=macOS）用 cmd+s、cmd+tab',
        ),
      direction: z.enum(['up', 'down', 'left', 'right']).optional().describe('scroll 方向'),
      amount: z.number().int().min(1).max(30).default(3).describe('scroll 格数'),
      window: z
        .union([z.number().int().min(1), z.string().min(1).max(200)])
        .optional()
        .describe('focus_window：observe 里的窗口编号，或标题里的一段文字'),
      target: z
        .string()
        .max(1000)
        .optional()
        .describe('open：程序名（如 notepad；Mac 如 Safari）、文件路径或 http(s) 网址'),
      question: z.string().max(500).optional().describe('screenshot：想从画面里看出什么'),
      computer_id: z.string().optional().describe('成员有多台电脑时指定一台'),
    }),
    async run(tc, args) {
      const hub = hubOf(tc);
      const userId = await memberOf(tc);
      const node = pickNode(tc, userId, args.computer_id);
      const requester = await requesterOf(tc, userId);
      const session = {
        id: tc.session.id,
        label: `${tc.project.name} · ${tc.thread?.title ?? '个人助理'}`.slice(0, 200),
      };
      const key = keyOf(session.id, node.id);
      const call = async (action: DesktopActionKind, a: Record<string, unknown> = {}) => {
        try {
          return await hub.desktop.action(node, action, a, requester, session);
        } catch (err) {
          if (err instanceof DesktopDenied) {
            lastSeen.delete(key);
            throw new ToolError(err.message, { denied: err.reason });
          }
          throw new ToolError((err as Error).message);
        }
      };
      const observe = async () => {
        const o = (await call('observe', { maxElements: MAX_ELEMENTS })) as Observation;
        lastSeen.set(key, { elements: o.elements, windows: o.windows, at: Date.now() });
        return { computer_id: node.id, computer: node.name, ...formatObservation(o) };
      };
      const point = (): { x: number; y: number } => {
        if (args.element !== undefined) {
          const seen = lastSeen.get(key);
          const e = seen?.elements[args.element - 1];
          if (!e) throw new ToolError('没有这个元素编号；先 observe 一次拿最新编号');
          return { x: e.x, y: e.y };
        }
        if (args.x !== undefined && args.y !== undefined) return { x: args.x, y: args.y };
        throw new ToolError('要给 element（observe 里的编号）或 x、y 坐标');
      };
      const settle = () => new Promise((r) => setTimeout(r, AFTER_ACTION_MS));

      await tc.setActivity(`在操作「${node.name}」`);
      switch (args.action) {
        case 'observe':
          return observe();
        case 'screenshot': {
          const shot = (await call('screenshot', { maxWidth: 1600 })) as {
            base64: string;
            mime: string;
            width: number;
            height: number;
            scale: number;
          };
          const d = await describeImage(tc.ctx, {
            projectId: tc.project.id,
            bytes: Buffer.from(shot.base64, 'base64'),
            mime: shot.mime,
            label: `computer:${node.id}`,
            payerUserId: userId,
            question:
              (args.question ? `${args.question}\n` : '') +
              `这是一台电脑的屏幕截图（缩放到 ${shot.width}×${shot.height}，原始坐标 = 图上坐标 ÷ ${shot.scale.toFixed(3)}）。描述能看到的窗口、按钮和文字，涉及位置时给出原始屏幕坐标。`,
          });
          return {
            computer: node.name,
            mode: d.mode,
            description: d.text,
            note: d.note,
            scale: shot.scale,
          };
        }
        case 'click':
        case 'double_click':
        case 'right_click': {
          const p = point();
          await call('click', {
            ...p,
            button: args.action === 'right_click' ? 'right' : 'left',
            count: args.action === 'double_click' ? 2 : 1,
          });
          await settle();
          return { done: `${args.action} @${p.x},${p.y}`, ...(await observe()) };
        }
        case 'type': {
          if (!args.text) throw new ToolError('type 要给 text');
          if (args.element !== undefined || (args.x !== undefined && args.y !== undefined)) {
            await call('click', { ...point(), button: 'left', count: 1 });
            await settle();
          }
          await call('type', { text: args.text });
          await settle();
          return { done: `输入了 ${args.text.length} 个字符`, ...(await observe()) };
        }
        case 'key': {
          if (!args.keys) throw new ToolError('key 要给 keys，如 ctrl+s');
          await call('key', { keys: args.keys });
          await settle();
          return { done: `按了 ${args.keys}`, ...(await observe()) };
        }
        case 'scroll': {
          const p =
            args.element !== undefined || args.x !== undefined
              ? point()
              : (() => {
                  const fg = lastSeen.get(key)?.windows.find((w) => w.foreground);
                  if (!fg) throw new ToolError('先 observe，或给出 element / x、y');
                  return {
                    x: fg.rect[0]! + Math.round(fg.rect[2]! / 2),
                    y: fg.rect[1]! + Math.round(fg.rect[3]! / 2),
                  };
                })();
          const dir = args.direction ?? 'down';
          const n = args.amount;
          await call('scroll', {
            ...p,
            dy: dir === 'down' ? n : dir === 'up' ? -n : 0,
            dx: dir === 'right' ? n : dir === 'left' ? -n : 0,
          });
          await settle();
          return {
            done: `向${{ up: '上', down: '下', left: '左', right: '右' }[dir]}滚动 ${n} 格`,
            ...(await observe()),
          };
        }
        case 'drag': {
          const p = point();
          if (args.to_x === undefined || args.to_y === undefined)
            throw new ToolError('drag 要给终点 to_x、to_y');
          await call('drag', { ...p, x2: args.to_x, y2: args.to_y });
          await settle();
          return { done: `从 ${p.x},${p.y} 拖到 ${args.to_x},${args.to_y}`, ...(await observe()) };
        }
        case 'focus_window': {
          if (args.window === undefined) throw new ToolError('focus_window 要给 window');
          let wins = lastSeen.get(key)?.windows;
          if (!wins) {
            await observe();
            wins = lastSeen.get(key)?.windows ?? [];
          }
          const w =
            typeof args.window === 'number'
              ? wins[args.window - 1]
              : wins.find((x) => x.title.toLowerCase().includes(String(args.window).toLowerCase()));
          if (!w) throw new ToolError('没找到这个窗口；先 observe 看窗口列表');
          await call('focus_window', { hwnd: w.hwnd });
          await settle();
          return { done: `切换到「${w.title}」`, ...(await observe()) };
        }
        case 'open': {
          if (!args.target) throw new ToolError('open 要给 target');
          await call('open', { target: args.target });
          await new Promise((r) => setTimeout(r, 1500));
          return { done: `打开了 ${args.target}`, ...(await observe()) };
        }
      }
      throw new ToolError('未知动作');
    },
  }),
];
