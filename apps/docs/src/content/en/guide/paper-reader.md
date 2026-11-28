---
title: Read a paper
description: Read a PDF alongside its structure, translate selections, translate the whole PDF with layout kept, ask cited questions, highlight, comment and take shared notes
group: Research
order: 310
updated: 2026-11-25
---

Open any paper in the [Library](/guide/library) to get the reader. The URL is `https://co.thinkloft.io/app/p/<project>/library/<paper>` (in your personal library, `/app/library/<paper>`).

On wide screens (≥ 1024px) the PDF is on the left and a row of panel tabs is on the right: **Structure / Translation / Q&A / Notes / Annotations / BibTeX**. On narrow screens the PDF becomes a tab of its own, "Original", and the reader switches back to it automatically when you open a citation or jump to a location. **Full-screen reading** at the top right lets the reader fill the window.

## Header

| Where | What |
| --- | --- |
| Under the title | Authors (shortened like "Vaswani et al., 8 people"), venue, year, arXiv ID or DOI |
| Badges on the right | Ownership, parse status, parser (GROBID / MinerU / Plain text (degraded)) |
| **Share** | Project libraries only; see the Moving section of [Library](/guide/library) |
| **More actions** | Open original page (arXiv / doi.org / source link), Re-parse, Archive, Delete |
| Second row | Ownership badge, **Publish to project** (personal library only), **Translate PDF**, **Edit paper details** |

When parsing failed or degraded, a notice appears under the header with **Parsing help** and **Re-parse** buttons. A paper that fell back to plain text says the body text was extracted and can be read and translated, but structure parsing is unavailable for now. **Parsing help** checks whether the structure parser is reachable and can show the raw reason for this parse.

**Edit paper details** only changes the title and tags (comma-separated, up to 20 tags of at most 40 characters each). Only the fields you changed are saved; if someone else changes the same field at the same time, you're asked to review.

## Selecting text in the PDF

Drag over the PDF to select a word or a sentence (double-click selects one word). A menu appears next to the selection:

- **Highlight** / **Comment**: save it as an annotation, see below.
- **Quote in Q&A**: carry the selected text into the Q&A panel; it is sent to the model with your question. Up to 4,000 characters per quote.
- **View translation**: switch to the Translation panel.

A selection must stay on one page; select across pages in several steps. If a page has no text layer (a scanned image), the reader says there is no selectable text and selection translation isn't supported.

## Structure

The Structure panel has five sub-tabs:

