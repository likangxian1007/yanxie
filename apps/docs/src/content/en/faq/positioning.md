---
title: What Thinkloft is and how it differs from other AI tools
description: How Thinkloft differs from ChatGPT / DeepSeek, Codex / Claude Code, NotebookLM / Elicit and Lark / Notion AI, which fields it suits, where data lives and whether you can self-host, and how pricing works.
group: Positioning
order: 5
updated: 2026-11-25
---

This page answers the seven questions people ask first. Each answer starts with the short version, then the details and links. For item-by-item comparisons and prices, see [Compare](/compare).

## What is Thinkloft?

Thinkloft is **an AI research workbench shared by a whole lab**. Everyone works inside the same project: you post requests and materials and follow progress there, AI agents split the work and run it in parallel, and the results land in the lab's shared docs, sheets, slides, LaTeX and paper library.

The biggest difference from most AI tools is that it is **multiplayer**:

| Capability | What it looks like in Thinkloft | Details |
| --- | --- | --- |
| Coordinator + parallel threads | One Coordinator per project splits a request into several threads, each run by its own agent, and posts results back under the original message | [How the Coordinator works](/guide/coordinator) |
| Real-time co-editing | Docs, sheets, slides and LaTeX; teammates and agents edit the same file with live cursors | [Docs and co-editing](/guide/docs) |
| Paper library | Import from arXiv / DOI / PDF, answers cite page and paragraph, whole PDFs can be translated with the layout preserved | [Library](/guide/library), [Paper reader](/guide/paper-reader) |
| Change proposals and rollback | When an agent edits an existing doc it files a proposal; people accept or reject each change before it merges. Every change is versioned and can be compared or rolled back | [Proposals, comments and history](/guide/proposals) |
| Personal and team spaces | Docs, papers and chats are either "only me" or "whole project"; share when you are ready | [My workspace](/guide/workspace) |
| Group meeting reports | Drafts a report from a date range or hand-picked materials, every item linked back to its source | [Group meeting reports](/guide/reports) |
| Notebook | An isolated Python kernel per project; everyone sees the output live | [Notebooks](/guide/notebooks) |
| External agents | Plug your own Claude Code, Cursor and the like into a project via API tokens or MCP; permissions follow your role | [Integrations](/guide/integrations) |
| Thinkloft Desktop Assistant | Runs on your own computer and lends its local models and Python to Thinkloft; after you approve on the computer, an agent can operate it. Switches can only be changed on the computer | [Thinkloft Desktop Assistant](/guide/desktop-client) |

## How is it different from ChatGPT or the DeepSeek web app?

**Those are one person talking to one assistant. Thinkloft is a workbench shared by a lab.**

- **Division of work**: post one request and the Coordinator splits it into threads handled by different agents in parallel. Teammates and your advisor follow progress in one place and decide on decision cards.
- **Where results go**: in ChatGPT the result stays in the chat and you copy it out. In Thinkloft it is written into shared docs, sheets, LaTeX and the library, with version history and rollback.
- **Who approves changes**: when an agent edits an existing doc it files a change proposal; teammates accept or reject each change before it merges.
- **Where tasks run**: agents run on the server. Close the browser and the work still finishes, then shows up in your Inbox.
- **Context**: the Coordinator and threads share project memory and standing rules, so whoever posts the next request does not have to re-explain the background ([Instructions and memory](/guide/memory)).

ChatGPT shared projects can be viewed by several people, but OpenAI's help center says chats in shared projects "can be branched, not collaborated on synchronously". For a quick solo question or a paragraph of writing, ChatGPT or DeepSeek is the more direct choice. See [Thinkloft vs ChatGPT / DeepSeek](/compare/chatgpt-deepseek).

## How is it different from Codex or Claude Code?

**Coding agents are great at changing a code repository. Thinkloft covers the whole research workflow, and it is multiplayer.**

