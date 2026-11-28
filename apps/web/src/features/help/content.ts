import { tr } from '@/lib/i18n';

export interface HelpGuide {
  id: string;
  title: string;
  path: string;
  instructions: string;
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    id: 'coordinator',
    title: tr('协作台'),
    path: '',
    instructions: tr('发送问题或材料给协调者。从回复下方打开线程，查看进度和产出。'),
  },
  {
    id: 'publishing',
    title: tr('期刊与会议'),
    path: 'press',
    instructions: tr(
      '从「期刊与会议」进入目标刊会，上传原稿或填写会议提案。未交完的材料可从该刊会继续。核准送审副本并正式提交后，凭回执在「我的稿件」查看来信、修回和校样。',
    ),
  },
  {
    id: 'workspace',
    title: tr('我的工作区'),
    path: 'workspace',
    instructions: tr('新建个人会话。需要团队接手时选择「分享到协作台」，检查原文与附件后发送。'),
  },
  {
    id: 'threads',
    title: tr('线程'),
    path: 'threads',
    instructions: tr('按状态查找线程。打开讨论继续提问，在产出中查看文档和改动。'),
  },
  {
    id: 'docs',
    title: tr('文档'),
    path: 'docs',
    instructions: tr(
      '新建文档、表格、幻灯片或 LaTeX 论文。在富文本中选中文字添加评论；在版本历史中比较改动或回滚。',
    ),
  },
  {
    id: 'proposals',
    title: tr('确认修改提案'),
    path: 'docs',
    instructions: tr(
      '打开有改动提案的文档或 Notebook，点「查看改动」。逐条接受或拒绝，再合入已接受的改动。',
    ),
  },
  {
    id: 'library',
    title: tr('文献库'),
    path: 'library',
    instructions: tr(
      '导入论文后，在阅读页标注原文、提问或写笔记。从个人库发布到项目时，可选择公开哪些阅读记录。',
    ),
  },
  {
    id: 'research',
    title: tr('研究空间'),
    path: 'research',
    instructions: tr('新建研究，添加材料、笔记或数据表。给处理步骤选定输入，再运行并查看产物。'),
  },
  {
    id: 'reports',
    title: tr('组会汇报'),
    path: 'reports',
    instructions: tr(
      '在材料菜单选「用于组会草稿」，或按时间段生成汇报。在协同文档里记录结论、行动项和负责人。',
    ),
  },
  {
    id: 'inbox',
    title: tr('待我处理'),
    path: 'inbox',
    instructions: tr('打开决策、提及或冲突提醒，跳到对应讨论。处理后点对勾标为完成。'),
  },
  {
    id: 'settings',
    title: tr('设置'),
    path: 'settings',
    instructions: tr('在个人设置里调整外观和通知。课题负责人可管理成员、邀请和智能体工具。'),
  },
];

export interface ShortcutRow {
  /** 每个元素是一个按键；mod 会按平台显示 ⌘ 或 Ctrl */
  keys: string[][];
  label: string;
}

export interface ShortcutGroup {
  title: string;
  rows: ShortcutRow[];
}

/** 只列代码里真实存在的快捷键（lib/shortcuts.ts、Composer、各编辑器）。`mod` = ⌘ / Ctrl，`alt` = ⌥ / Alt */
export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: tr('全局'),
    rows: [
      { keys: [['mod', 'K']], label: tr('打开命令面板：搜索、跳转、常用操作') },
      { keys: [['G'], ['T']], label: tr('回协作台') },
      { keys: [['G'], ['I']], label: tr('打开待我处理') },
      { keys: [['G'], ['W']], label: tr('打开我的工作区') },
      { keys: [['?']], label: tr('打开帮助中心') },
      { keys: [['Esc']], label: tr('关闭浮层、对话框和引导') },
    ],
  },
  {
    title: tr('聊天输入框'),
    rows: [
      { keys: [['Enter']], label: tr('发送') },
      { keys: [['Shift', 'Enter']], label: tr('换行') },
      { keys: [['/']], label: tr('在开头输入，打开斜杠指令菜单（↑ ↓ 选择，Enter 或 Tab 确认）') },
    ],
  },
  {
    title: tr('待我处理'),
    rows: [
      { keys: [['↑ / ↓']], label: tr('在列表里上下移动') },
      { keys: [['E']], label: tr('标为完成') },
    ],
  },
  {
    title: tr('富文本文档'),
    rows: [
      { keys: [['mod', 'B']], label: tr('粗体') },
      { keys: [['mod', 'I']], label: tr('斜体') },
      { keys: [['mod', 'U']], label: tr('下划线') },
      { keys: [['mod', 'Shift', 'S']], label: tr('删除线') },
      { keys: [['mod', 'Shift', 'H']], label: tr('高亮') },
      { keys: [['mod', 'E']], label: tr('行内代码') },
      { keys: [['mod', 'alt', '1']], label: tr('一级标题（2、3 同理，0 为正文）') },
      { keys: [['mod', 'Shift', '8']], label: tr('无序列表') },
      { keys: [['mod', 'Shift', '7']], label: tr('有序列表') },
      { keys: [['mod', 'Shift', '9']], label: tr('待办列表') },
      { keys: [['mod', 'Shift', 'B']], label: tr('引用') },
      { keys: [['mod', 'alt', 'C']], label: tr('代码块') },
      { keys: [['mod', 'alt', 'M']], label: tr('对选中的文字发评论') },
      { keys: [['mod', 'J']], label: tr('打开写作工具') },
      { keys: [['mod', 'Z']], label: tr('撤销') },
      { keys: [['mod', 'Shift', 'Z']], label: tr('重做') },
    ],
  },
  {
    title: tr('表格'),
    rows: [
      { keys: [['F2']], label: tr('编辑当前单元格') },
      { keys: [['Enter']], label: tr('确认并下移') },
      { keys: [['Tab']], label: tr('确认并右移') },
      { keys: [['Esc']], label: tr('取消编辑') },
      { keys: [['Delete']], label: tr('清空选中的单元格') },
      { keys: [['mod', tr('方向键')]], label: tr('跳到这一行 / 列的尽头') },
    ],
  },
  {
    title: tr('LaTeX 与幻灯片'),
    rows: [
      { keys: [['mod', 'B']], label: tr('LaTeX：\\textbf{} 加粗') },
      { keys: [['mod', 'I']], label: tr('LaTeX：\\textit{} 斜体') },
      { keys: [['mod', 'S']], label: tr('LaTeX：立即编译') },
      { keys: [['F5']], label: tr('幻灯片：开始放映（也可以 Alt + Enter）') },
    ],
  },
];

/** 空格分开的每个词都要命中（不区分大小写） */
export function matchesQuery(text: string, query: string): boolean {
  const parts = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return true;
  const hay = text.toLowerCase();
  return parts.every((p) => hay.includes(p));
}
