---
title: Thinkloft vs Codex / Claude Code
description: Coding agents change code repositories; Thinkloft covers the whole research workflow and is shared by a lab. Where they run, how teams use them, MCP and pricing, with OpenAI and Anthropic sources.
group: Coding agents
order: 20
updated: 2026-11-25
---

## The short version

Codex and Claude Code are **coding agents**: they read a repository, edit files and run commands for one developer, in a terminal, an IDE or a cloud sandbox. Thinkloft is **a collaboration platform for research teams**: agents search papers, read them, run Notebooks, and write papers and group meeting reports, while the whole lab follows progress and reviews changes in one project.

They work together: with a Thinkloft API token or MCP you can plug your own Codex or Claude Code into a project.

## Which to start with

:::cols
:::col Start with Codex / Claude Code if
- Your work is mainly code: editing repos, running tests, opening PRs
- You want an agent operating files and the shell in your local terminal or IDE
- One person works against their own codebase
- You need GPUs or arbitrary network access for experiments (Thinkloft's Notebook reaches PyPI only and has no GPU)
:::
:::col Start with Thinkloft if
- The work is more than code: literature search, reading papers, writing papers, group meeting reports
- Several people push one project forward and need division of work, progress and decisions
- Outputs are papers, sheets, LaTeX and slides that people co-edit in real time
- Agent edits need human review one by one: change proposals, version history, rollback
- Your advisor does not write code but wants to see progress any time
:::
:::

## Side by side

| | Codex / Claude Code | Thinkloft |
| --- | --- | --- |
| Works on | A code repository | A project: papers, data, docs, manuscripts, reports |
| Runs where | Local CLI / IDE / desktop, or the vendor's cloud sessions | On the Thinkloft server; close the browser and the agent still finishes |
| Who uses it | One developer per session | The whole lab per project; the Coordinator splits requests into parallel threads |
| How changes land | Local file edits or a PR from the cloud | Doc edits arrive as change proposals people accept one by one; linked GitHub repos get branches and PRs only, never merges |
| Research features | General purpose, bring your own tools | Built-in scholarly search (OpenAlex, Semantic Scholar, Crossref, arXiv), a paper library, 21 research Skills and 12 research Profiles |
| MCP | Can connect to MCP servers | Both directions: external clients operate Thinkloft over MCP, and Thinkloft agents can use external MCP tools |
| Runtime | Your machine or the vendor cloud | A per-project Python kernel (PyPI only, no GPU) |

## Pricing

| | Price | Notes |
| --- | --- | --- |
| Codex | Included in ChatGPT Free, Go, Plus ($20/mo), Pro ($100 / $200 / $500 per month), Business and Enterprise | Free and Go get standard speed in the desktop app only; usage is shared with the plan and weekly limits may apply |
| Claude Code | Included in every paid Claude plan; not in Free | Pro is $20/month in the US; Enterprise is $20 per seat per month plus usage at API rates, billed annually, 20 seats minimum |
| Thinkloft hosted | Credits by usage; 14,000 credits on sign-up (1 credit = $0.001) | Top up $5 / $10 / $30; no subscription |
| Thinkloft self-hosted | Open source, free (Apache-2.0) | Pay your model provider directly |

Claude Max, Team and other plans are priced differently by region (the Japanese page includes consumption tax), so they are not listed here; see the current [claude.com/pricing](https://claude.com/pricing).

## Scope of this comparison

- This compares product shape and use cases, not model quality. Thinkloft can also use Claude and GPT models via OpenRouter.
- Thinkloft is not a code editor: it has no local terminal and does not edit files on your computer.
- Competitor features and prices change fast. Sources below were checked on 2026-11-25; the official pages win.

## Public sources (checked 2026-11-25)

- Codex plans and surfaces: [Codex pricing](https://chatgpt.com/zh-Hans-CN/codex/pricing/), [ChatGPT pricing docs](https://learn.chatgpt.com/docs/pricing.md)
- Codex cloud: [Codex cloud](https://learn.chatgpt.com/docs/cloud.md)
- Codex MCP support: [Codex MCP](https://learn.chatgpt.com/docs/extend/mcp.md)
- Claude Code overview: [Claude Code overview](https://code.claude.com/docs/en/overview)
- Claude Code cloud sessions: [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web)
- Claude pricing: [claude.com/pricing](https://claude.com/pricing), [What is the Pro plan?](https://support.claude.com/en/articles/8325606-what-is-the-pro-plan)
- Thinkloft: [Integrations (API tokens, MCP)](/guide/integrations), [Slash commands, Skills and Profiles](/guide/slash-commands), [Notebooks](/guide/notebooks)
