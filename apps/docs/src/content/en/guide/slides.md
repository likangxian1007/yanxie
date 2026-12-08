---
title: Slides
description: "Free-layout slides that several people edit at once: thumbnails, text boxes/shapes/images/tables, themes, animations and transitions, presenting with speaker notes, PPTX/PDF/Markdown import and export, and AI generation"
group: Materials & Writing
order: 230
updated: 2026-11-30
---

Slides are one of the document types under "Docs". They work much like PowerPoint or Keynote: thumbnails on the left, the canvas in the middle, speaker notes below. Elements can be placed freely, and people in your group and agents can edit the same deck at the same time. Unlike a local PPT file, a deck lives in the project, so group meeting reports, threads and documents can reference it directly.

This page covers how to use slides. For how simultaneous edits are merged, see the engineering page [Real-time collaboration](/engineering/collab).

## Create or import

:::steps
1. **Open the document list**: in the left navigation, "Resources" area → expand the "Materials" group → **Docs**.
2. **Create**: click **Create** → **Slides**. You get one title slide whose title is the document name.
3. **Or start from a template**: click **Create** → **New from template...**. There are three slide templates:
   - **Blank slides**: start from the first slide;
   - **Group meeting report**: cover, progress, results, discussion, plan, Q&A;
   - **Paper presentation**: background, method, experiments, strengths and weaknesses, and takeaways.
4. **Or import a PPT**: import a `.pptx` file in the document list to create a new deck. In a deck that's already open you can also click **Import PPT** on the toolbar. For what is kept and what is lost, see "Importing PPTX" below.
:::

A template is just a piece of Markdown: each `## Heading` starts a slide. So the "Group meeting report" template becomes 6 slides: a cover ("Group meeting report: project name"), this week's progress, experiment results (with a "method / acc / loss" table), issues and discussion, next week's plan, and Q&A. The first slide has only a title and two lines of information, so by the rules it is laid out as a title slide; the rest are laid out as "Title and content".

When there are no slides yet, the middle of the canvas shows "No slides yet" with three buttons: **New slide**, **Import PPT** and **AI generate**.

## Editor layout

- **Main toolbar** (top row): **New slide** (drop-down to pick a layout), **Text box**, **Shape**, **Image**, **Table**, **Animations** (star icon), **Undo** / **Redo**, **AI generate**; on the right, zoom, **Import PPT**, **Export** and **Present**.
- **Format bar** (second row): with nothing selected it shows slide settings (layout, background, theme, aspect ratio), with the hint "Double-click a text box to edit, drag to move, Shift to multi-select" on the right. Once you select an element it shows that element's format options.
- **Thumbnail column** (left; becomes a strip along the top in narrow windows): slide numbers, thumbnails, and avatars of members viewing each slide. Slides with a transition or animations show a small star under the slide number.
- **Canvas** (middle): the current slide, set to "Fit" the window by default.
- **Speaker notes** (bottom): the script for the current slide, with "Slide 3 / 10" on the right.

With view-only permission, the toolbar has only zoom, export and present, and the notes area is read-only. You can use <kbd>PageUp</kbd> / <kbd>PageDown</kbd> to move between slides.

## Managing slides

| Action | How |
| --- | --- |
| Add | Pick a layout from **New slide** on the toolbar to insert after the current slide; or click **New slide** at the bottom of the thumbnail column to add one at the end |
| Duplicate | Right-click a thumbnail (or hover and click **⋯** in its top-right corner) → **Duplicate slide**; the copy goes right after the original |
| Reorder | Drag thumbnails. With the keyboard, select a thumbnail and use the arrow keys to switch slides |
| Delete | Right-click a thumbnail → **Delete slide**. "Deleted slide 3" pops up, and you can click **Undo** right there |
| Change layout | Right-click a thumbnail → an option under **Layout**, or pick one from the layout drop-down on the format bar |

There are 7 layouts: **Title slide**, **Title and content**, **Two columns**, **Section header**, **Title only**, **Image and text** and **Blank**. A layout only decides where the placeholders (title, subtitle, body box) go; once created they can be dragged or deleted freely. Empty placeholders show hints such as "Click to add title", which don't appear when presenting or exporting.

## Elements

