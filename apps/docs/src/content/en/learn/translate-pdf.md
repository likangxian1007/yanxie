---
title: Translate an English paper with the layout preserved
description: Translate a whole PDF into Chinese with formulas, figures and layout intact and download a bilingual version; or translate just a selection, or ask questions about an English paper in Chinese.
group: Literature and writing
order: 50
updated: 2026-11-25
---

## What this page solves

Pasting a 30-page paper into a translation site loses where the formulas and figures go. Thinkloft's "Translate PDF" turns the whole paper into Chinese with the original layout and produces a bilingual or translation-only PDF. To understand one sentence, use selection translation.

## Who it is for

- Junior students starting to read English literature
- Anyone deciding whether a paper is worth a close read
- Labs where some people want Chinese and others want the original side by side

## Steps

:::steps
1. **Open a paper**: open a parsed paper from the library.
2. **Click "Translate PDF"**: on the second row of the header. It does not appear if the server has no PDF translation service.
3. **Choose pages and output**: leave the page range empty for the whole paper or write `1-4,7`; choose "Bilingual side by side" or "Translation only".
4. **Decide on "Local only"**: by default a local model goes first and the whole paper falls back to the cloud if it fails; "Local only" disables that fallback.
5. **Download**: click **Download bilingual** or **Download translation**, or preview in the dialog. A badge says whether this run was local, cloud, or cloud after a local failure.
6. **Translate one sentence**: select text in the PDF, click **View translation**, choose the target language and click **Translate**. Up to 4,000 characters at a time.
:::

![Paper reader: header actions and a Translation tab in the right panel](shots/learn/paper.webp)

## What you should see

- A Chinese PDF with the same layout as the original, formulas and figures in place.
- Translating the same PDF, pages and output again reuses the cache.

## FAQ

**No "Translate PDF" button?**
The operator has not enabled the PDF translation service. Selection translation still works.

**Can scanned PDFs be translated?**
Pages without a text layer cannot be selected; you will be told the page may be a scanned image.

**What does translation cost?**
Selection and PDF translation call models and charge whoever starts them; PDF translation prefers a local model. Calls in your personal library only use your own credits.

**Can I ask about an English paper in Chinese?**
Yes. Ask in Chinese in the Q&A panel; answers cite page and paragraph.

Related: [Paper reader](/guide/paper-reader), [PDF translation (engineering)](/engineering/pdf-translate).
