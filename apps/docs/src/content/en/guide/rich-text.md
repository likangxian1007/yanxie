---
title: Rich text documents
description: Format collaborative rich text, insert equations and images, embed sheets and slides, import Word, export PDF, and the shortcuts you'll use most
group: Materials & Writing
order: 210
updated: 2026-11-24
---

Rich text is the document type you'll use most in Thinkloft: paper drafts, experiment plans, weekly reports, meeting notes. It has a Word-style ribbon and page view, and it is collaborative in real time, so you can see where others are editing and where their cursors are.

To create and organize documents, see [Documents and live collaboration](/guide/docs). This page covers what you can do once a rich text document is open.

:::note How shortcuts are written here
This page uses Windows keys: <kbd>Ctrl</kbd>, <kbd>Alt</kbd>, <kbd>Shift</kbd>. On a Mac, <kbd>Ctrl</kbd> is <kbd>⌘</kbd>, <kbd>Alt</kbd> is <kbd>⌥</kbd> and <kbd>Shift</kbd> is <kbd>⇧</kbd>. Button tooltips show the right keys for your system.
:::

## The editor at a glance

While the document opens you see a "Loading document" skeleton; you can edit once the first sync completes. An empty document shows the hint "Type / for commands, press Space to let AI write".

![The rich text editor: outline on the left, toolbar on top, comments and AI at the top right](shots/rich-text.webp)

From top to bottom:

| Area | What's there |
| --- | --- |
| Ribbon | Three tabs: "Home", "Insert", "Layout". A "Table" tab appears while the cursor is in a table |
| Top-right buttons | "Find and replace", "Import and export", "Comments" (with the unresolved count), "AI" |
| Body | Where you write. The find panel floats at the top right of the body |
| Status bar | Words, characters (excluding whitespace), pages (page view only), how many people are editing, and a comments toggle. Read-only documents show "Read-only" |

In a narrow window, tools that don't fit move behind "More tools"; click it to show the whole group and "Hide tools" to collapse it again. On a phone, the ribbon appears only once the body has focus.

### The "Home" tab

| Button | What it does | Shortcut |
| --- | --- | --- |
| Undo / Redo | Undo or redo the last step | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |
| Format painter | Click to paint once; double-click to keep painting, then press <kbd>Esc</kbd> or click the button again to stop | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> copies formatting, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> pastes it |
| Clear formatting | Removes formatting from the selection | <kbd>Ctrl</kbd>+<kbd>\\</kbd> |
| Paragraph style | Normal text, Heading 1, Heading 2, Heading 3 | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>0</kbd> / <kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd> |
| Font, font size | Pick from the menus; Increase font size / Decrease font size | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>,</kbd> |
| Bold, italic, underline, strikethrough | Text styles | <kbd>Ctrl</kbd>+<kbd>B</kbd>, <kbd>Ctrl</kbd>+<kbd>I</kbd>, <kbd>Ctrl</kbd>+<kbd>U</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> |
| Superscript, subscript | Chemical formulas, units, citation marks | <kbd>Ctrl</kbd>+<kbd>.</kbd>, <kbd>Ctrl</kbd>+<kbd>,</kbd> |
| Text color, highlight color | Choose "Automatic" or "No color" to remove | — |
| Inline code | Variable names, commands | <kbd>Ctrl</kbd>+<kbd>E</kbd> |
| Link | Add a link or edit an existing one | — |
| Align left, center, align right, justify | Paragraph alignment | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> / <kbd>E</kbd> / <kbd>R</kbd> / <kbd>J</kbd> |
| Lists, decrease indent, increase indent | Bulleted / numbered lists and indentation | <kbd>Ctrl</kbd>+<kbd>[</kbd>, <kbd>Ctrl</kbd>+<kbd>]</kbd> |
| Line spacing | Line and paragraph spacing | — |
| To-dos, quote | Checklist, block quote | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>9</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> |

The format painter copies character formatting and paragraph formatting (alignment, line spacing, paragraph spacing, indentation). It does not copy links or inline code. Once you've picked it up, drag-select some text in the body; the formatting is applied when you release the mouse.

### The "Insert" tab