| Element | How to insert | What you can do |
| --- | --- | --- |
| **Text box** | **Text box** on the toolbar | Font, font size, bold/italic/underline/strikethrough, text color, alignment, bullets, numbering, line spacing |
| **Shape** | **Shape** menu | 20 preset shapes (rectangle, rounded rectangle, ellipse, arrows, callouts, five-pointed star and more); you can type inside shapes too; fill, border color, line width, line style |
| **Line / arrow** | **Shape** menu → **Line** / **Arrow** | Drag the two endpoints; start and end styles (triangle arrow, open arrow, stealth arrow, dot, diamond) |
| **Image** | **Image** on the toolbar, or just paste an image | **Replace image**, fit mode (stretch / fit / fill and crop), **Crop** (by percentage on each side), image shape (rectangle / rounded / circle) |
| **Table** | **Table** menu, from 2 rows × 2 columns to 6 rows × 5 columns | **Rows & columns** (insert and delete rows and columns), **Header row**, cell shading |

### Selecting, moving and arranging

- Click to select; hold <kbd>Shift</kbd> and click to select several; drag on empty space to marquee-select.
- Drag to move an element; hold <kbd>Shift</kbd> to move only horizontally or vertically. Near the slide's center lines, its edges or other elements, it snaps and shows red guides; hold <kbd>Alt</kbd> to turn snapping off temporarily.
- Drag the handles on the corners and sides to resize; hold <kbd>Shift</kbd> to keep the proportions. Images always keep their proportions when you drag a corner. Drag the dot at the top to rotate; hold <kbd>Shift</kbd> to rotate in 15° steps.
- On the right of the format bar: **Arrange** (bring to front, bring forward and so on), **Align & distribute** (with one element selected, aligns to the slide; with three or more, distributes them evenly), **Group** / **Ungroup**, **Rotate 90°**, **Flip horizontal** / **Flip vertical**, and **Position** (set X, Y, width, height and rotation precisely in points).

### Editing text and tables

- Double-click a text box or shape to start editing, or select it and press <kbd>Enter</kbd> / <kbd>F2</kbd>; press <kbd>Esc</kbd> to stop editing.
- While editing, format bar settings apply only to the selected text. When the text box is selected but not being edited, settings apply to the whole box and clear inline settings of the same kind inside it.
- Double-click a table to edit its cells; <kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd> move between cells, <kbd>Esc</kbd> exits.
- Pasting plain text on the canvas creates a new text box, with the text parsed as Markdown; pasting an image inserts the image.

## Theme and slide settings

With nothing selected, the format bar shows slide settings:

| Option | Description |
| --- | --- |
| **Layout** | The current slide's layout |
| **Background** | The current slide's background color; choose "Use theme" to restore the default |
| **Background image** | Upload a PNG, JPG or WebP as the current slide's background |
| **Apply background to all** | Appears once the current slide has a background; applies the same background to every slide |
| **Theme** | Colors and fonts for the whole deck, 7 in total: Minimal, Academic blue, Dark, Warm, Fresh, Midnight (near-black with a cool accent, for launch-style decks) and Aurora (deep indigo with cyan and violet accents, made for gradient backgrounds) |
| **Aspect ratio** | 16:9 (960 × 540 pt) or 4:3 (720 × 540 pt) |
| **Transition** | The transition into the current slide, its direction and duration, and **Apply transition to all**; see "Animations and transitions" below |

Placeholder text color and font follow the theme and change automatically when you switch themes. Text where you've set a color or font by hand isn't affected. An imported PPT comes with a theme named "Import", with colors taken from the original file.

## Undo, redo and shortcuts

Each person has their own undo stack, covering the whole deck: typing in a text box and dragging on the canvas use the same undo stack. <kbd>Ctrl</kbd> + <kbd>Z</kbd> only undoes your own changes; changes by others and by agents aren't undone. Actions within 0.5 seconds of each other are merged into one step.

