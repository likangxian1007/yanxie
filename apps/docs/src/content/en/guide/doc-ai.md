---
title: AI in documents and local models
description: Have AI continue, polish and translate in rich text, read the "Local model" and "Cloud" badges, use "Local only" for sensitive content, and see how credits are charged
group: Materials & Writing
order: 260
updated: 2026-11-24
---

Every Thinkloft document type has a writing AI built in. In rich text it can continue, rewrite, translate and summarize; sheets, slides and LaTeX have their own AI buttons. What the AI writes is **previewed locally first and only written into the document when you accept it**, so collaborators don't see it until then.

If the deployer has set up a local model on the server, some tasks go to that model and the content never leaves the machine. Content that does go to the cloud is redacted locally first. This page covers rich text first, then local/cloud routing and privacy, and finally the other editors.

:::note How shortcuts are written here
This page uses Windows keys. On a Mac, <kbd>Ctrl</kbd> is <kbd>⌘</kbd>.
:::

## Opening AI in rich text

There are five ways in. They all open the same thing; what matters is whether text is selected:

![After clicking "AI" at the top right, an AI prompt box appears at the cursor](shots/doc-ai.webp)

| Entry | How | Good for |
| --- | --- | --- |
| Space on an empty line | Put the cursor in an empty paragraph and press <kbd>Space</kbd> | Continuing, starting an outline |
| <kbd>Ctrl</kbd>+<kbd>J</kbd> | Press anywhere in the body | Rewrites the selection if there is one, otherwise writes new text |
| "AI" button at the top right | Click it | Same as <kbd>Ctrl</kbd>+<kbd>J</kbd> |
| "AI ▾" on the bubble toolbar | Select text, click it, choose a rewrite | Rewriting without typing |
| Slash menu | Type <kbd>/</kbd> at the start of a line and choose "AI continue writing", "AI outline" or "AI summarize" | Staying on the keyboard |

Space only opens AI in an **empty top-level** paragraph (not inside a list item or table cell), and not while an input method is composing. AI is unavailable in read-only documents.

## What AI can do

A prompt bar opens in the body. With nothing selected, the quick buttons below it are for writing; with text selected, they are for rewriting.

**No selection (write new text)**

| Button | What it does |
| --- | --- |
| Continue writing | Writes one to three paragraphs after the cursor, reading about 1,500 characters before it |
| Generate outline | Builds an outline of H2/H3 headings from the document's topic and existing content |
| Summarize | One overview sentence followed by 3–6 key points |
| Write a related work section | Writes a Related Work passage for this paper's topic: groups existing methods by line of research and states how this work differs |

**With a selection (rewrite it)**

| Button | What it does |
| --- | --- |
| Polish | Fixes errors and makes the wording smoother and more professional, without changing meaning or structure |
| Shorten | Keeps the key information at roughly half the length |
| Expand | Adds argument, detail or examples, to roughly twice the length |
| Make academic | Rewrites in a formal tone suitable for a paper |
| Translate to English | Idiomatic academic English |
| Translate to Chinese | Fluent Chinese |

Instead of a quick button, you can type your own instruction and press <kbd>Enter</kbd> or click "Send". The placeholder reads "Tell AI how to change the selected text..." with a selection and "Tell AI what to write, press Enter to send" without one. "Custom instruction..." on the bubble toolbar opens the same box.

By default the AI writes in Simplified Chinese and keeps terms, model names and equations as they are. It is told not to invent experimental numbers, references or authors, and to write 「（待补充）」 ("to be added") where data is missing. Ask for English in your instruction if you want English output. The result can include headings, lists, tables and `$…$` / `$$…$$` equations.

## Review, accept or discard

:::steps
1. **Let it write**: the result box header says "AI working: Polish" or similar while the text streams in. Click "Stop" to interrupt; whatever was written so far is kept.
2. **Read it**: the result is previewed with final formatting and rendered equations. The badge next to the header tells you whether it ran locally or in the cloud (see the next section).
3. **Decide**:
   - "Replace selection" replaces the text you selected (shown only when there is a selection, and the default).
   - "Insert below" puts the result below the selection or the cursor's paragraph. If you opened AI with Space on an empty line, the result takes that line's place.
   - "Retry" runs the same request again.
   - "Discard", or <kbd>Esc</kbd>, closes it and leaves the document unchanged.
:::

After you accept, the inserted text flashes briefly so you can see where it went. The whole insertion is **one edit**: a single <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes it.

Other people can keep editing while the AI writes. Your selection and the insertion point move with their changes, so the result won't land in the wrong place.

