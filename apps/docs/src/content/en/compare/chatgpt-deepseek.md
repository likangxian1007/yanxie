---
title: Thinkloft vs ChatGPT / DeepSeek
description: One person chatting with one assistant, or a whole lab sharing one AI workbench. A step-by-step comparison of division of work, context, where results land, review and pricing, with OpenAI and DeepSeek sources.
group: General AI assistants
order: 10
updated: 2026-11-25
---

## The short version

ChatGPT and DeepSeek are **one person talking to one assistant**: great for quick questions, rewriting a paragraph or looking something up. Thinkloft is **an AI workbench shared by a lab**: the Coordinator splits a request into threads, several agents work in parallel, results are written straight into the lab's shared docs, LaTeX and library, and teammates and advisors follow progress, decide and review in one place.

They are not mutually exclusive. Many people keep ChatGPT or DeepSeek for personal quick questions and put work that the whole lab pushes forward, and that needs a trail, into Thinkloft.

## Which to start with

:::cols
:::col Start with ChatGPT / DeepSeek if
- You work alone and a question takes a round or two
- You want voice chat, image generation or a native phone app
- You already use ChatGPT Deep research for one-off reports and do not need to share the process with your lab
- You do not want to create a project and invite people for a one-off question
:::
:::col Start with Thinkloft if
- Several people push one project forward and need to know who is doing what and how far along it is
- Results must land in the lab's paper, sheets and LaTeX, not stay in a chat log
- You want to review agent edits first: accept changes one by one, with versions you can roll back
- Your advisor should see progress any time, decide on decision cards, and get a drafted report before group meetings
- Data should stay off third-party services, on your lab's own server
:::
:::

## Step by step through a research workflow

| Step | ChatGPT / DeepSeek web | Thinkloft |
| --- | --- | --- |
| Asking | One person types into a chat | The whole lab posts in the Hub; the Coordinator acknowledges and opens threads |
| Division of work | One assistant works sequentially | The Coordinator splits work into threads, each with its own agent in parallel; agents claim a doc before editing and conflicts raise a warning |
| Background | Kept per chat or per project | Project memory and standing rules are shared and written into every agent turn |
| Literature | ChatGPT has web search and Deep research; DeepSeek has web search | Searches OpenAlex, Semantic Scholar, Crossref and arXiv; papers in the library answer with page and paragraph citations |
| Data analysis | Done inside one chat, results stay there | A per-project Notebook kernel; everyone sees output live (PyPI only, no GPU) |
| Writing | Results stay in the chat, copy them out | Written into shared docs, sheets, slides and LaTeX; edits to existing docs arrive as change proposals |
| Advisor | Share a chat with them | They follow threads, answer decision cards and clear their Inbox on the phone |
| Group meetings | Compile it yourself | Drafts a report from a date range or picked materials, every item linked to its source |
| Trail | Chat history | Thread run logs, document version history, proposal accept / reject records |

ChatGPT shared projects support several people too: up to 10 collaborators on Plus and 100 on Pro. But the help center states that chats in shared projects "can be branched, not collaborated on synchronously". ChatGPT Business adds shared pages with real-time collaboration.

## Pricing

| | Price | Notes |
| --- | --- | --- |
| ChatGPT Free / Go / Plus | $0 / $8 per month / $20 per month | Plus is monthly only |
| ChatGPT Pro | $100 / $200 / $500 per month | Three tiers |
| ChatGPT Business | Standard seat $20 per user per month annually, $25 monthly | Up to 200 paid seats per subscription |
| ChatGPT Enterprise / Edu | Contact sales | No public price |
| DeepSeek web / app | No subscription price listed | No official statement found on "free" or a team plan |
| DeepSeek API | deepseek-flash input $0.15–0.3, output $0.6–1.2 per million tokens | Half price off-peak |
| Thinkloft hosted | Credits by usage; 14,000 credits on sign-up (1 credit = $0.001) | Top up $5 / $10 / $30; no subscription; team wallet per project with per-member monthly caps |
| Thinkloft self-hosted | Open source, free (Apache-2.0) | Pay your model provider directly |

Thinkloft's default model is DeepSeek, charged as upstream cost times a markup. There is no public price list page; after signing in, "Balance and top-up" shows roughly how many credits each model costs per million tokens ([Credits, top-ups and usage](/guide/billing)). Usage-based and subscription pricing do not compare directly; it depends on how much your lab uses.

## Scope of this comparison

- This compares the **ChatGPT and DeepSeek web / app products**, not their models. Thinkloft itself can use DeepSeek and models on OpenRouter.
- Thinkloft has no voice chat, image generation or native phone app (the phone browser works); agents can only OCR images.
- Competitor features and prices change fast. Sources below were checked on 2026-11-25; the official pages win.

## Public sources (checked 2026-11-25)

- OpenAI pricing: [chatgpt.com/pricing](https://chatgpt.com/pricing/), [ChatGPT pricing docs](https://learn.chatgpt.com/docs/pricing.md)
- ChatGPT Plus: [What is ChatGPT Plus?](https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus)
- ChatGPT Business seats and price: [ChatGPT Business general FAQ](https://help.openai.com/en/articles/8542115-chatgpt-business-general-faq), [chatgpt.com/business](https://chatgpt.com/business/)
- Shared projects and collaborator limits: [Projects in ChatGPT](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)
- Deep research: [Deep research in ChatGPT](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt)
- Enterprise data policy: [Enterprise privacy](https://openai.com/enterprise-privacy/)
- DeepSeek API pricing: [api-docs.deepseek.com pricing](https://api-docs.deepseek.com/quick_start/pricing)
- DeepSeek privacy policy (data collected, processed and stored in the PRC): [DeepSeek Privacy Policy](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html)
- Thinkloft: [Credits, top-ups and usage](/guide/billing), [How the Coordinator works](/guide/coordinator), [Proposals, comments and history](/guide/proposals)
