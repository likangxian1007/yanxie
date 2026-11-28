---
title: Write a literature review with citations
description: From importing papers to a review draft where every claim links back to the source: the library, page-cited Q&A, a related-work matrix, and a shared doc the lab edits together.
group: Literature and writing
order: 10
updated: 2026-11-25
---

## What this page solves

A proposal, the related-work section of a paper, or a survey for your advisor all need a review where every sentence has a source. This walkthrough puts the papers into the project library, has the agent answer only from those full texts, turns the findings into a comparison table, and writes it into a doc the whole lab can edit.

## Who it is for

- New members who need to map a field in two weeks
- Authors writing the related-work section
- Labs that want the advisor to comment right in the review doc

## Steps

:::steps
1. **Import papers into the team library**: in the sidebar open **Materials → Project library**, click **Import papers**, paste an arXiv ID, DOI or PDF link and choose "Add to this project". To read on your own first, keep the default "Save to my library" and publish later.
2. **Wait for "Ready"**: each paper goes through fetching, parsing and indexing. The list shows its citekey, for example `vaswani2017attention`.
3. **Ask with citations**: open a paper and use the Q&A panel. Citations look like `vaswani2017attention p.3 ¶2`; click one to jump to that paragraph. To compare papers, tick "Search the entire current library".
4. **Have an agent build the matrix**: back in the Hub, state the goal, scope and format, for example "Use /related-work-matrix to compare the 8 papers in the library on datasets, metrics and limits, and write it into section 2 of the 'Literature review' doc in the team space." The Coordinator opens a thread, and the agent searches the library for evidence.
5. **Review what it writes**: agent edits to existing docs arrive as **change proposals**. Go through each change, accept or reject, then merge.
6. **Cite in the paper**: tick papers in the library, click **Insert citation**, pick the lab's LaTeX paper. The BibTeX entries merge into `references.bib` and you get a `\cite{…}` to paste.
:::

![Project library: the team library tab with citekeys, page counts and parse status](shots/learn/library.webp)

![Paper reader: PDF on the left, structure, translation, Q&A, notes, highlights and BibTeX panels on the right](shots/learn/paper.webp)

## What you should see

- Every paper in the team library is "Ready" with a citekey.
- A review doc in the team space where each claim traces to a paper and page.

![A review draft in a shared doc: outline on the left, a method comparison table in the body](shots/learn/review-doc.webp)

- The doc's version history shows each merged proposal; roll back if needed.
- The LaTeX paper's `references.bib` contains these entries.

## FAQ

**A paper is stuck at "No PDF"?**
It is not open access; the metadata is saved. Download the PDF yourself and click **Upload PDF** on the reader page.

**Q&A says the paper is not parsed yet?**
Single-paper Q&A waits for parsing. Or select a passage in the PDF, click **Quote in Q&A**, then ask.

**The agent cited a paper that is not in the library?**
Say "use only papers in the project library; say so if nothing is found", and run `/citation-verify` to check each citation.

**Can I cite papers from my personal library directly?**
No. Insert citation only works from the project library; [publish the paper to the project](/guide/library-publish) first.

Related: [Library](/guide/library), [Paper reader](/guide/paper-reader), [Proposals, comments and history](/guide/proposals).