| Key | Action |
| --- | --- |
| <kbd>F5</kbd> or <kbd>Alt</kbd> + <kbd>Enter</kbd> | Present from the current slide |
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> | Undo |
| <kbd>Ctrl</kbd> + <kbd>Y</kbd> or <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> | Redo |
| <kbd>Ctrl</kbd> + <kbd>A</kbd> | Select all elements on the current slide |
| <kbd>Ctrl</kbd> + <kbd>D</kbd> | Duplicate the selected elements (offset by 12 pt) |
| <kbd>Ctrl</kbd> + <kbd>C</kbd> / <kbd>X</kbd> / <kbd>V</kbd> | Copy, cut and paste elements, including across slides and across decks |
| <kbd>Ctrl</kbd> + <kbd>G</kbd> / <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>G</kbd> | Group / ungroup |
| <kbd>Delete</kbd> or <kbd>Backspace</kbd> | Delete the selected elements |
| Arrow keys | Move the selected elements 1 pt; with <kbd>Shift</kbd>, 10 pt |
| <kbd>Enter</kbd> / <kbd>F2</kbd> | Edit the selected text box, shape or table |
| <kbd>Esc</kbd> | Stop editing; press again to clear the selection |
| <kbd>PageUp</kbd> / <kbd>PageDown</kbd> | Previous / next slide |
| <kbd>Ctrl</kbd> + <kbd>=</kbd> / <kbd>-</kbd> / <kbd>0</kbd> | Zoom in / zoom out / fit to window |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> / <kbd>I</kbd> / <kbd>U</kbd> | While editing text: bold / italic / underline |

On macOS, use <kbd>⌘</kbd> instead of <kbd>Ctrl</kbd>. When the cursor is in an input box, the notes area or a dialog, these keys go to that input, so <kbd>F5</kbd> won't start presenting. Click the canvas or a thumbnail first, then press the key.

## Presenting

Click **Present** on the right of the toolbar or press <kbd>F5</kbd> to present full screen from the current slide. If the browser doesn't allow full screen, the presentation fills the current window.

| Key | Action |
| --- | --- |
| <kbd>→</kbd> <kbd>↓</kbd> <kbd>Space</kbd> <kbd>Enter</kbd> <kbd>PageDown</kbd> | Next step: plays the next animation on this slide, or goes to the next slide once they've all played |
| <kbd>←</kbd> <kbd>↑</kbd> <kbd>Backspace</kbd> <kbd>PageUp</kbd> | Previous step: goes back one animation step, or to the previous slide when you're at the start of this one |
| <kbd>Home</kbd> / <kbd>End</kbd> | First slide / last slide |
| <kbd>N</kbd> | Show or hide speaker notes |
| <kbd>P</kbd> | Pause or resume the timer |
| <kbd>R</kbd> | Reset the timer |
| <kbd>Esc</kbd> | Exit the presentation |

Click the right three-quarters of the screen for the next step, and the left quarter to go back a step. The bottom row has the slide number, animation step dots, a progress bar, a **Notes** button and the timer. The timer starts as soon as the presentation begins, and can be paused, resumed or reset. When you exit, the editor stays on the last slide you viewed.

**Speaker notes**: write them in the notes area at the bottom of the editor. Notes are part of the deck's content: anyone who can open the deck can see them, and they are exported to PPTX along with the slides. Press <kbd>N</kbd> while presenting to float the notes at the bottom of the screen; if the audience is watching the same screen, they'll see them too. There's no separate presenter view window yet.

## Animations and transitions

Each slide can have one transition, and elements on it can have entrance, emphasis and exit animations. They play when you present in Thinkloft, and they still play in PowerPoint after you export to PPTX.

### Animating elements

:::steps
1. **Open the animation panel**: click **Animations** (star icon) on the main toolbar. The panel opens to the right of the canvas, or below it on a phone. While it's open, each animated element shows the click it plays on in its top-left corner.
2. **Select elements and pick an effect**: select one or more elements on the canvas, choose **Entrance**, **Emphasis** or **Exit** under **Add animation**, then click an effect. Elements selected together play together on the same click.
3. **Set the order**: **Animation order** is the order they play in when presenting. The number in front is the click it plays on; `0` means it plays automatically when the slide opens. Use move up / move down to reorder and the trash icon to delete.
4. **Adjust settings**: click an entry and change, under **Animation settings**, the effect, **Start** (On click / With previous / After previous), **Direction** (only for fly in, fly out and wipe), **Duration** and **Delay**. Text boxes and shapes can turn on **Play by paragraph** so each paragraph appears on its own.
5. **Preview**: click **Preview** at the top right of the panel to present from the current slide.
:::

| Type | Effects |
| --- | --- |
| Entrance | Appear, Fade, Rise, Fly in, Zoom, Pop, Wipe, Blur in, Drop, Spin in |
| Emphasis | Pulse, Grow, Wobble, Spin, Flash; the element returns to normal afterwards |
| Exit | Fade out, Sink, Fly out, Zoom out, Wipe, Blur out |

