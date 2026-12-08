---
slug: motion-deck
name: 动效幻灯片总纲
nameEn: Animated slide deck principles
summary: 用一套统一的转场和逐条出现节奏做动效幻灯片，动效服务叙事且导出可靠
summaryEn: Build animated decks with one consistent motion language that paces the story and exports cleanly
description: 当成员要在研协做带转场、逐条出现或平滑过渡的幻灯片，或觉得现有幻灯片太平想做得更有质感时加载：给出动效语言、时长、克制规则、无障碍要求、放映排练和导出 PPTX 检查流程。
category: presenting
group: 学术报告
disciplines: [general]
stages: [present]
version: 2
---

## 什么时候用

- 用研协幻灯片文档（kind `slides`）做汇报，希望有转场、逐条出现、平滑过渡等动效。
- 已有幻灯片内容没问题，但观感平淡，想整体提升质感又不想变花哨。
- 要导出 PPTX 在 PowerPoint 或 WPS 里放映，需要确认动画能保留。

这是动效的总规则，各场景再看：平滑过渡页序 `morph-storytelling`；发布会风格 `keynote-launch-deck`；结果逐步揭示 `data-reveal-deck`；用本课题资料生成汇报 `project-showcase-deck`。版式、字号、配色见 `slide-design`，讲稿与计时见 `talk-script`。动效怎样才算简洁高级（参数、四种风格）见 `premium-motion`。

## 你需要准备

缺哪项就问成员：

1. 场合、时长、放映方式：研协「放映」、导出 PPTX 用 PowerPoint 或 WPS、线上共享屏幕（会掉帧，动效要更少）。
2. 内容提纲或已有幻灯片文档；没有提纲先用对应汇报 skill（如 `group-meeting-report`）产出。
3. 风格偏好：学术稳重，还是深色发布会风格；是否有指定模板或配色（先查项目记忆里的约定）。

## 步骤

1. **先定内容，再加动效**。每页一个观点，标题写成结论句。动效只做两件事：引导视线（让人看该看的那一处）、控制节奏（讲到哪出到哪）。说不出某个动效为了什么，就删掉。
2. **定一套动效语言**，写进 deck 顶部 front-matter：一种主转场、一种 build（正文逐条出现）、一种 enter（标题等其他元素进场时自动出现，间隔 0.12s）。推荐组合：

   | 风格 | theme | transition | build | enter |
   | --- | --- | --- | --- | --- |
   | 学术稳重 | academic / simple | fade 0.7s | fade | fade |
   | 组会快节奏 | simple | fade 0.5s | appear | appear |
   | 深色发布会 | midnight | morph 1s | rise | fade |
   | 渐变展示 | aurora + 渐变 bg | push left 0.8s | rise | fade |

3. **特殊效果只留给 2–3 个关键时刻**：章节页、核心结果页、结尾页。用页内注释覆盖默认值，例如 `<!-- transition: zoom 1s -->`、`<!-- enter: pop -->`；不需要逐条出现的页写 `<!-- build: none -->`。页内指令写在该页标题之后，避免落到上一页。
4. **时长**。转场 0.6–0.8s，morph 0.8–1s；build 单步 0.45–0.7s 为宜，超过 1 秒就显得拖，指令只写效果名即可，个别元素要细调在编辑器「动画」面板里改。前进方向保持一致（如全程 `push left`），返回或插叙才换方向。
5. **克制规则**。
   - 学术内容不用 spin-in，也不加 spin、flash、wobble 强调；强调只用 pulse 或 grow。
   - 一页 build 不超过约 6 步，超过就拆页；同一页不混用多种 build 效果。
   - 每条要点一次点击；需要一起出现的细节写成子条目，跟随父条目出现。
   - 表格、图片整体出现，不拆成碎片飞入。