## The "Local model" and "Cloud" badges

The result box header has a small badge:

| Badge | Meaning |
| --- | --- |
| Green "Local model" | Handled by the model on this machine; the content never left this computer |
| Grey "Cloud" | Handled by a cloud model |
| Grey "Cloud · N redacted" | N sensitive items were replaced with placeholders locally before going to the cloud, and restored locally afterwards |
| Grey "Cloud (local unavailable, fell back)" | This kind of task prefers the local model, but it couldn't be used this time, so the cloud handled it |

Hover over the badge for the full explanation.

:::tip Use the models on your own computer
With the [Thinkloft Desktop Assistant](/guide/desktop-client) installed and “Local models” switched on, the OpenVINO, Ollama or LM Studio models on your computer are also handed to the Thinkloft scheduler and can take these local tasks.
:::

## Which tasks go to the local model

::diagram[hybrid-routing]

Each AI action belongs to a task type, and each type has a default route:

| Task | Includes | Default route |
| --- | --- | --- |
| Doc polish / shorten / expand | Polish, Shorten, Expand, Make academic | Automatic (local first) |
| Doc translation | Translate to English, Translate to Chinese | Automatic (local first) |
| Doc summary / outline | Summarize, Generate outline | Automatic (local first) |
| Doc continue / generate | Continue writing, custom instructions, related work, plus table and slide generation and LaTeX fix / write a section | Cloud |

"Automatic" means: if the server has a local model, the local model is online, and the input isn't too long, the local model handles it; otherwise it falls back to the cloud and the badge reads "Cloud (local unavailable, fell back)". The deployer sets the length limit for local processing; the default is 24,000 characters, including document context. If the local model fails during a call, the server marks it unavailable, sends the following requests straight to the cloud, and checks it again a little later.

The deployer can change this table. If the server has **no local model configured**, every task goes to the cloud and you will only ever see the "Cloud" badge. To see the actual rules and whether the local model is online, open **Settings** and click "Hybrid AI diagnostics" at the bottom of the left navigation. The "Local" card shows "Online", "Unavailable" or "Not configured", and the "Routing rules" table shows "Local", "Cloud" or "Automatic" for each task type. The statistics on that page reset when the server restarts.

:::note How much context the AI sees
Besides your selection, the AI reads the document body as background, up to roughly the last 12,000 characters. A selection can be up to 50,000 characters and an instruction up to 4,000.
:::

## Redaction before sending to the cloud

When the server has a local model, content bound for the cloud is scanned locally first and sensitive items are replaced with placeholders such as `〔人名1〕` (person) or `〔数值2〕` (number). The cloud model only sees the placeholders; as the result streams back, the originals are restored locally. The mapping lives only in server memory and is never written to disk.

What gets replaced:

- **Rules**: email addresses, 18-digit ID numbers, mobile phone numbers, sample / batch / patient codes (such as `S-2031`, `P0012`), and experimental values (decimals, percentages, numbers with units; whole-number years and sequence numbers are left alone);
- **Name rules**: common Chinese names, including forms with a title or label such as 「王老师」 or 「作者：张伟」;
- **Local model**: names the rules miss, institutions, and unpublished project or sample code names.

To see it in action, paste some text into "Privacy guard test" on the Hybrid AI diagnostics page and click "Redact". The left side shows what the cloud sees; the right side is the mapping kept only on this machine.

:::warning No local model, no redaction
Redaction only happens when the server has a local model and the deployer hasn't turned the privacy guard off (the cloud card on the diagnostics page shows "Privacy guard" as "On: redacted locally before going to the cloud" or "Off"). Otherwise content goes to the cloud as is, and the badge never says "redacted". If confidentiality matters, check with the deployer first, or turn on "Local only" below.
:::

## "Local only": content never leaves the machine

There is a "Local only" button on the right of the prompt bar. Turn it on and it becomes a green "Local only: on". **All** document AI then goes to the local model only and nothing is sent to the cloud, including continue writing and custom instructions, which normally go to the cloud.

- If the local model is unavailable, AI fails with an error. It never quietly falls back to the cloud.
- The setting is stored in this browser, not in your account. Turn it on again on another computer or browser.
- It also applies to AI in sheets, slides and LaTeX, even though those editors don't show the button.

## How credits are charged

- **The local model is free.**
- **Cloud calls** are charged in credits by the tokens actually used. Your project's team credits are used first (up to your monthly limit in the team); once team credits or your allowance run out, your personal credits are used. For credit rules, the new-user grant and top-ups, see [Credits, top-ups and usage](/guide/billing).
- If you click "Stop" partway, the usage so far is still charged.
- If your balance is already at or below zero when a call starts, the request is refused and the result box shows "Insufficient credits. Please top up first". A single call can push the balance slightly negative, so you'll need to top up before the next one.