To skip adding them one by one, use **Quick animations** at the bottom of the panel. Pick **This slide** or **All slides**, then pick a look; it sets the transition and entrances together:

- **Keynote**: depth transition, the title focuses in from a blur, body text rises one paragraph per click.
- **Academic**: push transition, body text fades in one paragraph per click, no blur.
- **Data reveal**: soft wipe, charts and body text are revealed left to right on click.
- **Minimal**: gentle fade; when the slide opens, every element appears in turn, 0.08 seconds apart.
- **Clear animations**: removes the animations (the transition stays).

Every effect is tuned to stay restrained: short moves, no scaling up from zero, no bounce, one easing family.

Quick animations replace the existing ones; when applied to all slides, the message has an **Undo** button. A slide can have at most 60 animations.

### Slide transitions

With nothing selected, the slide settings on the format bar include transition options:

- **Transition**: None, Fade, Push, Wipe, Cover, Zoom, Flip, Blur, Morph. A transition belongs to the slide it leads into: set it on slide 3 and it plays when you go from slide 2 to slide 3.
- **Direction**: Push, Wipe, Cover and Flip can go from right, from left, from bottom or from top.
- **Duration**: 0.4, 0.7, 1 or 1.5 seconds.
- **Apply transition to all**: applies the current slide's transition to every slide; the message has an **Undo** button.

Going back plays the transition in reverse. Slides without a transition get a short fade when presenting.

**Morph** slides the "same" element from its old position, size and angle to its new one, while everything else fades, much like PowerPoint's Morph or Keynote's Magic Move. Thinkloft pairs elements in this order:

1. The same name, starting with `!!` (PowerPoint's Morph naming convention; imported PPTs may carry it);
2. The same element: a duplicated slide's elements correspond one-to-one with the original's;
3. The same image;
4. Text boxes or shapes of the same type with exactly the same text (ignoring whitespace).

The easiest way:

:::steps
1. **Duplicate the slide**: right-click the thumbnail → **Duplicate slide**.
2. **Change the layout on the copy**: move, resize and rotate elements, for example move the title to the top or enlarge an image.
3. **Give the copy Morph**: select the copy and set its transition to **Morph**; the default is 1 second.
:::

Elements that haven't entered yet (an entrance animation that hasn't played) or have already exited aren't paired.

### Presenting with animations

- Next step (<kbd>→</kbd>, <kbd>Space</kbd>, clicking the right of the screen) first plays this slide's remaining animations, one click per step; it moves to the next slide only once they've all played. Animations set to "With previous" or "After previous" follow the one before them automatically; if the first animation isn't "On click", it plays as soon as the slide opens.
- Previous step (<kbd>←</kbd>, clicking the left of the screen) doesn't play anything; it jumps straight to how the previous step looked. Going back to the previous slide shows it with all its animations played.
- The dots next to the slide number are this slide's click steps, lit once played; they're hidden when there are more than 12.
- Pressing a key while an animation or transition is still playing finishes the current step at once, then handles the key.
- If someone edits the current slide while you present, it is redrawn at the current step without replaying.
- With the system's "reduce motion" setting on, animations and transitions become fades of at most 0.2 seconds, and Morph becomes a fade too.

### Exporting to PPTX

Exporting to PPTX carries transitions, animations (including by-paragraph builds) and gradients, with the same click order and timing as presenting in Thinkloft:

| In Thinkloft | In PowerPoint |
| --- | --- |
| Fade, Push, Wipe, Cover, Zoom, Flip | The matching transition |
| Blur transition | Fade (PowerPoint has no equivalent) |
| Morph | Morph. Paired elements are renamed `!!m0`, `!!m1`… on export, which PowerPoint uses to pair them |
| Entrance, emphasis and exit animations | The matching PowerPoint animation; where there's no exact match the closest one is used, for example Blur in and Blur out become Fade and Fade out |
| Gradient backgrounds, gradient fills on text boxes and shapes | Gradients |

:::note In WPS, Keynote and older PowerPoint
Every transition also carries a fallback in the older format. Apps that don't recognize the newer transition play the fallback: Morph, Flip and Blur become a fade, and the duration is rounded to fast, medium or slow (0.5, 0.75 or 1 second). Morph needs a PowerPoint that supports it (Microsoft 365 or PowerPoint 2019 and later). Element animations use PowerPoint's standard animation format, which other apps support to varying degrees. Run through the deck in whichever app you'll present with.
:::

