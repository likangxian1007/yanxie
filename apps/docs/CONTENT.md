# 使用说明站的内容约定（apps/docs）

线上地址：https://co.thinkloft.io/docs/ 。静态站，构建产物放服务器 `/opt/yanxie/docs`，Caddy 按 `/docs/*` 托管。
更新日志不在这里写：页面直接读平台反馈中心发布的更新日志（`GET /app/api/v1/public/changelog`，SSE `…/stream` 实时推送）。

**任何上线改了用户可见行为的 PR，都要同步改这里对应的页面**（找不到对应页就新建一页）。内容以当时的 `main` 为准，写之前读代码确认。

## 目录

```
src/content/
  zh/
    guide/<slug>.md        功能帮助（使用说明）
    engineering/<slug>.md  工程细节
    faq/<slug>.md          常见问题与排障
  en/                      同样的结构和文件名，英文版；缺某一页时英文站退回显示中文版
```

URL 规则：`/docs/<section>/<slug>`（英文加 `?lang=en`，或由页面右上角切换）。

## 每个文件的头部

```md
---
title: 协作台与协调者
description: 一句话说明这一页讲什么（用于搜索结果和页面副标题）
group: 开始使用
order: 20
updated: 2026-11-24
---
```

- `group`：侧栏分组名（同一 section 内相同的 group 归在一起，组的先后按组内最小 order）。英文文件写英文组名。
- `order`：组内和组间排序，用 10、20、30… 留空位。
- `updated`：最后一次按代码核对的日期。

## 正文能用的写法

- 标准 Markdown + GFM 表格、任务列表、代码块（写语言名）。
- 站内链接写成 `/guide/threads`、`/engineering/context#压缩`（不要带 `/docs` 前缀）；到平台写 `https://co.thinkloft.io/app/`。对外链接只用域名，不写服务器 IP。
- 提示框：

  ```md
  :::tip 小技巧
  正文，可以多段、可以有列表。
  :::
  ```

  类型：`tip`、`note`、`warning`、`danger`。标题可省略。

- 步骤（渲染成带序号的竖向步骤条）：

  ```md
  :::steps

  1. **打开协作台**：……
  2. **写清需求**：……
     :::
  ```