Image, table, attachment, "Insert equation" (inline equation / block equation), code block (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd>), page break (<kbd>Ctrl</kbd>+<kbd>Enter</kbd>), divider, contents, footnote (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd>), mention member, and the "Embed" menu (Embed sheet / Embed slides / Embed document / Create and embed sheet). Each is covered below.

### The "Table" tab

Only shown when the cursor is inside a table: Insert row above, Insert row below, Insert column left, Insert column right, Merge cells, Split cell, Cell shading ("No shading" removes it), Toggle header row, Delete row, Delete column, Delete table. New tables are 3 × 3 with a header row.

## Slash menu: insert without leaving the keyboard

Type <kbd>/</kbd> at the **start of a line** to open the "Insert command" menu. Keep typing to filter, use <kbd>↑</kbd> <kbd>↓</kbd> to choose, <kbd>Enter</kbd> or <kbd>Tab</kbd> to confirm, <kbd>Esc</kbd> to close.

| Group | Commands |
| --- | --- |
| Basic | Text, Heading 1 / 2 / 3, Bulleted list, Numbered list, To-dos, Quote, Code block |
| Insert | Table (3 × 3), Block equation, Inline equation, Divider, Image, Attachment, Mention member |
| Embed | Embed sheet, Embed slides, Embed document (card), Create and embed a new sheet |
| AI | AI continue writing, AI outline, AI summarize |

How filtering works:

- Matches at the start of a command name come first, then names that contain the term, then keyword prefixes, then keywords that contain it.
- You can type several space-separated terms; each one must match. For example, `ai 大纲` finds "AI outline".
- English keywords work too, such as `h1`, `ul`, `todo`, `math`, `embed`.
- When nothing matches, the menu says "No matching commands. Press Esc to close."

## The bubble toolbar on a selection

Select some text and a small toolbar appears next to it:

- **AI ▾** opens the "AI rewrite" menu: Polish, Shorten, Expand, Make academic, Translate to English, Translate to Chinese, and "Custom instruction...". See [AI in documents and local models](/guide/doc-ai).
- Bold, italic, link, highlight (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd>).
- **Comments** (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd>).

The bubble toolbar doesn't appear inside a code block, when a whole block such as an image is selected, when table cells are selected, or while the AI panel is open. In a document you can read and comment on but not edit, it only shows "Comments".

## @mention members

Type <kbd>@</kbd> at the start of a line or after a space or punctuation mark. A list of project members opens ("Mention a member to notify them"). Type to filter and press Enter to insert. The person you mention gets a notification. If nobody matches you see "Member not found". You can also use "Insert → Mention member" or the slash command, which inserts an `@` for you to pick from.

## Equations

Equations are written in LaTeX and rendered with KaTeX.

:::steps
1. **Insert**: choose "Insert → Insert equation" and then "Inline equation" or "Block equation", or pick either from the slash menu.
2. **Type the LaTeX**: in the small panel, for example `E = mc^2`. A live preview appears below; mistakes show as "Formula error: ...".
3. **Confirm**: for an inline equation press <kbd>Enter</kbd>; for a block equation press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (plain <kbd>Enter</kbd> adds a line). You can also click "Insert".
4. **Edit later**: in an editable document, click an existing equation to reopen the panel, where you can change it, "Delete" it or "Cancel". Clearing the text and confirming also deletes the equation.
:::

## Images and attachments

You can upload in three ways:

- "Insert → Image / Attachment", or the slash menu;
- paste a file straight into the body;
- drag a file into the body. It lands where you drop it.

Images appear inline. Drag either side to resize, choose Left / Center / Right, click "Original width" to reset, and "Add caption" below. PNG, JPG, GIF, WebP, BMP and AVIF are inserted as images. SVG and every other file type are inserted as an attachment card showing the name, type and size; click to download. Images picked through the "Attachment" entry are also inserted as attachments.

While a file uploads, the body shows an "Uploading {name}" progress bar that only you can see. The image or attachment is written into the document once the upload finishes.

:::warning Each file must be 20 MB or less
Larger files are rejected with "{name} wasn't uploaded" and the reason "Files can't exceed 20 MB". Empty files show "This file is empty".
:::

## Embed sheets, slides and other documents

An embed places another document from the project inside the body and stays in sync with the original.