PDF and Markdown exports don't include transitions or animations. Importing a PPTX doesn't bring in its animations or transitions either.

### Writing motion in Markdown

When an agent creates or rewrites slides it writes Markdown, and transitions and animations are expressed as a few directives. Thinkloft's server and web app parse them with the same rules, so the result is identical. Front-matter at the top sets defaults for the whole deck; a `<!-- directive: value -->` comment overrides them on one slide:

```md
---
theme: midnight
transition: fade
build: rise
---

# Reweighting for long-tail classification

Group meeting report

---

# Reweighting for long-tail classification
<!-- transition: morph -->

- Tail classes have too few samples
- Existing methods trade away head accuracy
- Ours: reweight by effective number of samples

---

## Three sets of results
<!-- transition: push left 0.8s -->
<!-- build: none -->
<!-- enter: fade -->
<!-- bg: linear-gradient(135deg, #0B1024, #312E81) -->

| Method | Tail acc | Overall acc |
| --- | --- | --- |
| Baseline | 41.3 | 71.2 |
| Ours | 52.6 | 74.8 |
```

Slide 2's title has the same text as the cover, so with Morph the title glides from the middle of the cover to the top; the body rises one bullet per click. Slide 3 pushes in from the right, doesn't build, fades the title and table in automatically, and has a gradient background.

| Directive | What it does | Values |
| --- | --- | --- |
| `theme` | Theme for the whole deck, in the front-matter at the top | `simple`, `academic`, `dark`, `warm`, `green`, `midnight`, `aurora` |
| `transition` | Transition into the slide | `none`, `fade`, `push`, `wipe`, `cover`, `zoom`, `flip`, `blur`, `morph`, optionally with a direction `left` / `right` / `up` / `down` and a duration, e.g. `push left 0.8s`; Morph is at least 0.8 seconds |
| `build` | Body text appears one paragraph per click (tables and images as a whole) | `appear`, `fade`, `rise`, `fly`, `zoom`, `pop`, `wipe`, `blur`, `drop`, `spin-in`; `fly` can take a direction; `none` turns it off |
| `enter` | Other elements (title and so on) appear automatically one after another when the slide opens | Same as `build` |
| `bg` | Background; in the front-matter it applies only to the first slide | `#0B1020`, `linear-gradient(135deg, #0B1020, #4338CA)` or an image URL; `none` restores the default |

### Having AI build an animated deck

Just tell an agent in the coordinator or a thread, for example:

> Use /project-showcase-deck to make an animated group meeting report for this project

The agent creates a slides document, writes the theme, transitions and animations with the directives above, and links it in its reply. Open it and keep tuning in the animation panel. Unlike **AI generate** on the toolbar, the agent reads project memory and relevant documents as needed, so the numbers come from your project's materials.

When an agent reads a deck, each slide's transition and animations appear as comments such as `<!-- transition: … -->`. Animations you set in the editor that can't be summed up as `build` / `enter` show as `<!-- anims: N -->`; if the agent replaces that slide wholesale, they're lost.

The skill library has 6 skills for animated decks. Type `/` and the name at the start of the input box to use one (see [Slash commands, Skills and Profiles](/guide/slash-commands)):

| Skill | Use |
| --- | --- |
| `/motion-deck` | Motion principles: one consistent transition and build rhythm, restraint rules, rehearsal and a PPTX export check |
| `/project-showcase-deck` | Project showcase: reads this project's memory, documents and research records as needed, outlines first, then builds an animated report with sourced numbers |
| `/morph-storytelling` | Morph storytelling: sequences such as moving titles, zooming into a detail, before/after and timelines |
| `/keynote-launch-deck` | Launch style: dark, big type, one line or one big number per slide, for project introductions and demo openers |
| `/data-reveal-deck` | Progressive data reveal: conclusion-first titles, with tables and figures appearing step by step in spoken order |
| `/premium-motion` | Premium, restrained motion: principles, concrete parameters, picking one of the four looks, pre-delivery checks |

## Export

The **Export** menu on the right of the toolbar:

| Option | Description |
| --- | --- |
| **Export PPTX** | Generates a `.pptx` in the browser, named after the document title |
| **Export PDF (print)** | Opens the browser's print dialog; choose "Save as PDF". Each slide takes one sheet of paper, the paper size equals the slide size (13.33 × 7.5 inches for 16:9), and notes aren't included |
| **Export Markdown** | Each slide is written as `## Title` plus body text; notes are written as lines starting with `> ` |

