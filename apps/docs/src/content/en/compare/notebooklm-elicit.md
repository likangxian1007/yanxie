---
title: Thinkloft vs NotebookLM / Elicit
description: Literature tools stop at understanding papers; Thinkloft connects the library to experiments, writing and group meetings, shared by the whole lab. Sources, citations, collaboration and pricing, with Google and Elicit sources.
group: Literature and research assistants
order: 30
updated: 2026-11-25
---

## The short version

NotebookLM (renamed Gemini Notebook in July 2026) and Elicit are **literature and source research assistants**. The first answers questions over the sources you upload and generates study guides and Audio Overviews; the second searches a huge paper index, extracts data and runs systematic reviews. Thinkloft's library also imports, reads and answers with citations, but its focus is **connecting reading to the experiments, writing and meetings that follow, with one library shared by the whole lab**.

## Which to start with

:::cols
:::col Start with NotebookLM / Elicit if
- You want Audio Overviews, study guides or mind maps from a pile of sources (NotebookLM)
- You run large systematic reviews: screening and extracting from thousands of papers (Elicit Pro screens 5,000)
- One person reads and organizes, with no writing or division of work afterwards
- Your university already runs Google Workspace and you want to start with that account
:::
:::col Start with Thinkloft if
- Reading leads straight into writing: insert citations into the lab's LaTeX paper, draft the review in a shared doc
- The lab shares one library: team highlights and notes are maintained together, personal shelves are published when ready
- You need page-and-paragraph citations that jump back to the PDF
- English papers need a whole-PDF translation into Chinese with formulas and figures kept in place
- Literature is one step of the project, followed by experiment design, Notebook analysis and group meetings
:::
:::

## Side by side

| | NotebookLM (Gemini Notebook) | Elicit | Thinkloft library |
| --- | --- | --- | --- |
| Sources | Upload PDFs, web pages, YouTube, audio, Google Docs | Search 138 million papers; upload papers; import from Zotero | arXiv IDs, DOIs, PDF links or uploads (100 MB each); agents search OpenAlex, Semantic Scholar, Crossref and arXiv |
| Limits | 50 sources per notebook (free) up to 300 (AI Pro) | Usage and screening limits by plan | Bounded by server storage, not by plan |
| Citations | Inline citations to sources | Reports and tables cite sources | `citekey p.3 ¶2`; click to jump to the paragraph in the PDF |
| Translation | — | — | Selection translation; whole-PDF translation with layout preserved (bilingual or translation only) |
| Into writing | Study guides and briefings | Research reports | Insert citations into a LaTeX `.bib`; agents write review sections into shared docs |
| Collaboration | Share notebooks; advanced sharing for paid users | Real-time collaboration from the Scale plan | Team library shared by the project; highlights and notes maintained live |
| Audio Overviews / systematic-review screening | Audio Overviews | Systematic review workflow | Neither |

## Pricing

| | Price | Notes |
| --- | --- | --- |
| NotebookLM (Gemini Notebook) | Free; Google AI Pro $19.99/month | AI Pro allows up to 300 sources per notebook; available on most Workspace and Education accounts |
| Elicit Basic | Free | Limited Research Agent and report usage |
| Elicit Pro | $49 per user per month annually, $75 monthly | Screens 5,000 papers for systematic reviews |
| Elicit Scale | $229 per user per month annually, $375 monthly | Real-time collaboration, admin dashboard |
| Elicit Enterprise | Custom | Single-tenant deployment available |
| Thinkloft hosted | Credits by usage; 14,000 credits on sign-up (1 credit = $0.001) | Importing, reading and annotating are free; Q&A, selection translation and whole-PDF translation charge for model calls |
| Thinkloft self-hosted | Open source, free (Apache-2.0) | Pay your model provider directly |

## Scope of this comparison

- Paper parsing in Thinkloft depends on the parsing service (GROBID) the operator configures; when it is down, papers fall back to plain text per page and can still be read and translated. Whole-PDF translation requires the operator to enable the translation service.
- Thinkloft has no Audio Overviews and no screening workflow for thousands of papers.
- Competitor features and prices change fast. Sources below were checked on 2026-11-25; the official pages win.

## Public sources (checked 2026-11-25)

- NotebookLM renamed to Gemini Notebook: [Google blog](https://blog.google/innovation-and-ai/products/gemini-notebook/notebooklm-gemini-notebook/)
- Feature overview: [Gemini Notebook help](https://support.google.com/gemininotebook/answer/16164461?hl=en)
- Source limits, privacy and sharing: [Gemini Notebook plans and limits](https://support.google.com/gemininotebook/answer/16213268?hl=en), [Sharing notebooks](https://support.google.com/gemininotebook/answer/16322204?hl=en)
- Google AI Pro price: [Google AI subscriptions](https://gemini.google/al/subscriptions/?hl=en)
- Elicit features and pricing: [elicit.com/pricing](https://elicit.com/pricing)
- Thinkloft: [Library](/guide/library), [Paper reader](/guide/paper-reader), [PDF translation (engineering)](/engineering/pdf-translate)
