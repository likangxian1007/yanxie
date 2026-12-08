import { Bot, Database, FileCode, ListChecks, PenLine, Play } from 'lucide-react';
import type { FlowSpec } from '../types';

/**
 * 幻灯片动画（packages/shared slides-motion.ts：数据模型、buildSteps、matchMorph、Markdown 指令；
 * slides-collab.ts parseSlideDrafts / planSlide；web slides/ui/AnimationPanel.tsx、model/deck.ts setSlideAnims；
 * render/buildPlayer.ts + motionFx.ts 放映；pptxMotion.ts 导出后处理；server documents/slides.ts）
 */
export const slidesMotion: FlowSpec = {
  title: {
    zh: '幻灯片的动画从哪来、到哪去',
    en: 'Where slide animations come from and where they go',
  },
  height: 300,
  nodes: [
    {
      id: 'panel',
      x: 80,
      y: 80,
      w: 130,
      tone: 'user',
      icon: PenLine,
      label: { zh: '动画面板', en: 'Animation panel' },
      sub: { zh: '编辑器', en: 'Editor' },
    },
    {
      id: 'agent',
      x: 80,
      y: 220,
      w: 130,
      tone: 'agent',
      icon: Bot,
      label: { zh: 'agent', en: 'Agent' },
      sub: { zh: 'Markdown 指令', en: 'Markdown directives' },
    },
    {
      id: 'ymap',
      x: 250,
      y: 150,
      w: 130,
      tone: 'store',
      icon: Database,
      label: { zh: '页 Y.Map', en: 'Slide Y.Map' },
      sub: { zh: 'transition · anims', en: 'transition · anims' },
    },
    {
      id: 'steps',
      x: 420,
      y: 150,
      w: 130,
      tone: 'service',
      icon: ListChecks,
      label: { zh: 'buildSteps', en: 'buildSteps' },
      sub: { zh: '放映步骤', en: 'Build steps' },
    },
    {
      id: 'player',
      x: 570,
      y: 80,
      w: 130,
      tone: 'model',
      icon: Play,
      label: { zh: '放映', en: 'Presenter' },
      sub: { zh: 'Web Animations', en: 'Web Animations' },
    },
    {
      id: 'pptx',
      x: 570,
      y: 220,
      w: 130,
      tone: 'neutral',
      icon: FileCode,
      label: { zh: '导出 PPTX', en: 'PPTX export' },
      sub: { zh: 'JSZip 改 XML', en: 'XML via JSZip' },
    },
  ],
  edges: [
    { id: 'p-y', from: 'panel', to: 'ymap' },
    {
      id: 'a-y',
      from: 'agent',
      to: 'ymap',
      label: { zh: '共享解析', en: 'shared parser' },
      hideNarrowLabel: true,
    },
    { id: 'y-s', from: 'ymap', to: 'steps' },
    { id: 's-p', from: 'steps', to: 'player', tone: 'success' },
    { id: 's-x', from: 'steps', to: 'pptx', tone: 'success' },
  ],
  steps: [
    {
      caption: {
        zh: '在动画面板里加、删、排序一条动画，或在页面设置里改切换：整份写回这一页 Y.Map 上的 anims 数组和 transition 对象，一次 Yjs 事务，协作者实时看到。',
        en: 'Adding, removing or reordering an animation in the panel, or changing the transition in slide settings, writes the whole anims array and transition object back onto the slide Y.Map in one Yjs transaction, so collaborators see it live.',
      },
      nodes: ['panel', 'ymap'],
      edges: ['p-y'],
      packets: [{ edge: 'p-y', label: { zh: 'anims', en: 'anims' } }],
      ms: 3800,
    },
    {
      caption: {
        zh: 'agent 写的 Markdown 带 front-matter 和 <!-- transition: morph --> 这类注释。服务端用和前端同一份解析，把 build / enter 规划成具体的动画，写进同一个 Y.Map。',
        en: 'Agent Markdown carries front-matter and comments such as <!-- transition: morph -->. The server uses the same parser as the browser, plans build / enter into concrete animations and writes them to the same Y.Map.',
      },
      nodes: ['agent', 'ymap'],
      edges: ['a-y'],
      packets: [{ edge: 'a-y', label: { zh: '指令', en: 'directives' } }],
      ms: 3800,
    },
    {
      caption: {
        zh: 'buildSteps 把动画排成放映步骤：单击开新一步，「同时」从上一个的开始算，「之后」从上一个的结束算；按段落的动画展开成逐段。',
        en: 'buildSteps turns the list into build steps: a click starts a new step, "with" starts with the previous one, "after" starts when it ends, and by-paragraph animations expand into one target per paragraph.',
      },
      nodes: ['ymap', 'steps'],
      edges: ['y-s'],
      packets: [{ edge: 'y-s' }],
      ms: 3600,
    },
    {
      caption: {
        zh: '放映按步骤用 Web Animations API 播放，只动独立的 translate / scale / rotate，和元素自身的旋转叠加；平滑切换对配对的元素做 FLIP。',
        en: 'The presenter plays each step with the Web Animations API, animating only the individual translate / scale / rotate properties so they compose with the element rotation; morph runs FLIP on matched elements.',
      },
      nodes: ['steps', 'player'],
      edges: ['s-p'],
      packets: [{ edge: 's-p', tone: 'success' }],
      ms: 3800,
    },
    {
      caption: {
        zh: '导出时 pptxgenjs 先生成文件，再用 JSZip 改每页 XML：补上切换、动画时间线和渐变，步骤与放映完全一致。',
        en: 'On export pptxgenjs builds the file first, then JSZip rewrites each slide XML to add the transition, the animation timeline and gradients, using exactly the same steps as the presenter.',
      },
      nodes: ['steps', 'pptx'],
      edges: ['s-x'],
      packets: [{ edge: 's-x', tone: 'success' }],
      ms: 3800,
    },
  ],
};
