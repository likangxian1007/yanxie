import { Cloud, Columns2, Cpu, Database, FileText, Route } from 'lucide-react';
import type { FlowSpec } from '../types';

/**
 * PDF 翻译（modules/pdf-translate/service.ts：startPdfTranslate 缓存键合并、decide() 分流、
 * engineFor 本地 qps 4 / 云端 8、pdfTranslateTiming pollMs 1500 / 3 小时；tools/pdf-translate pdf2zh-next 2.9.0）
 */
export const pdfTranslate: FlowSpec = {
  title: { zh: '翻译一篇 PDF', en: 'Translating a PDF' },
  height: 330,
  narrowHeight: 620,
  nodes: [
    {
      id: 'paper',
      x: 74,
      y: 165,
      w: 116,
      tone: 'user',
      icon: FileText,
      label: { zh: '翻译 PDF', en: 'Translate PDF' },
      sub: { zh: '论文阅读页', en: 'Paper reader' },
      narrow: { x: 92, y: 38, w: 150 },
    },
    {
      id: 'cache',
      x: 222,
      y: 165,
      w: 120,
      tone: 'store',
      icon: Database,
      label: { zh: '查缓存', en: 'Cache' },
      sub: { zh: '同键任务合并', en: 'Same key, same job' },
      narrow: { x: 268, y: 38, w: 150 },
    },
    {
      id: 'decide',
      x: 366,
      y: 165,
      w: 112,
      tone: 'neutral',
      icon: Route,
      label: { zh: '分流', en: 'Route' },
      sub: { zh: 'decide()', en: 'decide()' },
      narrow: { x: 180, y: 140, w: 150 },
    },
    {
      id: 'local',
      x: 520,
      y: 72,
      w: 150,
      tone: 'service',
      icon: Cpu,
      label: { zh: '本地模型', en: 'Local model' },
      sub: { zh: 'pdf2zh-next · qps 4', en: 'pdf2zh-next · qps 4' },
      narrow: { x: 92, y: 260, w: 150 },
    },
    {
      id: 'cloud',
      x: 520,
      y: 258,
      w: 150,
      tone: 'model',
      icon: Cloud,
      label: { zh: '云端模型', en: 'Cloud model' },
      sub: { zh: 'pdf2zh-next · qps 8', en: 'pdf2zh-next · qps 8' },
      narrow: { x: 268, y: 260, w: 150 },
    },
    {
      id: 'out',
      x: 366,
      y: 300,
      w: 136,
      tone: 'agent',
      icon: Columns2,
      label: { zh: '双语对照 PDF', en: 'Bilingual PDF' },
      sub: { zh: '另有仅译文版', en: 'Plus translation-only' },
      narrow: { x: 180, y: 420, w: 190 },
    },
  ],
  edges: [
    { id: 'p-c', from: 'paper', to: 'cache' },
    { id: 'c-d', from: 'cache', to: 'decide' },
    {
      id: 'd-l',
      from: 'decide',
      to: 'local',
      label: { zh: '在线', en: 'online' },
      hideNarrowLabel: true,
    },
    {
      id: 'd-c',
      from: 'decide',
      to: 'cloud',
      dashed: true,
      label: { zh: '没配或不通', en: 'absent / down' },
      hideNarrowLabel: true,
    },
    {
      id: 'l-c',
      from: 'local',
      to: 'cloud',
      tone: 'warning',
      dashed: true,
      label: { zh: '引擎失败 · 整篇重做', en: 'engine failed · redo all' },
      hideNarrowLabel: true,
    },
    { id: 'l-o', from: 'local', to: 'out', bend: 40, narrowBend: 30 },
    { id: 'c-o', from: 'cloud', to: 'out' },
  ],
  steps: [
    {
      caption: {
        zh: '在论文阅读页点「翻译 PDF」，把整篇译成中文并保留排版、公式和图表。真正处理版式的是开源的 pdf2zh-next，作为独立服务运行，研协只上传整份 PDF、再取回生成的 PDF。',
        en: 'Translate PDF in the reader turns a whole paper into Chinese while keeping layout, formulas and figures. The open-source pdf2zh-next does the layout work as a separate service; Thinkloft only uploads the PDF and fetches the results.',
      },
      nodes: ['paper'],
      edges: [],
      ms: 3600,
    },
    {
      caption: {
        zh: '先算缓存键：同一份 PDF、同样参数已经翻完或正在翻，直接返回那个任务，不重复翻译。',
        en: 'A cache key comes first: if the same PDF with the same options is done or in progress, that job is returned instead of translating again.',
      },
      nodes: ['paper', 'cache'],
      edges: ['p-c'],
      packets: [{ edge: 'p-c' }],
    },
    {
      caption: {
        zh: '复用混合 AI 的 decide() 分流：本地模型配了且在线就走本地，原文不出服务器。勾了「仅本地」而本地不可用时直接失败，不会悄悄发往云端。',
        en: 'Routing reuses the hybrid AI decide(): if a local model is configured and online, it is used and the text never leaves the server. With “local only” set and the local model down, the job fails rather than quietly going to the cloud.',
      },
      nodes: ['cache', 'decide', 'local'],
      edges: ['c-d', 'd-l'],
      packets: [{ edge: 'c-d' }, { edge: 'd-l', delay: 1100 }],
      ms: 3600,
    },
    {
      caption: {
        zh: '本地翻到一半模型失败（任务失败、超时、没生成 PDF），且没勾「仅本地」、云端已配置：标记本地不可用，进度清零，整篇交给云端重做。翻译服务本身连不上则不换，直接报错。',
        en: 'If the local model fails mid-way (job failed, timed out, no PDF), “local only” is off and a cloud model is configured: local is marked down, progress resets and the cloud redoes the whole paper. If the translation service itself is unreachable, it fails without switching.',
      },
      nodes: ['local', 'cloud'],
      edges: ['l-c'],
      packets: [{ edge: 'l-c', tone: 'warning' }],
      ms: 4000,
    },
    {
      caption: {
        zh: '本地没配或探活不通时，一开始就走云端。服务端每 1.5 秒查一次进度同步到界面，整体最长 3 小时。',
        en: 'Without a local model, or when its health probe fails, the cloud is used from the start. The server polls progress every 1.5 s for the UI, with a 3-hour overall limit.',
      },
      nodes: ['decide', 'cloud'],
      edges: ['d-c'],
      packets: [{ edge: 'd-c' }],
    },
    {
      caption: {
        zh: '完成后取回双语对照和仅译文两份 PDF，存进磁盘缓存。对话框里直接预览，提供「下载双语对照」和「下载译文」。',
        en: 'When done, both the bilingual and the translation-only PDFs are fetched and cached on disk. The dialog previews them and offers both downloads.',
      },
      nodes: ['local', 'cloud', 'out'],
      edges: ['l-o', 'c-o'],
      packets: [
        { edge: 'l-o', tone: 'success' },
        { edge: 'c-o', tone: 'success', delay: 300 },
      ],
      ms: 3200,
    },
  ],
};