### What PPTX keeps

Exporting to PPTX keeps: slide size; element position, size, rotation and flip; text font, font size, color, bold and italic, underline, strikethrough, highlight color, links, alignment, bullets and numbering, line spacing, vertical text and "shrink text on overflow"; fill and border of preset shapes (solid / dashed / dotted); lines and their end arrows; images (as cropped) and circular images; tables (including merged cells, cell shading and header rows); background colors, gradient backgrounds and background images; gradient fills on text boxes and shapes; speaker notes; and slide transitions and element animations (see "Exporting to PPTX" above). The theme's heading font and body font are written into the PPTX theme.

What changes or is lost:

- If adding transitions, animations and gradients fails, the export falls back to a basic PPTX without them, and gradients use only their first color.
- Non-preset shapes (custom paths) brought in by an import are exported as rectangles.
- Rounded-corner images are exported as square-cornered images.
- Groups aren't written to the PPTX; the elements become independent.
- Images that can't be read (for example, because the file was deleted) are skipped.

### What Markdown keeps

Markdown keeps only the text structure: each slide's title, the text in text boxes (lists, bold, italic, links and so on), tables, image links and notes. Element positions, colors, fonts, shapes, lines, transitions and animations aren't kept. The left and right columns of a two-column slide are joined into one body; title slides and section header slides get a `<!-- layout: … -->` line when needed to remember the layout. If you import this Markdown again or hand it to the AI, it is laid back out as slides by the same rules.

## Importing PPTX

:::steps
1. **Click "Import PPT"** and choose a `.pptx` file. "Importing PPT…" shows at the bottom.
2. **Check the result**: on success you see "Imported 12 slides"; if some content didn't come in, the message lists the reasons.
3. **Undo if you're not happy**: the message has an **Undo** button that reverts the whole import in one step.
:::

Where the import goes depends on the current deck:

- **An empty deck** (no slides, or only the title slide that came with a new deck): the whole deck is replaced, using the PPT's own slide size and colors.
- **A deck with content**: the slides are appended at the end. If the PPT's slide size differs from the current one, element positions and sizes are scaled separately by width and height. For example, importing a 4:3 PPT into a 16:9 deck stretches the content horizontally, with font sizes unchanged.

**Kept**: slide size; element position, size, rotation and flip; rich text (font, font size, color, bold/italic/underline, alignment, line spacing, bullets and numbering); preset shapes (unrecognized shapes are drawn from their original paths); lines and arrows; images (including cropping), circular and rounded images; tables (including merged cells); solid, gradient and image backgrounds; decorative elements from masters and layouts (logos, color bars and so on, copied onto every slide as ordinary elements); speaker notes; groups; and text auto-shrink settings.

**Changed or lost**:

- Charts become data tables, with the message "Charts were converted to data tables".
- Video and audio aren't imported, with the message "Video and audio weren't imported".
- Images over 20 MB each aren't imported, with the message "Some images exceed 20 MB and weren't imported"; images that fail to upload give "Some images failed to upload and weren't imported".
- Equations: if the PPT has an image of the equation, it's imported as that image; otherwise as `$…$` text.
- Pattern fills become their foreground color.
- PowerPoint-specific effects such as animations, transitions and hyperlink actions aren't imported, and there's no message about them.
- Every slide's layout is recorded as "Blank"; text boxes named Title, 标题, Subtitle, 副标题 and the like in the PPT are still recognized as title and subtitle, and slide titles in thumbnails and the outline come from them.
- The first row of a table isn't automatically set as a header row.

## Generating slides with AI

Click **AI generate** on the toolbar to open the "Generate slides with AI" dialog.

:::steps
1. **Write the topic and key points**: for example, "Introduce our reweighting method for long-tail classification: motivation, method, three sets of experimental results and limitations". You can also click **Write a group meeting report from project context** to fill in a preset request.
2. **Choose the number of slides** (optional): "Slides: auto", or about 5 / 8 / 10 / 12 / 15 slides. If you don't choose, the AI writes 6–10 slides by default.
3. **Generate**: click **Generate** or press <kbd>Ctrl</kbd> + <kbd>Enter</kbd>. Slides appear one by one in the preview, showing "Writing slide 3"; you can click **Stop** at any time.
4. **Put them in the deck**: if the deck is empty, click **Insert N slides**; if it has content, choose **Append to end** or **Replace all**. If you're not happy, click **Regenerate**. After inserting, the message has an **Undo** button.
:::