:::steps
1. **Open the picker**: choose a type under "Insert → Embed", or a command such as "Embed sheet" in the slash menu. The "Embed document" dialog opens. The embed goes where the cursor was when the dialog opened.
2. **Pick a type and a document**: switch between sheet, slides, document and LaTeX paper at the top, search in the "Search {type} in project" box, and click a document to insert it. Archived documents and the current document are not listed.
3. **Or create one**: the name box at the top starts as "Untitled sheet" or similar. Rename it and click "Create sheet and embed" (the label follows the type), which creates an empty document and embeds it. "Insert → Embed → Create and embed sheet" puts the cursor in that name box straight away.
:::

What an embed looks like:

- **Sheets and slides** show the original live. If you can write to it, click "Edit" to change it in place and "Done" when finished. Drag the bottom edge to change the height.
- **Documents and LaTeX papers** show a card with the title and an excerpt. Click "Open" to go there.
- "Open in new page" at the top right opens the original on its own. "Remove embed (original document is kept)" removes only the block.

## Contents, footnotes, links and page breaks

- **Contents**: "Insert → Contents" adds a table of contents block that updates as headings change. Click an entry to jump to that heading; in page view it also shows page numbers. With no headings yet it says "No headings yet. The table of contents updates automatically once you add headings."
- **Footnotes**: press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> or use "Insert → Footnote", type in the "Write footnote text" box and click "Done". All footnotes are listed in order at the end of the document; click a number to go "Back to footnote" in the text.
- **Links**: select text, click the link button, enter an address in "Paste or type a link" and click "OK". With nothing selected, the address itself is inserted as the link text. Web addresses you type become links automatically. An address that can't be understood shows "Invalid link URL. Check it and try again." Existing links can be removed with "Remove link".
- **Page breaks**: <kbd>Ctrl</kbd>+<kbd>Enter</kbd> starts a new page here, just as in Word. Page breaks are kept in Word and PDF exports.

## Find and replace

- <kbd>Ctrl</kbd>+<kbd>F</kbd> opens find; <kbd>Ctrl</kbd>+<kbd>H</kbd> opens it with replace expanded. You can also click "Find and replace" at the top right.
- If you had a single line of up to 100 characters selected, it is filled into the find box.
- Three toggles: "Match case" (Aa), "Whole word" (ab), "Regular expression" (.*).
- <kbd>Enter</kbd> goes to the next match, <kbd>Shift</kbd>+<kbd>Enter</kbd> to the previous one, <kbd>Esc</kbd> closes. The box shows "current / total", or "No results".
- The replace row has "Replace" (this match only) and "All". Read-only documents have no replace.

## Page view and page setup

Use the "Layout" tab:

- **Page view** paginates by paper size and shows the page count in the status bar; turn it off for continuous view. This is your own preference and doesn't affect anyone else. If the window is narrower than the page you'll see "Window is narrower than the page; showing continuous view".
- **Paper size**: A4, A3, A5, B5, Letter.
- **Orientation**: Portrait, Landscape.
- **Margins**: Normal (top/bottom 2.54, left/right 3.18 cm), Narrow (1.27 cm all sides), Moderate (top/bottom 2.54, left/right 1.91 cm), Wide (top/bottom 2.54, left/right 5.08 cm). Or click "Page setup..." to enter each value.
- **Line spacing, paragraph spacing and indentation** have menus on this tab too.

New documents default to A4 portrait with Normal margins. Paper, orientation and margins are stored in the document and **shared by every collaborator**; Word and PDF exports use them too. In the "Page setup" dialog each margin is entered in millimetres, from 0 to 100. If the margins leave no room for the body you'll see "Margins are too large to fit the body area" and "Apply to document" is disabled.

## Import Word

:::steps
1. **Pick a file**: click "Import and export" at the top right, then "Import Word", and choose a `.docx` file.
2. **Choose how to import**: if the document already has content, the "Import Word document" dialog asks for "Insert at cursor" (keeps what's there) or "Replace all content" (replaces it, and also switches paper and margins to the Word file's). For an empty document just click "Import".
3. **Check the result**: on success you'll see "Imported "file name"". If some complex layout couldn't be reproduced, the notice says how many were kept as text only.
:::

