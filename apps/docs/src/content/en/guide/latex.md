---
title: LaTeX papers
description: Write LaTeX together: multi-file projects, instant draft preview, server-side PDF compilation, a compile-issue list and AI fixes
group: Materials & Writing
order: 240
updated: 2026-11-24
---

A LaTeX paper is one of the document types under Docs, and it works much like Overleaf: source on the left, preview on the right, and everyone in the group (agents included) can edit the same paper at once. The difference is that it lives inside your project, so the library, threads and group meeting reports can all refer to it directly.

This page covers how to use it. For how the compile service works (sandboxing, caching, rate limits), see the engineering page [LaTeX compilation](/engineering/latex).

## Create or import

:::steps
1. **Open the document list**: in the left navigation under **Resources**, expand the **Materials** group and click **Docs**.
2. **Create**: click New and choose **LaTeX paper**. You can also start from a template. There are three LaTeX templates:
   - **Blank LaTeX**: Minimal compilable article skeleton;
   - **Academic paper (article)**: Abstract, intro, method, experiments, conclusion, references;
   - **Chinese paper (ctexart)**: ctexart Chinese typesetting, compiled with XeLaTeX.
3. **Or import an existing project**: import a single `.tex`, or a source `.zip` downloaded from Overleaf or arXiv. For where import lives and the other formats, see [Docs overview and co-editing](/guide/docs).
:::

### What happens when you import a .zip

- Thinkloft looks for the **main file**: a `.tex` that contains both `\documentclass` and `\begin{document}`. It doesn't have to be called `main.tex`; it will be renamed on import and you'll see "Main file … was imported as main.tex".
- The main file's folder becomes the project root. Other text files (`.bib` `.tex` `.sty` `.cls` `.bst` `.txt`) go into the project. Images (`.png` `.jpg` `.pdf`) are uploaded to the project folder and attached to the project.
- Build artifacts (`.aux` `.log` `.toc` `.synctex.gz` and so on) and the PDF compiled from the main file are skipped silently.
- Anything that couldn't be brought in is listed by category in the import result: unsupported type or file name, outside the main file's folder, too large, or over the file-count limit.

| Limit | Value |
| --- | --- |
| Archive size after unzipping | 200 MB |
| Entries in the archive | 2,000 |
| Files per project (including main.tex) | 60 |
| Single text file | 500,000 characters |
| Single image | 20 MB |

When the file-count limit is hit, text files are kept first and images second.

## Editor layout

Top to bottom, a LaTeX paper shows:

![The LaTeX editor: outline on the left, source in the middle, PDF preview on the right](shots/latex.webp)

- **Toolbar**: Undo/Redo, **Insert**, Bold, Italic, **AI**, and on the right **Compile**, the issues button, the view switch and Export.
- **File bar**: tabs for the project's files (`main.tex`, `references.bib`…), the **Images** menu, an actions menu for the current file, and **Add file** (+).
- **Source pane**: built on CodeMirror, with line numbers, bracket matching, auto-indent, search and folding. Commands, comments and math are colored differently. Other people's cursors and selections show live with name tags.
- **Preview pane**: **PDF** or **Draft preview**, switched at the top of the pane.

There are three views: **Source**, **Split** and **Preview**. In Split view you can drag the divider; with the divider focused, <kbd>←</kbd> <kbd>→</kbd> nudge it (hold <kbd>Shift</kbd> for bigger steps), and a double-click resets it to half and half. Narrow screens (phones) only have Source and Preview.

When a read-only member opens the paper, the source pane shows "Read-only" in its top-right corner.

## Writing source

### Insert snippets

The **Insert** menu on the toolbar adds common structures. If you select text first, it's placed into the snippet's placeholder:

| Snippet | What it inserts |
| --- | --- |
| Section / Subsection | `\section{…}` / `\subsection{…}` |
| Equation | A numbered `equation` environment |
| Aligned equations | An `align` environment, aligned with `&` |
| Figure | `figure` + `\includegraphics` + `\caption` |
| Table | `table` + a three-column `tabular` |
| Bulleted list / Numbered list | `itemize` / `enumerate` |
| Cite reference | `\cite{key}` |

### Keyboard shortcuts

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | Wrap the selection in `\textbf{}`; press again to unwrap |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> | Wrap the selection in `\textit{}`; press again to unwrap |
| <kbd>Ctrl</kbd> + <kbd>S</kbd> | Compile now (if compilation is off on the server, it just tells you "Changes are saved automatically") |
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Ctrl</kbd> + <kbd>Y</kbd> | Undo / Redo (on macOS <kbd>⌘</kbd> + <kbd>Z</kbd> / <kbd>⇧</kbd> + <kbd>⌘</kbd> + <kbd>Z</kbd>) |
| <kbd>Tab</kbd> | Indent |

On macOS use <kbd>⌘</kbd> instead of <kbd>Ctrl</kbd>. Undo only undoes your own edits, never what a colleague just typed.

:::tip No need to save
Every keystroke is synced to everyone and saved on the server. Here <kbd>Ctrl</kbd> + <kbd>S</kbd> means "compile".
:::