6. **无障碍**。文字与背景对比度不低于 4.5:1（大字 3:1），渐变背景的两端都要达标；不用快速闪烁；大位移的 fly、zoom、flip 少用，照顾易晕动的观众；动效不承载信息，导出成静态 PDF 或观众开启「减少动态效果」时内容也必须完整可读。
7. **生成文档**。整套用 `create_document`（kind `slides`，`markdown` 为整套内容）；修改用 `edit_document`：整套重写用 `replace_slides` 或 `replace_all`，追加用 `append_slides` 或 `append`。`slides` 数组每项可带 `transition`、`build`、`enter`、`bg`，取值与指令相同，例如 `{"title": "【结论句】", "body": "- 【证据一】\n- 【证据二】", "layout": "content", "build": "rise", "notes": "【讲法】"}`。
8. **排练**。提醒成员点「放映」，用点击或方向键走一遍：每次点击出的内容要对应讲稿里的一句话。把每页点击次数写进备注（如「3 次点击」），逐字讲稿用 `talk-script`。
9. **导出检查**。「导出 → 导出 PPTX」后在 PowerPoint 放映一遍：转场、逐条出现是否保留，morph 是否显示为「平滑」。WPS 可能不播放平滑，会退化为淡入淡出，要确认关键 morph 页退化后仍讲得通；同时确认字体未被替换。
10. **手工细化**。强调（pulse、grow、wobble、spin、flash）和退出动画在编辑器「动画」面板里逐元素添加，告诉成员哪几页值得加、加在哪个元素上。

### 示例：学术稳重风格的四页

```markdown
---
theme: academic
transition: fade 0.7s
build: fade
enter: fade
---

# 【课题名】：【一句话核心结论】
<!-- build: none -->
【汇报人】 · 【日期】

> 开场先说结论，再说为什么值得听。

## 现有方法在【条件】下失效
- 【现象一】
- 【现象二】
- 【现象三】

> 三次点击，每次讲一条。

## 我们的做法
<!-- layout: section -->
<!-- transition: zoom 1s -->
<!-- build: none -->

## 【方法】把【指标】从【基线值】提升到【新值】
| 方法 | 【指标】 |
| --- | --- |
| 【基线】 | 【值】 |
| 【本文】 | 【值】 |

备注：表格一次点击整体出现，讲完数字再翻页。来源：【文档名或研究记录】。
```

## 产出物

- 动效语言说明：主题、主转场、build、enter、特殊效果所在页码；
- 研协幻灯片文档（kind `slides`），含页内指令和讲者备注；
- 每页点击次数与讲稿对应表 | 页码 | 点击次数 | 每次点击讲什么 |；
- 导出 PPTX 检查记录：PowerPoint 与 WPS 的差异页。

## 检查清单

- [ ] 每页一个观点，标题是结论句
- [ ] 全套只有一种主转场、一种 build、一种 enter
- [ ] 特殊效果不超过 3 处，且都在关键时刻
- [ ] 每页 build 不超过约 6 步
- [ ] 学术内容没有 spin、flash、wobble
- [ ] 对比度达标，渐变背景两端都检查过
- [ ] 去掉动画后内容仍完整可读
- [ ] 已在「放映」里排练，点击次数与讲稿一致
- [ ] 导出 PPTX 在 PowerPoint 放映过，WPS 退化效果可接受

## 常见坑

- 每页换一种转场，观众注意力被动效抢走。
- 所有元素都逐个飞入，讲一页要点十几次，节奏拖沓。
- 页内指令写在下一页标题之前，结果作用到了上一页。
- 深色主题配深色图片，投影后看不清。
- 只在研协里试过，导出后在 WPS 放映才发现平滑没了。
- 线上共享屏幕时用大量 morph 和 zoom，远端画面卡顿。

## 使用案例

### 给已有幻灯片统一动效
**你说**：/motion-deck 我的幻灯片文档是【文档名】，用于【场合】的【时长】分钟汇报，想要【学术稳重/深色发布会】风格，最后要导出 PPTX 用【PowerPoint/WPS】放映，请统一加上动效。
**产出**：
- 动效语言：theme【主题】 · transition【主转场】 · build【效果】 · enter【效果】
- 特殊时刻：| 页码 | 效果 | 用意 |
- 点击对应表：| 页码 | 点击次数 | 每次讲什么 |
- 导出提醒：【PowerPoint/WPS 需要确认的页】

### 从提纲直接生成动效幻灯片
**你说**：/motion-deck 提纲在【文档名】，共【N】页，请生成研协幻灯片，核心结果页是第【页码】页，希望那一页最突出。
**产出**：
- 幻灯片文档【标题】（含 front-matter 与页内指令）
- 核心结果页：【放大/平滑/逐条揭示的设计】
- 排练与导出检查步骤
