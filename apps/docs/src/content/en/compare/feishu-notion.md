---
title: Thinkloft vs Lark (Feishu) / Notion AI
description: AI inside a general team suite versus a multiplayer AI workbench built for research. The role of AI, research editors, review, deployment and pricing, with Feishu and Notion sources.
group: Team suites
order: 40
updated: 2026-11-25
---

## The short version

Feishu (Lark) and Notion are **general team docs and collaboration suites**; their AI adds writing, summaries and Q&A on top of the editor and knowledge base. Thinkloft is **a collaboration platform built for research teams**, where AI agents work as members: they search papers, read full texts, run Notebooks, edit LaTeX and draft group meeting reports, and their edits to docs arrive as proposals that people decide on.

If your lab already runs day-to-day work in Feishu or Notion, keep it: Thinkloft can push project activity to Feishu, WeCom and DingTalk groups.

## Which to start with

:::cols
:::col Start with Feishu / Notion AI if
- You mainly need chat, meetings, calendars, approvals and a knowledge base
- Your university or department has standardized on Feishu or Notion
- AI is only for meeting summaries, polishing paragraphs and knowledge-base Q&A
- You build project tracking on Bitable / databases
:::
:::col Start with Thinkloft if
- You want AI to actually move the project: search literature, read papers, analyze data, draft the paper
- You write LaTeX: multi-file projects, server-side compilation, one-click AI fixes for build errors
- You need a shared library with page-level citations and whole-PDF translation with the layout kept
- Agent edits need review first: accept changes one by one, compare and roll back versions
- Before group meetings you want a draft where every item links back to its source
:::
:::

## Side by side

| | Feishu / Notion AI | Thinkloft |
| --- | --- | --- |
| Role of AI | An assistant in the editor: generate, summarize, answer | A Coordinator plus thread agents that split and push work like teammates |
| Doc types | Docs, Bitable / databases, wiki | Rich text, sheets, slides and LaTeX papers, all co-edited in real time |
| Literature | Stored as ordinary files or pages | A library that parses structure, formulas and figures, answers with page-and-paragraph citations, exports BibTeX and inserts citations |
| Data analysis | Sheet formulas and AI fields | A per-project Python Notebook kernel |
| How AI edits land | Written directly into the editor | Edits to existing docs arrive as change proposals accepted one by one; version history with rollback |
| Research workflows | Build your own templates | 21 built-in research Skills (literature search protocol, related-work matrix, ablation planning, stats checks, rebuttal letters and more) plus group meeting reports |
| Deployment | SaaS; Feishu offers a data-residency option (data stored in an environment the company chooses) | Hosted service, or Docker Compose on your own server (open source, Apache-2.0) |

## Pricing

| | Price | Notes |
| --- | --- | --- |
| Feishu suite | Free; Business Standard ¥50, Pro ¥80, Ultimate ¥120 per user per month | All plans billed annually |
| Feishu AI | Bought separately as AI quota: AI Basic ¥9,900/year (180,000 points per year); Doubao enterprise usage packs from ¥99,000/year | Knowledge Q&A uses 20 points per answer, Minutes 0.5 points per minute |
| Notion Plus | $10 per seat per month annually, $12 monthly | Notion AI trial only |
| Notion Business | $20 per seat per month annually, $24 monthly | Notion Agent, AI Meeting Notes, Enterprise Search and per-seat AI credits |
| Notion Enterprise | Custom | Zero data retention with LLM providers |
| Thinkloft hosted | Credits by usage; 14,000 credits on sign-up (1 credit = $0.001) | No per-seat fee; team wallet per project with per-member monthly caps |
| Thinkloft self-hosted | Open source, free (Apache-2.0) | Pay your model provider directly |

## Scope of this comparison

- Thinkloft has no instant messaging, video meetings, calendar or approvals, and it is not a wiki or project-management tool. Projects have a Team discussion channel, but it does not replace Feishu or WeChat groups.
- We found no clear official statement on whether Feishu Docs AI is co-edited in real time or whether AI is included in suite plans; the table follows Feishu's billing pages ("buy quota separately").
- Competitor features and prices change fast. Sources below were checked on 2026-11-25; the official pages win.

## Public sources (checked 2026-11-25)

- Feishu suite pricing: [feishu.cn/service](https://www.feishu.cn/service)
- Feishu AI quota and plans: [AI quota](https://www.feishu.cn/hc/zh-CN/articles/146539130003), [AI pricing](https://aily.feishu.cn/hc/1u7kleqg_y9mflno8), [Quota consumption](https://www.feishu.cn/hc/zh-CN/articles/629644238181)
- Feishu data residency: [Feishu data privatization](https://www.feishu.cn/aws-activity)
- Notion pricing and AI: [notion.com/pricing](https://www.notion.com/pricing)
- Thinkloft: [Integrations (group notifications)](/guide/integrations), [LaTeX](/guide/latex), [Proposals, comments and history](/guide/proposals), [Deployment](/engineering/deployment)