To see what you've spent, open the "Usage" page in project settings.

## AI in sheets, slides and LaTeX

These editors use the same document AI, routed and charged by the same rules, but the entry points and the way results are placed differ.

**Sheets**: the toolbar "AI" button opens "Sheet AI" with two tabs:

- "Generate table": describe the table and click "Generate table" or press <kbd>Ctrl</kbd>+<kbd>Enter</kbd>. The preview reads "Preview · N rows × M columns". Choose "Insert at A1" or insert at the current cell (the button shows its address, such as "Insert at B3"), or "Regenerate".
- "Analyze selection": select at least 2 cells and the AI finds key findings, trends and outliers. The result appears in a "Selection analysis" card on the right, with "Copy result".

**Slides**: "AI generate" opens "Generate slides with AI". Describe the topic and points, optionally pick a page count, or click "Write a group meeting report from project context" for a template. Afterwards choose "Append to end" or "Replace all"; in an empty deck it's "Insert N slides". Next to a slide's body, "AI polish" offers "Polish body" or "Shorten body", then "Replace body" or "Discard".

**LaTeX**: select some source first. The toolbar "AI" menu has "Polish", "Translate to English", "Fix this passage" and "Edit with instructions...", plus "AI: write a section...", which needs no selection. In the compile issues list, each fixable issue has "Fix with AI". The result card switches between "Diff" and "Full text"; then choose "Replace selection" (for fixes, "Replace lines a–b"), "Insert at cursor", "Copy" or "Discard". If the AI's edit would remove `\documentclass`, `\begin{document}`, packages or most of the passage, the card refuses one-click replace and says "The AI's edit would remove ..., so it wasn't applied". You can "Regenerate", or click "View diff anyway" and then "Replace anyway" once you've reviewed it.

See [Sheets](/guide/sheets), [Slides](/guide/slides) and [LaTeX papers](/guide/latex) for each editor in full. Their result boxes don't show the "Local model / Cloud" badge.

## Troubleshooting

| What you see | Why | What to do |
| --- | --- | --- |
| Space just types a space | The line isn't an empty top-level paragraph, or the document is read-only | Move to an empty line, or press <kbd>Ctrl</kbd>+<kbd>J</kbd> |
| "Select the content to process first." | A rewrite action needs a selection, but nothing is selected | Select text, then click Polish or another rewrite |
| 「这台服务器没有配置本地模型，不能使用「仅本地」」 ("this server has no local model, so Local only can't be used") | "Local only" is on but the server has no local model | Turn "Local only" off, or ask the deployer to configure a local model |
| 「本地模型现在不可用，内容设为仅本地处理，没有发往云端」 ("the local model is unavailable; nothing was sent to the cloud") | "Local only" is on but the local model is offline | Try again later; click "Check" on the diagnostics page to see the local model's status |
| 「本地模型调用失败，内容设为仅本地处理，没有发往云端」 ("the local model call failed; nothing was sent to the cloud") | "Local only" is on and the local model errored on this call | Click "Retry"; shorten the selection if it's long |
| "Insufficient credits. Please top up first" | Your balance was at or below zero before a cloud call | Top up, or ask the project lead to transfer credits to the team; see [Credits, top-ups and usage](/guide/billing). If the server has an online local model, polish, translate and summarize calls it handles are free and keep working |
| "Too many LLM requests. Please wait a moment and try again." | The cloud model is rate limiting | Wait a moment, then "Retry" |
| "No LLM API key (LLM_API_KEY) is configured, so AI features are unavailable for now." | The deployer hasn't configured a cloud model | Contact the deployer |
| "The LLM account balance is insufficient. Please top up and try again." | The deployer's cloud model account is out of funds. This is not your credits | Contact the deployer |
| "AI is temporarily unavailable. Please try again later." or "The model is temporarily unavailable. Please try again later." | The cloud service hit a temporary error | Try again later |
| "The network dropped before the AI finished. You can try again." | The connection between your browser and the server dropped | Check your connection, then "Retry" |
| "AI returned nothing. Try again." | The model returned an empty result | "Retry", or rephrase your instruction |
| The result stops halfway with no error | The server hit an error mid-generation; what was written is still shown | "Retry" |
| The badge says "Cloud (local unavailable, fell back)" even though the local model is online | The input exceeded the local length limit, which also shows this badge | Shorten the selection; turn on "Local only" if content must stay on the machine |