## Multi-file projects

Click **Add file** (+) at the right of the file bar:

- **New .bib file**: a BibTeX bibliography, used with `\cite`. Write `\bibliography{name (without .bib)}` in `main.tex` and BibTeX runs automatically when you compile.
- **New .tex file**: a chapter file, pulled into `main.tex` with `\input`. The path can include folders, for example `sections/intro.tex`.
- **Upload image**: PNG, JPG or PDF, up to 20 MB each. Images are stored in the project folder and referenced in the text with `\includegraphics{file name}`.

A project holds at most 60 files. File names may use only letters, digits, `_` `-` `.`. Text files can end in `.bib` `.tex` `.sty` `.cls` `.bst` `.txt`; images in `.png` `.jpg` `.pdf`. `main.tex` is the main file and can't be renamed or deleted.

The **Images** menu lists every image in the project. Click one to insert `\includegraphics[width=0.8\linewidth]{…}` at the cursor; if the preamble doesn't load `graphicx` yet, `\usepackage{graphicx}` is added for you.

When a text file other than `main.tex` is selected, the file bar shows its actions menu (⋯) with **Rename** and **Delete**. To drop an image, use "Remove …" in the **Images** menu. That only removes it from the project: "The image file is still kept in the project folder."

:::warning Compilation only sees files in the project
A file with the same name in the project folder is not part of this LaTeX project. If the project folder has `refs.bib` but the file bar doesn't, compilation won't find it. References to files outside the project (absolute paths, `..`, things like `/etc/…`) are rejected before compiling.
:::

## Two kinds of preview

### Draft preview (instant, in the browser)

You see the typeset result as you type, without the server. It's Thinkloft's own lightweight LaTeX converter, using KaTeX for math. It handles common sections, lists, tables, figures, theorem-like environments, cross-references and bibliography numbering (read from your `.bib`).

It isn't real TeX, so:

- unknown commands are shown as grey literal text, with a tooltip saying the preview doesn't support that command yet;
- files pulled in with `\input` aren't expanded in the preview;
- layout differs from the final PDF. The compiled result is what counts.

The preview and source scroll together, and clicking a passage in the preview jumps the source to that line.

### PDF (real server-side compilation)

When the server has a working compiler, a **Compile** button appears on the toolbar. The compiler is either Tectonic (XeTeX engine, packages downloaded on demand) or latexmk + XeLaTeX, depending on the deployment. Both run BibTeX and multiple passes automatically, so `\ref` and `\cite` come out right in one go. Even with errors, they try to produce a PDF.

:::steps
1. **Click Compile or press <kbd>Ctrl</kbd> + <kbd>S</kbd>**: the preview switches to PDF and the button reads "Compiling".
2. **Read the status line**: the top of the preview shows something like "Compiled 14:32 · 3 s", or "No changes" if nothing changed. If you've edited since, " · New changes" is appended.
3. **Read the log**: click **Log** to open the raw compile log. Very long logs are marked "Truncated".
:::

Compile options (the arrow next to **Compile**):

- **Auto-compile**: on by default. Recompiles about 2.5 seconds after you stop typing.
- **Force recompile**: ignores the cache and compiles from scratch. A normal compile with unchanged content just reuses the previous result.

| Limit | Value |
| --- | --- |
| Timeout per compile (deployer can change) | 90 seconds by default |
| Total source text | 4 MB |
| Total images | 60 MB |
| Generated PDF | 50 MB |
| Real compiles per project per minute (deployer can change) | 20 by default; cache hits don't count |

PDFs are cached in server memory. After a server restart, compile once more.

## Compile issues and fixes

The issues button on the toolbar ("Issues" or "No issues") opens the **Compile issues** panel, which has two parts:

- **Compile log**: errors and warnings actually reported by LaTeX and BibTeX, explained in plain language, for example "Undefined command \foo (a typo, or a package wasn't loaded)", "Citation smith2020 not found (check that the \cite key is in the .bib)", "Label fig:x not found (\ref points to an undefined \label)".
- **Draft check (common errors only; the compile result is authoritative)**: problems the browser can spot while you type, such as an unclosed brace, `&` outside a table, or `\item` outside a list.

Click an entry to jump to that file and line (the line flashes briefly). Fixable entries have a **Fix with AI** button.

### Fix with AI

:::steps
1. **Click Fix with AI**: the AI reads about 15 lines around the error (for preamble problems, the whole preamble).
2. **Review the result card**: a card opens at the bottom showing a **Diff** by default; you can switch to **Full text**.
3. **Replace or discard**: click "Replace lines a–b" to apply it. If you don't like it, regenerate or discard.
4. **Watch the error count**: after replacing, the paper recompiles and tells you the outcome, such as "Errors went down from 3 to 1". If it got worse you'll see "This edit made compilation worse. You can undo it." with an Undo button.
:::

Before replacing, Thinkloft checks the AI's edit. The following are not applied directly; instead you see "The AI's edit …, so it wasn't applied": emptying the passage, removing or adding a `\begin`/`\end`, reordering `\documentclass` and `\begin{document}`, dropping a `\usepackage` or `\label`, or shrinking the content drastically. You can click "View diff anyway", decide for yourself, and then "Replace anyway".