- 动画示意图：单独一行 `::diagram[名字]`。可用的名字：

  | 名字                   | 画的是什么                                                                                          |
  | ---------------------- | --------------------------------------------------------------------------------------------------- |
  | `architecture`         | 系统总览：浏览器 ↔ Caddy ↔ Node（REST / ws / collab）↔ Postgres，agent 运行时、模型、外部服务       |
  | `coordinator-dispatch` | 成员提需求 → 协调者分诊 → 开出多个线程并行 → 交付回到原消息下                                       |
  | `wake-routing`         | 一个事件进总线后，路由器决定唤醒协调者 / 线程 agent / 个人 agent                                    |
  | `turn-loop`            | 一轮 turn：取锁 → 读唤醒 → 组装上下文 → 模型 ↔ 工具循环 → 可见收尾 → 释放                           |
  | `context-assembly`     | 一条 prompt 的分层与各层 token 预算（system、记忆、摘要、历史、唤醒、预留输出）                     |
  | `compaction`           | 超预算时较早的 turn 被压成摘要、保留最近的 turn；轮内较早工具输出换成占位                           |
  | `model-routing`        | 三处 provider 合并成目录 → `<provider>/<model>` → 推理强度按格式翻译 → 重试/回退                    |
  | `event-bus`            | 事务里写业务表+事件、项目内连续 seq、断线按 afterSeq 补发                                           |
  | `crdt`                 | 两个人和一个 agent 同时编辑同一段，Yjs 合并、光标可见                                               |
  | `claim-conflict`       | 两个 agent 认领重叠的章节，后到者被拒、双方收到冲突预警                                             |
  | `hybrid-routing`       | 文档 AI 按任务分流到本机或云端，云端前脱敏、失败回退                                                |
  | `proposal-merge`       | agent 的改动提案逐块接受/拒绝，三方合入到当前正文                                                   |
  | `billing-flow`         | 一次模型调用的扣费顺序：团队积分 → 成员上限 → 个人积分                                              |
  | `stack`                | 技术栈逐层点亮：前端、编辑器与协同、共享契约、Node 服务、数据、agent 运行时、隔离容器，各说为什么选 |
  | `coordination`         | 协调者分诊：新请求开线程、跟进转原线程、能答就 post、寒暄只 react，交付与停滞唤醒它收口             |
  | `goal-todos`           | 持续目标 active/paused/blocked、项目待办 open→doing→done/dropped、禁言拦下 message_thread           |
  | `tools`                | 一次工具调用：查本轮工具表 → zod 校验 → 常驻规则与认领 → 执行 → 写 agent_steps → 截 12000 字交回    |
  | `memory`               | 记忆注入：MEMORY.md 占一半预算，其余按类型和更新时间取前 6 个、每个 4KB，写回比版本号               |
  | `permissions`          | 负责人 / 导师 / 成员 / 访客 × view / write / manage / delete 的能力矩阵逐组点亮                     |
  | `security`             | 一个请求依次过的防线：代理、身份、来源、角色、认领与版本、隔离执行、出站守卫                        |
  | `integrations`         | API 令牌与入站 MCP 进来、按令牌主人的角色办事，事件经通知泵推到飞书 / 企业微信 / 钉钉               |
  | `deployment`           | deploy.sh：加锁 → 拉代码 → 备份 → 构建 → 启动迁移 → 健康检查 → 收尾或失败退出                       |
  | `library-pipeline`     | 上传或 DOI 导入 → 解析队列 → GROBID（不通降级纯文本）→ 段落 → BM25 → 带页码出处的问答               |
  | `web-search`           | web_search（SearXNG 回退 DuckDuckGo）、paper_search（四源 RRF）、fetch_url（公网守卫），10 分钟缓存 |
  | `latex-compile`        | 编译 → 内容哈希命中复用 → 排队限流 → Tectonic 90 秒 → PDF 与日志 → 跳到出错行                       |
  | `notebook-kernel`      | 每课题一个内核容器、每本 Notebook 一条串行队列、输出写进 Y.Doc、网络只放行 PyPI                     |
  | `research-run`         | 研究空间一次运行：选步骤 → 冻结 → 调度 → 逐步执行 → 发布产物 → 收尾与过期检查                       |
  | `publishing-pipeline`  | 受理 → 冻结 PDF → 预检 → 初筛 → 三席外审 → 答复修回与复审 → 录用 → 校样 → 发表                      |
  | `interactive-pages`    | agent 发布页面 → 页面与版本表 → 回复卡片 → 聊天旁面板按版本取 HTML → 不同源的沙箱 iframe            |
  | `pdf-translate`        | 翻译 PDF：查缓存 → 分流本地或云端 → 本地失败整篇交云端重做 → 双语对照 PDF                           |
  | `subagent-fanout`      | 主 agent 用 spawn_subagent 派出并行子 agent → 只读工具循环 → 进度推给页面 → 结论随唤醒交回          |
  | `slides-motion`        | 幻灯片动画：页上的切换与动画数据 → 按单击分步 → 放映逐步播放、平滑过渡 → 导出 PPTX 写入动画         |
  | `desktop-control`      | 研协本机助手的电脑控制：只发给电脑主人 → 本机开关与确认 → UIA 编号清单 → 哈希链审计 → 紧急停止      |

  需要新的示意图时在 `src/diagrams/` 加组件并在 `src/diagrams/index.ts` 登记。

- 快捷键用 `<kbd>Ctrl</kbd>`。

- 界面截图：单独一段 `![说明](shots/名字.webp)`，渲染成带说明的图，点击可放大。
  - 文件放在 `public/shots/`，中文界面存 `名字.webp`，英文界面存 `名字.en.webp`。英文页会自动用 `.en` 版，没有时退回中文图。
  - 也可以加暗色版 `名字-dark.webp` / `名字-dark.en.webp`，页面切到暗色时自动换图。
  - 尺寸写在 `src/shots.json`，用来给图片定宽高，避免加载时页面跳动。截图脚本会自动更新这个文件，手动加图时要自己补上。
  - 截图用 `scripts/capture-shots.mjs` 生成，用法写在文件开头。要在服务器上跑，不要在笔记本上跑。图片只用测试课题的真实界面，不要另外造数据；邮箱和令牌由脚本打码。
  - 图放在它所说明的那段话或那一步后面；说明写「这是哪里、能看到什么」，一句话。截图和正文对不上时，以截图为准改正文。

## 写作要求

- 中文为主，句子完整，像对同事说话；先说怎么做，再说为什么。
- 只写当前 `main` 上真实存在的功能。已下线的不写：实验记录、共享云电脑，以及 2026-11-19 精简掉的方案/依据、看板、旧待办、独立审阅页。
- 工程页要写到具体机制和数字（预算比例、上限、超时、重试次数、表名、文件路径），每个数字都要能在代码里找到。
- 用户可能卡住的地方一定写：报错长什么样、为什么、怎么办。
