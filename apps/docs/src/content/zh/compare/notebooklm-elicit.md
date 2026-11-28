---
title: 研协 vs NotebookLM / Elicit
description: 文献工具停在读懂论文，研协把文献库接到实验、写作和组会，并且全组共用。对比来源上限、引用方式、协作和价格，附 Google 与 Elicit 官方资料来源。
group: 文献与研究助手
order: 30
updated: 2026-11-25
---

## 快速结论

NotebookLM（2026 年 7 月起更名为 Gemini Notebook）和 Elicit 是 **文献与资料研究助手**：前者围绕你上传的资料问答、生成学习指南和音频概览，后者擅长在上亿篇论文里检索、抽取数据、做系统综述。研协的文献库同样能导入、阅读、带出处问答，但它的重点是 **把读文献接到后面的实验、写作和组会，并且全组共用一个库**。

## 怎么选

:::cols
:::col 更适合先用 NotebookLM / Elicit
- 要把一堆资料变成音频概览、学习指南、思维导图（NotebookLM）
- 要做大规模系统综述：成千上万篇论文的筛选和数据抽取（Elicit Pro 可筛 5,000 篇）
- 一个人读、一个人整理，不需要后续写作和分工
- 已经在用 Google Workspace，想用学校账号直接开
:::
:::col 更适合先用研协
- 读完论文要接着写：引用直接插进组里的 LaTeX 论文，综述写进协同文档
- 全组共用一个文献库，团队库里的标注和笔记一起维护，个人库想好了再发布
- 需要带页码段落的出处，点一下回到 PDF 原文
- 英文论文要保版式整篇译成中文，公式和图表不变
- 文献调研只是课题的一环，后面还有实验设计、Notebook 分析、组会汇报
:::
:::

## 逐项对比

| | NotebookLM（Gemini Notebook） | Elicit | 研协文献库 |
| --- | --- | --- | --- |
| 资料从哪来 | 上传 PDF、网页、YouTube、音频、Google 文档 | 1.38 亿篇论文库检索，可上传论文、导入 Zotero | arXiv 编号、DOI、PDF 链接或上传 PDF（单个 100 MB）；agent 可检索 OpenAlex、Semantic Scholar、Crossref、arXiv |
| 数量上限 | 每个笔记本 50 个来源（免费）到 300 个（AI Pro） | 按套餐的用量与筛选篇数 | 按服务器存储，不按套餐限制篇数 |
| 引用 | 行内引用到来源 | 报告与表格带来源 | `citekey p.3 ¶2`，点击在 PDF 上定位到段落 |
| 翻译 | — | — | 选区翻译；整篇 PDF 保版式翻译（双语对照或仅译文） |
| 写作衔接 | 生成学习指南、简报 | 生成研究报告 | 插入引用到 LaTeX 的 `.bib`；agent 把综述写进协同文档 |
| 协作 | 分享笔记本，高级共享仅付费用户 | Scale 档起支持实时协作 | 团队文献库全组共享；标注、笔记多人实时维护 |
| 音频概览 / 系统综述筛选 | 有音频概览 | 有系统综述工作流 | 都没有 |

## 价格对比

| | 价格 | 说明 |
| --- | --- | --- |
| NotebookLM（Gemini Notebook） | 免费可用；Google AI Pro $19.99/月 | AI Pro 每个笔记本最多 300 个来源；多数 Workspace 和教育版账号可用 |
| Elicit Basic | 免费 | 研究 agent 和报告有用量限制 |
| Elicit Pro | 年付每人每月 $49，月付 $75 | 系统综述可筛选 5,000 篇 |
| Elicit Scale | 年付每人每月 $229，月付 $375 | 实时协作、管理面板 |
| Elicit Enterprise | 定制 | 可单租户部署 |
| 研协线上版 | 按用量扣积分，注册送 14,000 积分（1 积分 = $0.001） | 导入、阅读、标注不扣积分；问答、选区翻译、整篇翻译调用模型时扣 |
| 研协自部署 | 开源免费（Apache-2.0） | 模型费用直接付给模型服务商 |

## 对比边界

- 研协的论文解析依赖部署方配置的解析服务（GROBID）；服务不可用时论文降级为逐页纯文本，仍可阅读和翻译。整篇 PDF 翻译需要部署方开启翻译服务。
- 研协没有音频概览，也没有面向数千篇论文的系统综述筛选流程。
- 竞品功能和价格变化很快，以下来源核对于 2026-11-25，以官方页面为准。

## 公开资料来源（核对于 2026-11-25）

- NotebookLM 更名为 Gemini Notebook：[Google 官方博客](https://blog.google/innovation-and-ai/products/gemini-notebook/notebooklm-gemini-notebook/)
- 功能概览：[Gemini Notebook 帮助中心](https://support.google.com/gemininotebook/answer/16164461?hl=en)
- 来源上限、隐私与共享：[Gemini Notebook 方案与限制](https://support.google.com/gemininotebook/answer/16213268?hl=en)、[分享笔记本](https://support.google.com/gemininotebook/answer/16322204?hl=en)
- Google AI Pro 价格：[Google AI 订阅](https://gemini.google/al/subscriptions/?hl=en)
- Elicit 功能与价格：[elicit.com/pricing](https://elicit.com/pricing)
- 研协：[文献库](/guide/library)、[论文阅读](/guide/paper-reader)、[PDF 保版式翻译（工程）](/engineering/pdf-translate)
