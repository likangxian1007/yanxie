---
title: 研协 vs ChatGPT / DeepSeek
description: 一个人和一个助手对话，还是一个课题组共用一个 AI 工作台。按科研流程逐项对比分工、上下文、产物落点、审阅和价格，附 OpenAI 与 DeepSeek 官方资料来源。
group: 通用 AI 助手
order: 10
updated: 2026-11-25
---

## 快速结论

ChatGPT 和 DeepSeek 是 **一个人和一个助手对话**，适合随手提问、改一段文字、临时查资料。研协是 **一个课题组共用的 AI 工作台**：协调者把需求拆成线程，多个 agent 并行做，产物直接写进全组共用的文档、LaTeX 和文献库，组员和导师在同一处看进展、拍板、审阅。

两者不互斥。很多人会继续用 ChatGPT 或 DeepSeek 做个人的快速问答，把要全组推进、要留痕的工作放进研协。

## 怎么选

:::cols
:::col 更适合先用 ChatGPT / DeepSeek
- 一个人用，问题一两轮就能答完
- 要语音对话、生图、手机 App 随手用
- 已经在用 ChatGPT 的 Deep research 出单篇调研报告，不需要和组里共享过程
- 不想为一次性的小问题建课题、拉成员
:::
:::col 更适合先用研协
- 一个课题几个人一起推进，需要知道谁在做什么、做到哪
- 产物要落进组里的论文、表格、LaTeX，而不是留在聊天记录里
- agent 改正文前想先审一遍：改动提案逐条接受，有版本可以回滚
- 想让导师随时看到进展、在决策卡上拍板，组会前自动起草汇报
- 数据不想放在第三方，想部署在课题组自己的服务器上
:::
:::

## 按科研流程逐项对比

| 环节 | ChatGPT / DeepSeek 网页版 | 研协 |
| --- | --- | --- |
| 提需求 | 一个人在对话框里说 | 全组在协作台说，协调者回执并开线程 |
| 分工 | 一个助手按顺序做 | 协调者拆成多个线程，各有一个 agent 并行做；改同一份文档前先认领，撞车时发冲突预警 |
| 背景信息 | 每个对话或项目单独维护 | 课题共用项目记忆和常驻规则，每一轮都写进 agent 的系统提示 |
| 查文献 | ChatGPT 有联网搜索和 Deep research；DeepSeek 有联网搜索 | 检索 OpenAlex、Semantic Scholar、Crossref、arXiv；论文进文献库后问答带页码出处 |
| 分析数据 | 在单个对话里完成，结果留在对话中 | 课题专属的 Notebook 内核，多人实时看到输出（只能连 PyPI，无 GPU） |
| 写作 | 结果在对话里，要复制出去 | 直接写进协同文档、表格、幻灯片、LaTeX；agent 改已有文档先交改动提案 |
| 导师参与 | 把对话分享给导师看 | 导师在课题里看线程进度、回答决策卡、在手机上处理「待我处理」 |
| 组会 | 自己整理 | 按时间段或勾选的材料起草组会汇报，每条带链接回到出处 |
| 留痕 | 对话历史 | 线程的执行记录、文档版本历史、提案的接受 / 拒绝记录 |

ChatGPT 的共享项目也支持多人：Plus 最多 10 位协作者、Pro 最多 100 位。但官方帮助中心写明，共享项目里的对话「只能分支，不能多人同时协作」。ChatGPT Business 另有可以实时协作的共享页面。

## 价格对比

| | 价格 | 说明 |
| --- | --- | --- |
| ChatGPT Free / Go / Plus | $0 / $8 每月 / $20 每月 | Plus 只能月付 |
| ChatGPT Pro | $100 / $200 / $500 每月 | 三档 |
| ChatGPT Business | 标准席位年付每人每月 $20，月付 $25 | 每个订阅最多 200 个付费席位 |
| ChatGPT Enterprise / Edu | 联系销售 | 官方未公开价格 |
| DeepSeek 网页版 / App | 官网没有列出订阅价格 | 未查到「免费」或团队版的官方说明 |
| DeepSeek API | deepseek-flash 每百万 token 输入 $0.15–0.3、输出 $0.6–1.2 | 非高峰时段半价 |
| 研协线上版 | 按用量扣积分，注册送 14,000 积分（1 积分 = $0.001） | 充值 $5 / $10 / $30；没有订阅；课题有团队钱包，可给成员设月上限 |
| 研协自部署 | 开源免费（Apache-2.0） | 模型费用直接付给你选的模型服务商 |

研协默认模型就是 DeepSeek，按上游实际成本乘一个倍率换算成积分。研协没有公开的统一单价页，登录后在「余额与充值」能看到各模型每百万 token 大约多少积分（[积分、充值与用量](/guide/billing)）。按用量计费和按月订阅不好直接比高低，取决于你们的用量。

## 对比边界

- 这里比的是 **ChatGPT 和 DeepSeek 的网页版 / App 产品**，不是它们背后的模型。研协本身就可以用 DeepSeek 和 OpenRouter 上的模型。
- 研协没有语音对话、生图和原生手机 App（手机浏览器可用）；agent 看图只能做文字识别。
- 竞品功能和价格变化很快，以下来源核对于 2026-11-25，以官方页面为准。

## 公开资料来源（核对于 2026-11-25）

- OpenAI 定价：[chatgpt.com/pricing](https://chatgpt.com/pricing/)、[ChatGPT 价格说明](https://learn.chatgpt.com/docs/pricing.md)
- ChatGPT Plus：[What is ChatGPT Plus?](https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus)
- ChatGPT Business 席位与价格：[ChatGPT Business general FAQ](https://help.openai.com/en/articles/8542115-chatgpt-business-general-faq)、[chatgpt.com/business](https://chatgpt.com/business/)
- 共享项目与协作上限：[Projects in ChatGPT](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)
- Deep research：[Deep research in ChatGPT](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt)
- 企业数据政策：[Enterprise privacy](https://openai.com/enterprise-privacy/)
- DeepSeek API 价格：[api-docs.deepseek.com 定价](https://api-docs.deepseek.com/quick_start/pricing)
- DeepSeek 隐私政策（数据在中国境内收集、处理和存储）：[DeepSeek Privacy Policy](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html)
- 研协：[积分、充值与用量](/guide/billing)、[协调者怎么工作](/guide/coordinator)、[改动提案、评论与版本历史](/guide/proposals)
