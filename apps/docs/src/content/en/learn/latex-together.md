---
title: Co-write a LaTeX paper
description: Import an Overleaf project, write at the same time, compile on the server, fix build errors with AI, insert citations from the library, and review agent edits line by line before merging.
group: Literature and writing
order: 30
updated: 2026-11-25
---

## What this page solves

A month before the deadline, several people edit one paper: one writes the method, one fills in the result tables, one rewrites the introduction, the advisor comments section by section. A Thinkloft LaTeX paper lives inside the project with source on the left and preview on the right; everyone's edits merge in real time, citations come straight from the project library, and agent edits arrive as line-level proposals you decide on.

## Who it is for

- Labs co-writing a conference or journal paper
- Students writing a Chinese thesis that needs XeLaTeX
- Anyone moving an Overleaf project into the lab and wiring it to the library

## Steps

:::steps
1. **Create or import**: open **Materials → Docs**, click New and choose **LaTeX paper**, or start from "Academic paper (article)" or "Chinese paper (ctexart)". For an existing Overleaf or arXiv source, import the `.zip`; Thinkloft finds the main file.
2. **Split the work**: everyone opens the same paper; cursors and selections show names live. Views: Source, Split, Preview.
3. **Compile**: click **Compile** or press <kbd>Ctrl</kbd> + <kbd>S</kbd>. The server runs BibTeX and multiple passes so `\ref` and `\cite` resolve in one go. Auto-compile is on by default, about 2.5 seconds after you stop typing.
4. **Fix build errors**: the problems button opens the error list with plain-language explanations. Fixable items have **Fix with AI**; check the diff, then replace the lines.
5. **Insert citations**: tick papers in the project library, click **Insert citation**, pick this paper. Entries merge into `references.bib`; paste the `\cite{…}` you get.
6. **Let an agent edit a section**: in the Hub, say "tighten the experiment description in section 4, leave the tables alone". The edit arrives as a change proposal split by **line**; accept or reject each block, then merge.
:::

![LaTeX paper in split view: source on the left, draft preview on the right](shots/learn/latex.webp)

## What you should see

- The preview header shows the compile time and the PDF matches the source.
- The problems button says there are no problems.
- Version history shows each merge; roll back to any version when needed.
- **Export** downloads the project `.zip` for Overleaf or a local build.

## FAQ

**Do two people editing the same line conflict?**
They never overwrite each other; edits merge live. When an agent proposal merges, blocks that someone already changed count as conflicts and are left alone.

**Citations show as `[?]`?**
The `.bib` named in `\bibliography` is not in the project's file bar. Use Insert citation or create `references.bib`.

**The first compile timed out?**
Usually a package (such as ctex fonts) is being downloaded for the first time. Wait and compile again.

**No Compile button?**
The operator has not enabled compilation. Use the draft preview, or export and build locally.

Related: [LaTeX](/guide/latex), [Library](/guide/library), [Proposals, comments and history](/guide/proposals).