The toolbar **AI** menu also offers "Polish", "Translate to English", "Fix this passage" and "Edit with instructions..." on selected source, plus "AI: write a section...". Each run handles up to 50,000 characters. For how these actions are routed, what they cost and how local models fit in, see [AI in documents and local models](/guide/doc-ai).

## Bibliography

- Create a `.bib` in the project, then write `\bibliography{references}` and add `\bibliographystyle{plain}` (or `unsrt`, etc.).
- In the [Project library](/guide/library), select papers and click **Insert citation**, then choose the target LaTeX document. The papers' BibTeX is merged into that project's `.bib` (`references.bib` by default, created if missing), existing keys aren't duplicated, and you get a `\cite{…}` to paste into the text.
- If the `.bib` named in `\bibliography` isn't in the project, the PDF is still produced but every citation shows as `[?]`. The log says which file and line wants which `.bib`, and the preview status reads "Missing .bib, citations show as [?]".

## Export

The **Export** menu on the right of the toolbar:

| Option | What it does |
| --- | --- |
| **Download .tex** | Downloads only the main.tex source |
| **Download project .zip** | Packs main.tex, bibliography and images into one archive you can compile locally or on Overleaf, or re-import into Thinkloft as-is |
| **Download PDF** | Downloads the server-compiled PDF (only when the server can compile). If it isn't ready, a compile starts first |
| **Print draft preview** / **Export PDF (print)** | Opens the browser print page from the draft preview; choose "Save as PDF". Layout differs from the compiled result. When the server can't compile, this is the only way to get a PDF |

The PDF viewer in the preview pane also has a Download PDF button in its top-right corner.

## Writing together

- Everyone's edits merge in real time without overwriting each other. See [Real-time collaboration](/engineering/collab).
- Compilation reads the latest copy on the server. When you click Compile, Thinkloft first waits (a few seconds at most) for your latest keystrokes to reach the server.
- Compiling only reads the document, so anyone who can view it can compile and see the PDF. Editing the source needs edit access.
- Agents can submit LaTeX edits as **change proposals**. A LaTeX proposal is split into hunks by **line**; you accept or reject each hunk and then merge. A hunk whose lines were changed by someone in the meantime counts as a conflict and is left alone. See [Change proposals, comments and version history](/guide/proposals).

## Common snags

**No Compile button, and Ctrl+S says "Changes are saved automatically · LaTeX compilation isn't enabled on the server."**
The deployer hasn't installed a compiler or has turned compilation off. You can only use the draft preview, and get a PDF through "Export PDF (print)". For a proper PDF, ask an admin to enable it, or download the project .zip and compile locally or on Overleaf.

**Status says "Compilation timed out" and the log ends with "研协：编译超过 90 秒被终止。第一次用到某些宏包时需要下载，可以稍后再试一次。" (compile killed after 90 s; the first use of some packages needs a download, try again later)**
Most likely a package (such as ctex Chinese fonts) is being used for the first time and the server is downloading it. Wait a bit and compile again; later runs use the cache and are much faster. If it times out every time, look for a looping macro or a huge image.

**"Compiling too often. Please wait a minute and try again." / "The compile service is busy. Please try again later."**
The first means this project hit its per-minute compile limit; the second means too many compiles are queued site-wide. Wait a moment, or turn off Auto-compile for now.

**"Not compiled: invalid project"**
The pre-compile check failed. Open the log to see why:
- source over 4 MB;
- images over 60 MB in total;
- "main.tex:12: 不能引用工程以外的文件（绝对路径或 ..）……" (can't reference files outside the project; add the file to the project and use a relative path).

**"N errors · No PDF generated"**
Open the issues panel and start with the **first** error. "Compilation stopped early (see the first error above)" is never the cause itself.

**Every citation is [?] and the status says "Missing .bib, citations show as [?]"**
The `.bib` named in `\bibliography{…}` isn't in the project. Click "+" on the file bar to create a `.bib` with that name and paste the entries, or use the library's Insert citation to write them into the project.

**"File xxx not found (check the file name, or add it to the project)"**
A file used by `\input` or `\includegraphics` isn't in the project, or its case doesn't match. Remember that compilation can't see files that are in the project folder but not on the file bar.

**"The image file is corrupted or in the wrong format (…). Try a different image."**
The compiler can't read the uploaded image. Re-upload it as a standard PNG/JPG/PDF.

**Chinese shows as boxes or you get font errors**
Use the "Chinese paper (ctexart)" template, or add `\usepackage{ctex}` to the preamble. Both compilers use the XeLaTeX engine and handle UTF-8 Chinese.

**"The PDF has expired. Please recompile."**
The server restarted or the cache evicted it. Click Compile to regenerate.

**Importing a zip says "No LaTeX main file found in the archive (a .tex containing \documentclass and \begin{document})."**
No `.tex` in the archive has both `\documentclass` and `\begin{document}`. Check whether you only packed chapter files.