The AI writes in a fixed format: the first slide is a cover (a title plus one subtitle line); each other slide has 3–5 bullet points, each no longer than 25 characters, and speaker notes go in each slide's notes area. If the body is too long the font size shrinks (to a minimum of 14 pt); if it still doesn't fit, a "(cont.)" slide is split off. Markdown tables become table elements, and tables with more than 12 data rows are split across slides with the header repeated.

:::warning What context the AI reads
The preset text for "Write a group meeting report from project context" mentions "recent threads, research materials, and documents", but the AI actually receives only **this deck's title and existing content** (converted to Markdown, the last roughly 12000 characters). It doesn't read threads, research spaces or other documents. To write a report based on project progress, paste the key points and numbers into the request first; or use [Group meeting reports](/guide/reports) to generate a report draft, then export it as Markdown and paste that to the AI. The AI won't make up experimental numbers; where data is missing it writes "（待补充）" (to be added).
:::

### Polishing a single text box

Select a text box or shape that contains text, and the toolbar gains **AI polish**, with **Polish body** and **Shorten body**. After reviewing the preview, click **Replace body** to write it in, or **Discard**. Replacing rewrites the whole text box from Markdown: fonts and colors you set individually in the box are lost, while lists and bold are kept.

Polish and shorten can run on a local model (the interface shows a green "Local model" badge); generating a whole deck uses the cloud. Before any cloud call, a local privacy pre-scan runs and redacts sensitive content. For routing and costs, see [AI in documents and local models](/guide/doc-ai).

## Editing with others

::diagram[crdt]

- Everyone's changes merge in real time without overwriting each other. For how this works, see [Real-time collaboration](/engineering/collab).
- The bottom-right corner of a thumbnail shows avatars of members viewing that slide, up to 3.
- Elements selected by others have a colored outline with their name; when someone types in a text box you can see their cursor. Agent cursors look different from members' cursors.
- When two people type in the same text box at once, the text is merged. Dragging and resizing are written only when the mouse is released, so others don't see intermediate positions while you drag.
- Slides that others add, delete or reorder appear or disappear in the thumbnails with an animation.
- In a rich-text document, type `/` and choose **Embed slides** to page through a deck inside the document.

### How agents edit slides

Before editing slides, an agent must first claim the whole document: a shared claim to append slides, an exclusive claim to replace the whole deck. Unlike rich text, sheets and LaTeX, **slides don't support change proposals**: an agent's edits are written straight into the deck, without first producing change blocks for review. An agent can write at most 100 slides at a time, including the theme, transitions and animations; see "Writing motion in Markdown" above. To get back to an earlier state, roll back in version history; see [Change proposals, comments and version history](/guide/proposals).

## Limits and values

| Item | Value |
| --- | --- |
| Default slide size | 960 × 540 pt (16:9); 4:3 is 720 × 540 pt |
| Inserted images | PNG, JPG, GIF, WebP, up to 20 MB each |
| Background images | PNG, JPG, WebP, up to 20 MB each |
| Importing `.pptx` from the document list | Up to 50 MB; legacy `.ppt` isn't supported |
| Single image inside a PPT | Up to 20 MB; larger ones are skipped |
| Preset sizes for inserted tables | 2 rows × 2 columns to 6 rows × 5 columns; rows and columns can be added later |
| Font size drop-down | 10–96 pt; other sizes in the text are kept |
| Line spacing | 1, 1.2, 1.5, 2, 2.5, 3 |
| Zoom shortcuts | 25%–200%, in steps |
| Arrow-key nudge | 1 pt; 10 pt with Shift |
| Undo merging | Consecutive actions within 0.5 seconds count as one step |
| Animations per slide | Up to 60 |
| Animation duration / delay options | 0.3–2 seconds / 0–5 seconds |
| Transition duration options | 0.4, 0.7, 1, 1.5 seconds; Morph defaults to 1 second |
| Step dots at the bottom when presenting | Shown for up to 12 per slide |
| With reduce motion on | Animations and transitions last at most 0.2 seconds |
| AI slide count options | Auto, or about 5 / 8 / 10 / 12 / 15 slides |
| Existing content the AI reads | The last roughly 12000 characters |
| Minimum font size for auto layout | 14 pt for body text |
| Max data rows per slide for tables (AI / Markdown generation) | 12 rows; extra rows are split onto new slides |
| Wait for images to load when exporting PDF | Up to 8 seconds |