Headings, text formatting, lists, tables, images, footnotes and page setup are imported. Images inside the Word file are uploaded as project files, so the 20 MB limit applies to them too. The whole import is one edit; <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes all of it.

:::tip .docx only
Other formats show "Only .docx Word documents are supported". For legacy `.doc` files, save as `.docx` in Word first.
:::

## Export

The "Export" part of the "Import and export" menu has four formats:

| Menu item | Result |
| --- | --- |
| Word (.docx) | Downloads a Word file that keeps formatting, tables, images, footnotes and TOC, laid out with your page setup |
| PDF / Print | Opens a print layout; choose "Save as PDF" in the browser's print dialog |
| HTML | Downloads an HTML file |
| Markdown | Downloads a `.md` file |

A successful Word export shows "Word document exported"; a failure shows "Export failed. Please try again later."

:::warning The print window doesn't open
If you see "The browser blocked the print window", allow pop-ups for this site in the address bar and click "PDF / Print" again.
:::

## Markdown shortcuts

If you write Markdown out of habit, the symbols turn into formatting as you type:

- `# `, `## `, `### ` at the start of a line make headings;
- `- ` or `* ` makes a bulleted list, `1. ` a numbered list, `[ ] ` a to-do;
- `> ` makes a quote, ```` ``` ```` a code block, `---` a divider;
- `**text**` bold, `*text*` italic, `~~text~~` strikethrough, `` `text` `` inline code, `==text==` highlight.

## Comments

Select text and press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd>, or click "Comments" on the bubble toolbar or at the top right. Pressing the shortcut with nothing selected shows "Select some text before commenting". The "Comments" button in the status bar shows or hides the comments panel.

For replies, resolving comments and reviewing agent change proposals, see [Change proposals, comments and version history](/guide/proposals).

## AI writing

Press <kbd>Space</kbd> on an empty line, press <kbd>Ctrl</kbd>+<kbd>J</kbd>, or click "AI" at the top right to have AI continue writing, outline or summarize. With text selected it can polish, translate or make the tone academic. You preview the result first and it is only written into the document when you accept it. For the full workflow, the local model and privacy, see [AI in documents and local models](/guide/doc-ai).

## Shortcut reference

The help center (press <kbd>?</kbd>) lists these rich text shortcuts:

| Shortcut | Action |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>B</kbd> / <kbd>I</kbd> / <kbd>U</kbd> | Bold / Italic / Underline |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Strikethrough |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> | Highlight |
| <kbd>Ctrl</kbd>+<kbd>E</kbd> | Inline code |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>1</kbd> | Heading 1 (2 and 3 likewise, 0 for body text) |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>8</kbd> / <kbd>7</kbd> / <kbd>9</kbd> | Bulleted list / Numbered list / To-do list |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> | Quote |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd> | Code block |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd> | Comment on selected text |
| <kbd>Ctrl</kbd>+<kbd>J</kbd> | Open the AI prompt bar (listed in the help center as "Open writing tools") |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | Undo / Redo |

Also available in the editor but not listed in the help center: <kbd>Ctrl</kbd>+<kbd>F</kbd> find, <kbd>Ctrl</kbd>+<kbd>H</kbd> replace, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> page break, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F</kbd> footnote, <kbd>Ctrl</kbd>+<kbd>\\</kbd> clear formatting, <kbd>Ctrl</kbd>+<kbd>[</kbd> / <kbd>]</kbd> indentation, plus the alignment, font size and super/subscript shortcuts in the tables above.

## Troubleshooting

**I can't type in the body.**
If the status bar says "Read-only", you can only read or comment on this document, and AI is unavailable too. Ask the document owner or the project lead to change your access; see [Members, roles and invitations](/guide/members).

**The skeleton never goes away.**
The first sync with the collaboration service hasn't completed. Check your connection and reload the page.

**An image says it failed to load.**
Click "Retry" next to it. If the original file was deleted, upload it again.

**An embed says "The original document was deleted, or you don't have permission to view it."**
Embeds don't grant access. Ask the owner to share the original with you, or use "Remove embed (original document is kept)" and embed a different one.

**The exported PDF doesn't match the screen.**
PDF uses the paper and margins from page setup. Turn on "Page view" to check the layout the export will use.
