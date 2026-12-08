import { tr } from './i18n';

/**
 * 幻灯片主题（配色 + 字体）。前端编辑器（apps/web …/slides/model/themes.ts 的 THEMES）与服务端
 * （Markdown front-matter 的 `theme: midnight` → slidesMeta.theme）共用这一份。
 * 这些颜色是幻灯片内容数据（会写进 PPTX），不是界面样式。
 */

export interface SlideThemeSpec {
  id: string;
  name: string;
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  /** 6 个强调色（表格表头、形状默认填充、图表） */
  colors: string[];
  titleFont: string;
  bodyFont: string;
}

export const SLIDE_THEMES: readonly SlideThemeSpec[] = [
  {
    id: 'simple',
    name: tr('简约'),
    bg: '#FFFFFF',
    fg: '#1F2328',
    muted: '#5C6370',
    accent: '#4F46E5',
    colors: ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'],
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei',
  },
  {
    id: 'academic',
    name: tr('学术蓝'),
    bg: '#FFFFFF',
    fg: '#1E293B',
    muted: '#475569',
    accent: '#1D4ED8',
    colors: ['#1D4ED8', '#0F766E', '#B45309', '#7C3AED', '#BE123C', '#475569'],
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei',
  },
  {
    id: 'dark',
    name: tr('深色'),
    bg: '#111827',
    fg: '#F3F4F6',
    muted: '#9CA3AF',
    accent: '#818CF8',
    colors: ['#818CF8', '#38BDF8', '#34D399', '#FBBF24', '#F87171', '#C084FC'],
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei',
  },
  {
    id: 'warm',
    name: tr('暖色'),
    bg: '#FFFBF5',
    fg: '#3B2F2F',
    muted: '#7C6A5E',
    accent: '#C2410C',
    colors: ['#C2410C', '#B45309', '#15803D', '#0369A1', '#9D174D', '#57534E'],
    titleFont: 'SimSun',
    bodyFont: 'Microsoft YaHei',
  },
  {
    id: 'green',
    name: tr('清新'),
    bg: '#F7FBF8',
    fg: '#16302B',
    muted: '#4B635C',
    accent: '#059669',
    colors: ['#059669', '#0891B2', '#65A30D', '#D97706', '#DC2626', '#7C3AED'],
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei',
  },
  {
    // 发布会风格：近黑底、大字、单一冷色强调（配合 transition: morph / build: rise）
    id: 'midnight',
    name: tr('午夜'),
    bg: '#0A0B10',
    fg: '#F5F5F7',
    muted: '#8E8E99',
    accent: '#7C9CFF',
    colors: ['#7C9CFF', '#5EEAD4', '#F472B6', '#FBBF24', '#A78BFA', '#94A3B8'],
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei',
  },
  {
    // 极光：深靛底 + 青紫强调，适合渐变背景（bg: linear-gradient(...)）
    id: 'aurora',
    name: tr('极光'),
    bg: '#0B1024',
    fg: '#EEF2FF',
    muted: '#A5B4FC',
    accent: '#22D3EE',
    colors: ['#22D3EE', '#A78BFA', '#34D399', '#F472B6', '#FBBF24', '#60A5FA'],
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei',
  },
];

/** 常见别名（Marp / Slidev 的主题名、口头叫法）→ 主题 id */
const THEME_ALIASES: Record<string, string> = {
  default: 'simple',
  minimal: 'simple',
  简约: 'simple',
  academic: 'academic',
  学术: 'academic',
  学术蓝: 'academic',
  dark: 'dark',
  深色: 'dark',
  warm: 'warm',
  暖色: 'warm',
  green: 'green',
  fresh: 'green',
  清新: 'green',
  keynote: 'midnight',
  launch: 'midnight',
  apple: 'midnight',
  发布会: 'midnight',
  午夜: 'midnight',
  gradient: 'aurora',
  极光: 'aurora',
};

/** `theme:` 的值（id 或别名，不区分大小写）→ 主题；不认识返回 null */
export function slideThemeById(v: string | null | undefined): SlideThemeSpec | null {
  const s = (v ?? '')
    .trim()
    .replace(/^["']|["']$/gu, '')
    .toLowerCase();
  if (!s) return null;
  const id = SLIDE_THEMES.some((t) => t.id === s) ? s : THEME_ALIASES[s];
  const t = id ? SLIDE_THEMES.find((x) => x.id === id) : undefined;
  return t ? { ...t, colors: [...t.colors] } : null;
}