## Common problems

**Pressing F5 refreshed the page instead of starting the presentation**
Focus wasn't in the slide editor (for example, you had just clicked the browser address bar or another part of the page), so the browser got the key. Click the canvas or a thumbnail first and press again, or just click **Present**. <kbd>F5</kbd> also won't start presenting while the cursor is in the notes area or a text box; press <kbd>Esc</kbd> first.

**"Legacy .ppt files aren't supported. Save as .pptx in Office first, then upload."**
You uploaded a `.ppt` in the document list. Thinkloft only reads `.pptx`. In PowerPoint or WPS, "Save as" `.pptx` and upload again.

**"File is too large (63.2 MB). PowerPoint presentation files can be up to 50.0 MB."**
The PPT is over 50 MB, usually because of videos or large images. Compress the images and remove the videos in PowerPoint, then import again; videos aren't imported anyway.

**"Couldn't import this PPT" / "Make sure it's a .pptx file and try again"**
The file is corrupted, password-protected, or just has a renamed extension. Open it in PowerPoint and save it again as `.pptx`. When importing from the document list the message is "Couldn't read this PPT file. Make sure it's in .pptx format (save legacy .ppt files as .pptx first).", and an empty file gives "This PPT has no slides".

**The layout got stretched or squashed horizontally after import**
You appended a PPT with a different aspect ratio to a deck that already had content, so elements were scaled separately by width and height. Undo first, change **Aspect ratio** to match the PPT, then import again; or create a new blank deck so the import replaces the whole thing.

**Fonts look different after import**
If your computer doesn't have a font the PPT uses, the browser shows a fallback font; exporting to PPTX still writes the original font name. To make them consistent, select the text box and change the font on the format bar.

**"Image wasn't uploaded" / "Files can't exceed 20 MB" / "Only PNG, JPG, GIF, and WebP images are supported"**
The image is too large or in the wrong format (for example HEIC, TIFF or SVG). Convert it to PNG or JPG first, then insert it. Background images don't accept GIF.

**"Export failed" / "Something went wrong generating the PPTX. You can export as PDF or Markdown for now and try again later."**
An error occurred while generating the PPTX, most likely because an image couldn't be read. Use PDF or Markdown in the meantime; try again later, or replace the suspect image.

**An AI-generated group meeting report is full of "（待补充）" (to be added)**
The AI can only see the deck's existing content, not threads or experiment data, so it won't make up numbers. Paste this period's progress and key results into the request and generate again; see "What context the AI reads" above.

**"AI is temporarily unavailable. Please try again later." / "The network dropped before the AI finished. You can try again."**
The model service is temporarily unavailable or the network dropped. Slides already written in the preview can be inserted first; then click **Regenerate**.

**Pressing → while presenting doesn't change the slide**
This slide still has animations to play; each press plays one step, and the slide changes once they're done. The dots next to the slide number show how many steps are left. For animations that don't need their own click, set Start to "With previous" or "After previous" in the animation panel.

**With Morph, elements fade instead of gliding**
The elements on the two slides weren't paired. The most reliable way is to duplicate the slide first and then move things on the copy; text must match exactly, and images must be the same image. Elements that haven't entered yet (an entrance animation that hasn't played) aren't paired either.

**In WPS or Keynote, Morph in the exported PPTX became a fade**
Those apps don't support Morph and play the fallback. Present in a PowerPoint that supports Morph, or switch the key Morph slides to a common transition such as Push or Fade.

**The exported PPTX has no animations, and gradients became solid colors**
Adding transitions, animations and gradients failed, so the export fell back to a basic PPTX. Export again; if it still happens, clear animations slide by slide to find the one causing it.

**My animations disappeared after an agent edited the slides**
The agent replaced the whole slide. `<!-- anims: N -->` in what the agent reads means that slide has N custom animations it can't write back. Ask the agent to append slides only, or re-add the animations in the panel afterwards; you can also roll back in version history.

**An agent edited the slides, but "View changes" didn't appear**
This is expected: slides don't go through change proposals, and agents write directly. Your <kbd>Ctrl</kbd> + <kbd>Z</kbd> only undoes your own actions and can't undo the agent's edits. If something went wrong, open version history and roll back to the version before the change.
