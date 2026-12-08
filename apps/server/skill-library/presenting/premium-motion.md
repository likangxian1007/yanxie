---
slug: premium-motion
name: 高级动效设计
nameEn: Premium, restrained slide motion
summary: 让幻灯片动效简洁高级而不花哨：少用几种效果、位移短、曲线统一、一步一个焦点
summaryEn: Make slide motion feel premium rather than flashy: few effects, short moves, one easing family, one focus per step
description: 当成员觉得幻灯片动画花哨、廉价或不够高级，或要做发布会、展示类汇报并希望动效有质感时加载：给出克制原则、具体参数、四种动效风格的选法和交付前检查。
category: presenting
group: 学术报告
disciplines: [general]
stages: [present]
version: 1
---

## 什么时候用

- 成员说动画「花里胡哨」「廉价」「不够高级」，或想要 Apple 发布会那种干净利落的感觉。
- 要做展示、答辩、发布会风格的幻灯片，内容已定，需要定动效。
- 和 `motion-deck`（动效总纲）一起用：那份讲流程，这份讲「怎样才算高级」。

## 你需要准备

- 一份研协幻灯片文档（kind `slides`），内容基本定稿。
- 场合：组会、答辩、展示还是发布会，决定选哪种风格。

## 步骤

高级感来自克制，不来自效果多。先按下面十条定原则，再从四种风格里选一种做主线。

1. **只动四样**：透明度、位移、缩放、模糊。不用旋转、弹跳、闪烁当主效果。
2. **位移要短**：元素进入只走 12–24pt（960×540 页面），最多 64pt，不从画面外飞进来。
3. **不从零放大**：缩放从 0.92–0.96 开始，小图标最低 0.9。
4. **一套曲线**：进入先快后稳，退出更快、加速离开，切页两端慢。研协放映已内置这套曲线，不需要也无法单独设置。
5. **一步一个焦点**：每次单击只出现一组内容，其余静止。标题和正文不要同时抢眼。
6. **错峰有节奏**：同一组元素依次出现，间隔 80–100ms，整组不超过 0.4 秒。
7. **时长有层次**：元素进入 0.5–0.7 秒，正文 0.45 秒，退出 0.3–0.4 秒，切页 0.6–0.8 秒，平滑 0.8–1 秒。
8. **模糊要轻**：标题模糊聚焦可以用，正文少用；不要整页反复模糊。
9. **平滑过渡要成对设计**：前后两页保留同一个标题或图形，只改位置和大小，让它「滑」过去，而不是两页内容全换。
10. **减少动态效果的观众**：研协会自动只保留淡入淡出，不需要另做一版。

### 四种动效风格

编辑器「动画」面板的「一键动画」里有这四种，切换和进入方式成套设置；agent 写幻灯片时用对应的 front-matter：

| 风格 | 适合 | 切换 | 进入 | front-matter |
|---|---|---|---|---|
| 发布会 | 产品展示、开场、结尾 | 景深 zoom 0.7s | 标题模糊聚焦，正文单击逐段上浮 | `transition: zoom 0.7s`，`enter: blur`，`build: rise` |
| 学术 | 组会、答辩、文献汇报 | 推入 push left 0.6s | 正文单击逐段淡入 | `transition: push left 0.6s`，`build: fade` |
| 数据揭示 | 结果页、对比、图表 | 软边擦除 wipe right 0.8s | 标题淡入，图表和正文单击揭示 | `transition: wipe right 0.8s`，`enter: fade`，`build: wipe right` |
| 极简 | 文字多、节奏快 | 淡入 fade 0.45s | 全部元素自动依次轻淡入 | `transition: fade 0.45s`，`enter: fade` |

一份汇报只选一种风格做主线；平滑过渡（`<!-- transition: morph 0.9s -->`）留给两三处需要「镜头连续」的地方。

## 产出物

- 一份只用一种主风格的动效幻灯片，平滑过渡两三处。
- 一句话说明选了哪种风格、哪几页用了平滑过渡、为什么。

## 常见坑

- 每页换一种切换效果。
- 用 pop、spin-in、drop 做正文进入；这几种只适合小图标或徽标，且一份汇报最多一两处。
- 强调动画（脉冲、放大）每页都加；只给真正要指的数字或关键词。
- 正文一个字一个字出现；中文按段落或短语出现。
- 切页超过 1 秒、单个元素进入超过 0.8 秒。

## 检查清单

- [ ] 整份汇报只用一种主切换，平滑过渡不超过三处
- [ ] 进入效果不超过两种（一种给标题，一种给正文）
- [ ] 没有每页都在动的强调动画
- [ ] 平滑过渡的前后两页确实有同名或同文字的元素
- [ ] 放映一遍：每次单击都知道观众该看哪里
- [ ] 导出 PPTX 在 PowerPoint 里放一遍（WPS 和 Keynote 不支持的效果会退成淡入）

## 出处

- Material 3 动效令牌（曲线与时长）：https://m3.material.io/styles/motion/easing-and-duration/tokens-specs
- IBM Carbon Motion（productive 与 expressive 两种节奏）：https://carbondesignsystem.com/elements/motion/overview/
- Emil Kowalski，7 Practical Animation Tips：https://emilkowal.ski/ui/7-practical-animation-tips
- Apple Human Interface Guidelines，Motion：https://developer.apple.com/design/human-interface-guidelines/motion
- Keynote 神奇移动：https://support.apple.com/zh-cn/guide/keynote/tanff5ae749e/mac
- PowerPoint 平滑切换技巧：https://support.microsoft.com/en-us/office/morph-transition-tips-and-tricks-bc7f48ff-f152-4ee8-9081-d3121788024f
- Motion 布局动画（FLIP、防拉伸）：https://motion.dev/docs/react-layout-animations

## 使用案例

### 把现有幻灯片的动画改得高级一点
**你说**：/premium-motion 我的幻灯片【文档名】动画太花了，帮我改得简洁高级一些，用于【场合】。
**产出**：
- 选定的风格：【发布会/学术/数据揭示/极简】及理由
- 改动清单：| 页码 | 原来 | 改成 |
- 平滑过渡页：【页码】，前后两页保留的元素

### 新做一份发布会风格的产品介绍
**你说**：/premium-motion 用发布会风格给【项目名】做 6 页介绍幻灯片，开场和结尾要有质感。
**产出**：
- 幻灯片文档【标题】（front-matter：`transition: zoom 0.7s`，`enter: blur`，`build: rise`）
- 开场到第 2 页、倒数第 2 页到结尾用平滑过渡
