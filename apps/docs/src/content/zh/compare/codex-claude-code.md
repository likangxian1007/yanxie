---
title: 研协 vs Codex / Claude Code
description: 编程 agent 擅长改代码仓库，研协面向科研全流程且多人共用。对比运行位置、协作方式、MCP 接入和价格，附 OpenAI 与 Anthropic 官方资料来源。
group: 编程 agent
order: 20
updated: 2026-11-25
---

## 快速结论

Codex 和 Claude Code 是 **编程 agent**：读代码仓库、改文件、跑命令，在终端、IDE 或云端沙箱里替一个开发者干活。研协是 **科研团队的协作平台**：agent 查文献、读论文、跑 Notebook、写论文和组会汇报，全组在同一个课题里看进展、审改动。

两者可以一起用：用研协的 API 令牌或 MCP，把你自己的 Codex、Claude Code 接进课题。

## 怎么选

:::cols
:::col 更适合先用 Codex / Claude Code
- 主要工作是写代码、改仓库、跑测试、提 PR
- 要在本地终端或 IDE 里直接操作文件和命令行
- 一个人对着自己的代码库工作
- 需要 GPU 或任意联网环境跑实验（研协的 Notebook 只能连 PyPI、没有 GPU）
:::
:::col 更适合先用研协
- 工作不只是代码：还有检索文献、读论文、写论文、做组会汇报
- 几个人一起推进同一个课题，需要分工、看进度、拍板
- 产物是论文、表格、LaTeX、幻灯片，要多人实时一起改
- agent 改正文前要人逐条审：改动提案、版本历史、回滚
- 导师不写代码，但要随时看到进展
:::
:::

## 逐项对比

| | Codex / Claude Code | 研协 |
| --- | --- | --- |
| 主要对象 | 代码仓库 | 课题：文献、数据、文档、论文、汇报 |
| 在哪运行 | 本地 CLI / IDE / 桌面端，或官方云端会话 | 研协服务器上；关掉浏览器 agent 照样做完 |
| 几个人用 | 一个开发者一个会话 | 一个课题全组共用，协调者把需求拆成多个线程并行 |
| 改动怎么落地 | 改本地文件或在云端开 PR | 文档改动走改动提案，人逐条接受后合入；关联 GitHub 仓库时只开分支和 PR，从不合并 |
| 科研能力 | 通用，需要自己接工具 | 内置学术检索（OpenAlex、Semantic Scholar、Crossref、arXiv）、文献库、21 个科研 Skill、12 个科研 Profile |
| MCP | 支持接入 MCP 服务器 | 两个方向都有：外部客户端通过 MCP 操作研协；研协的 agent 也能接外部 MCP 工具 |
| 运行环境 | 你的机器或官方云端 | 课题专属的 Python 内核（只能连 PyPI，无 GPU） |

## 价格对比

| | 价格 | 说明 |
| --- | --- | --- |
| Codex | 包含在 ChatGPT 免费版、Go、Plus（$20/月）、Pro（$100 / $200 / $500 每月）、Business、Enterprise 中 | 免费版和 Go 只能在桌面端用标准速度；按套餐共享用量，可能有周上限 |
| Claude Code | 包含在 Claude 全部付费套餐中，Free 不含 | Pro 在美国是 $20/月；Enterprise 每席每月 $20 加按 API 费率计的用量，年付，最少 20 席 |
| 研协线上版 | 按用量扣积分，注册送 14,000 积分（1 积分 = $0.001） | 充值 $5 / $10 / $30；没有订阅 |
| 研协自部署 | 开源免费（Apache-2.0） | 模型费用直接付给模型服务商 |

Claude 的 Max、Team 等套餐在不同地区标价不同（日本区含消费税），这里没有列出，以 [claude.com/pricing](https://claude.com/pricing) 当前页面为准。

## 对比边界

- 这里比的是产品形态和适用场景，不比模型能力。研协可选的模型里也有 Claude 和 GPT（经 OpenRouter）。
- 研协不是代码编辑器：没有本地终端，不直接改你电脑上的文件。
- 竞品功能和价格变化很快，以下来源核对于 2026-11-25，以官方页面为准。

## 公开资料来源（核对于 2026-11-25）

- Codex 套餐与运行形态：[Codex 定价（中文）](https://chatgpt.com/zh-Hans-CN/codex/pricing/)、[ChatGPT 价格说明](https://learn.chatgpt.com/docs/pricing.md)
- Codex 云端：[Codex cloud](https://learn.chatgpt.com/docs/cloud.md)
- Codex 的 MCP 支持：[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp.md)
- Claude Code 概览：[Claude Code overview](https://code.claude.com/docs/en/overview)
- Claude Code 云端会话：[Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web)
- Claude 价格：[claude.com/pricing](https://claude.com/pricing)、[What is the Pro plan?](https://support.claude.com/en/articles/8325606-what-is-the-pro-plan)
- 研协：[接入与通知（API 令牌、MCP）](/guide/integrations)、[斜杠指令、Skill 与 Profile](/guide/slash-commands)、[Notebook](/guide/notebooks)