| Sub-tab | Content |
| --- | --- |
| Outline | Abstract and section tree; click a section to jump to it |
| Text | Paragraphs in order; click one to flash its location in the PDF. Clicking a paragraph in the PDF scrolls here too |
| Formulas | Display formulas. For arXiv papers they are replaced with real LaTeX from the source (badge **LaTeX**); otherwise the PDF image region is shown (badge **Image**) |
| Figures | Figures and tables with captions; tables can show their cells |
| References | Parsed references. Each one can be **saved to your personal library** (only you can see it; it isn't published to the project) |

Papers parsed as plain text have no sections, so Outline explains that the paper fell back to plain text and can be re-parsed once the service is back.

## Selection translation

The Translation panel only translates the passage you select in the PDF. The paper does not need to be fully parsed.

:::steps
1. **Select text**: select a word or sentence in the PDF; the source text and page appear in the panel.
2. **Choose a model and target language**: the translation model dropdown lists the models available now. Target languages are Simplified Chinese, English, Japanese, German and French; the default is Simplified Chinese.
3. **Translate**: click **Start translation**. With the "Auto-translate" switch on, the selection is translated as soon as you make it (this uses the selected model's quota).
4. **Use the result**: **Copy source**, **Copy translation**, or **Retranslate**.
:::

Up to 4,000 characters per translation (`LIBRARY_TRANSLATION_MAX_CHARS`). The panel states that only the selected text is sent and the translation isn't saved or published to the team, and it names the provider and model the text is sent to. Project guests can copy text, but calling a model to translate needs project edit access.

## Translate the whole PDF

When the server has a PDF translation service configured, the header shows **Translate PDF**. It translates the whole paper into Chinese while keeping the original layout (formulas, figures and typesetting unchanged). The work is done by a separately running PDFMathTranslate-next (pdf2zh-next, AGPL-3.0) service.

- **Page range**: leave empty for the whole paper, or use a format like `1-4,7`.
- **Output**: "Bilingual" or "Translation only".
- **Local only**: a local model is tried first and the whole paper falls back to the cloud if it fails. With "Local only" on, there's no cloud fallback. A badge on the result says whether this run was local, cloud, or cloud after a local failure.
- When it's done you can download the bilingual or translation-only PDF and preview it in the dialog.
- The same PDF with the same page range and output is translated only once; running it again returns the cached result (shown as "Done (cached)").

## Q&A

In the Q&A panel, questions, answers and citations are saved automatically as sessions.

:::steps
1. **Pick a session**: the first question creates a "Paper Q&A" session automatically. You can create, rename and delete sessions.
2. **Pick a model**: the Q&A model defaults to the default available model; you can choose another.
3. **Pick a scope**: by default the search stays inside the current paper. Tick "Search the entire current library" to search across papers.
4. **Carry context**: the option to carry the most recent completed Q&A turns is on by default (up to the last 3); expand it to check which turns will be used.
5. **Ask**: questions can be up to 2,000 characters. <kbd>Enter</kbd> sends, <kbd>Shift</kbd>+<kbd>Enter</kbd> adds a new line.
:::

Citation markers in answers look like `citekey p.3 ¶2`; click one to locate it in the PDF (citations of other papers open that paper at the paragraph). Every answer has source snapshots, whose status can be locatable, source not shared, PDF changed, or source unavailable. While an answer is generating you can **Stop**; afterwards you can **Ask again**, **Edit Q&A** or **Make write-up**.

When asking within a single paper, the paper must be parsed first. Questions with a quoted passage, or with library-wide search ticked, don't have this restriction.

## Notes

The Notes panel holds any number of separate notes per paper, in plain text or Markdown, edited live together, with a list of who is viewing.

- **New note**: a private draft or reading summary.
- **New team write-up** (personal library only): a cleaned-up note you plan to publish for the team. It is listed with a "Write-up · " prefix. Q&A turns and annotations can also be turned into a write-up with **Make write-up**.
- Papers from older versions that only had a single note show it under "Legacy note (original kept)"; you can copy it into a separate note.
- Tags are managed at the top of the Notes panel.

Notes in a personal library are visible only to you and chosen when you publish. Notes in a project library are edited together by project members and don't affect any personal original.

## Annotations

Select text in the PDF and click **Highlight** or **Comment**:

- Pick one of four colors (yellow, green, blue, pink) and add an optional short label of up to 160 characters.
- Comments also have a body. Highlights and comments are saved separately; adding a comment doesn't create or publish a highlight.
- The Annotations panel lists them all. **Locate in source** jumps to the PDF; you can change the color and label or delete an annotation.
- **View deleted** brings back deleted annotations; restoring creates a new annotation from the last saved content.
- After a paper's PDF is replaced, old annotations are flagged as belonging to a different source version whose location needs confirmation, and are no longer drawn on the new PDF.

Annotations in a personal library are visible only to you. In a project library, all project members can view and maintain them.

:::note Who can do what
- Reading, copying text, viewing past Q&A: anyone who can open the paper.
- Calling models (selection translation, Q&A, Translate PDF), re-parsing, uploading a PDF: you, in your personal library; in a project library you need edit access, and personal papers in a project also need the "edit" share level.
- Highlighting, commenting, editing paper details: project members for team papers; personal papers in a project need "edit". Archived papers can't get new annotations or questions.
- Guests see a note in the Q&A panel that their role can't call models but can still read history and help maintain completed answers.
:::

## Costs

Selection translation, Q&A and PDF translation call a language model and use credits. Other reading features don't:

- **Selection translation** is paid by the person who starts it (`apps/server/src/modules/library/translation.ts`).
- **Q&A** is paid by the person who asks (`apps/server/src/modules/library/qa-jobs.ts`).
- Model calls in a personal library always charge only your own credits (`apps/server/src/modules/library/llm.ts`).
- **PDF translation** prefers a local model and uses a cloud model when the local one isn't available (`apps/server/src/modules/pdf-translate/service.ts`).

The default model is DeepSeek; other models are connected through OpenRouter (`apps/server/src/agents/llm/registry.ts`). New users get 14,000 credits, and 1 credit = $0.001. See [Credits and billing](/guide/billing).

## Common problems

- **"This paper has not finished parsing, so Q&A is not available yet."** → Single-paper Q&A needs parsing to finish. Wait for "Ready", or select a passage and **Quote in Q&A** before asking.
- **"No model is available. Open "Settings → Models" in a project where you have write access, configure one, and try again."** → The library has no usable model. Ask the project owner to configure one under **Settings → Models**.
- **"This paper has no text available for Q&A. Make sure the PDF has been parsed, or select a passage before asking."** → The paper has no searchable paragraphs (for example, no PDF). Upload a PDF and wait for parsing.
- **"No relevant passages were found in the Library. To summarize the current paper, switch back to single-paper scope; for cross-paper questions, add a topic."** → Library-wide search found nothing. Untick "Search the entire current library", or name the topic in your question.
- **"The answer was interrupted. Please try again."** → The connection dropped while generating. Click **Ask again**.
- **"You can translate up to 4000 characters at a time. Shorten the selection."** → Select less and translate in parts.
- **"Select text within a single page; translate content across pages in parts."** → The selection spans pages. Select page by page.
- **"The selected model is not available in this Library. Please choose another."** → The model you picked earlier was removed. Choose another one.
- **"The model is busy. Please try again later."** → The model service is rate-limiting (HTTP 429). Wait and retry.
- **"The PDF has changed. Remove this quote and select again."** → The paper's PDF was replaced after you quoted it. Click **Remove quote** and select again.