- Thinkloft agents search papers (OpenAlex, Semantic Scholar, Crossref, arXiv), read full texts and answer with page citations, run analyses in an isolated Notebook, and write conclusions into papers and group meeting reports.
- Code-heavy projects can link a GitHub repository: agents only create branches and open PRs, never merge; people review and merge on GitHub ([Letting agents write directly](/guide/proposals#letting-agents-write-directly)).
- They work together: with an API token or MCP you can plug your own Claude Code or Codex into a Thinkloft project to read threads and docs and post messages next to the lab's agents.

See [Thinkloft vs Codex / Claude Code](/compare/codex-claude-code).

## How is it different from NotebookLM or Elicit?

**Literature tools stop at understanding papers. Thinkloft connects reading to the experiments, writing and reports that follow, and the library is shared by the whole lab.**

- The library has a personal shelf and a team shelf: read on your own first, publish to the lab when ready. Highlights and notes in the team library are maintained together.
- Citations in answers look like `citekey p.3 ¶2`; click one to jump to that paragraph in the PDF.
- Select papers and click "Insert citation": their BibTeX entries merge into the `.bib` of the lab's LaTeX paper and you get a `\cite{…}` to paste.
- After reading, a thread agent can compare related work, design experiments or draft a review section straight into a shared doc.

Thinkloft has no counterpart to NotebookLM's (now Gemini Notebook) Audio Overviews or Elicit's large-scale systematic-review screening. See [Thinkloft vs NotebookLM / Elicit](/compare/notebooklm-elicit).

## How is it different from Lark (Feishu) or Notion AI?

**Lark and Notion are general team docs and collaboration suites with AI added for writing and Q&A. Thinkloft is built for research, and its AI works as a member of the team.**

- Thinkloft agents search papers, read full texts, run Notebooks, edit LaTeX and draft group meeting reports themselves, report progress in threads, and stop to ask you at forks.
- It ships research-specific editors and flows: multi-file LaTeX with server-side compilation, a library with page-level citations, Notebooks and group meeting reports.
- Agent edits to docs go through change proposals that people accept one by one; Lark Docs AI and Notion AI generate content directly in the editor.

If your lab already runs day-to-day work in Lark or Notion, keep it: Thinkloft can push project activity to Lark, WeCom and DingTalk groups ([Group notifications](/guide/integrations#group-notifications)). See [Thinkloft vs Lark / Notion AI](/compare/feishu-notion).

## Which fields does it suit?

**Any field that reads papers, analyzes data and writes papers.** The platform ships seven research-method Skills covering computational simulation, physical experiments, surveys and observation, qualitative coding, literature and archival research, theoretical derivation, and a general workflow ([Built-in Skills](/guide/slash-commands#built-in-skills)).

Some limits, up front:

- **Compute**: the Notebook is a per-project Python 3 kernel. You can `pip install`, but it can only reach PyPI and has no GPU. Run large training on your own servers, upload the logs, and let the agent read them, plot and test.
- **Images**: the hosted service has no vision model configured, so agents can only OCR images and cannot see curve trends. Give them the underlying data when you want a chart analyzed.
- **Typesetting**: server-side LaTeX compilation supports Chinese (ctexart template, XeLaTeX).

## Where is my data stored? Can we self-host?

Two ways to use it:

| | Hosted | Self-hosted |
| --- | --- | --- |
| Address | [co.thinkloft.io/app](https://co.thinkloft.io/app/) | Your lab's or university's own server |
| Where data lives | The database of the hosted service | Your own PostgreSQL, never passing through Thinkloft's servers |
| Models | DeepSeek by default, plus OpenRouter models | Any OpenAI-compatible endpoint with your own API key |
| Cost | Credits by usage | Open source and free (Apache-2.0); you pay the model provider directly |

Self-hosting uses Docker Compose on a single Linux server ([Deployment](/engineering/deployment)).

Either way, the same rules apply:

- Your **personal chats** are visible only to you. The Coordinator and thread agents cannot read them, and nothing from them goes into project memory.
- **Team discussion** is for people only and never enters any agent's context.
- Doc AI tasks such as polishing and translation can run on a **local model** configured by the operator, so the content never leaves the server; before anything goes to the cloud, names, numbers and similar details are replaced with placeholders locally ([Doc AI and local models](/guide/doc-ai)).

:::note Model calls send content to the model provider
Each agent turn sends the context it needs to the selected model provider. If a project holds data that must not leave your institution, self-host and connect a model service you trust.
:::

## How does pricing work?

**You pay for actual usage in credits. No subscription.**

- **14,000 free credits on sign-up** (1 credit = US$0.001), enough to try it without paying.
- **Top-ups**: $5 = 5,000 credits, $10 = 10,500 credits, $30 = 33,000 credits.
- **How usage is charged**: each call to a platform model converts the upstream cost times a markup into credits. The composer shows an estimate before you send, each turn shows what it actually cost, and after signing in "Balance and top-up" lists roughly how many credits each model costs per million tokens.
- **Team wallet**: each project has team credits that any member can top up or transfer into. Owners and advisors can set a monthly cap per member. The order is team credits → member cap → personal credits; personal chats only use personal credits.
- **Free of charge**: running code in the Notebook kernel; Doc AI tasks handled by a local model; model providers configured by the project itself.

See [Credits, top-ups and usage](/guide/billing).

## Next

- [Quickstart](/guide/quickstart): from sign-up to your first result.
- [Tutorials](/learn): finish a cited literature review, a group meeting report, a co-written paper and more.
- [Compare](/compare): item-by-item comparisons with common AI tools, with public sources.
