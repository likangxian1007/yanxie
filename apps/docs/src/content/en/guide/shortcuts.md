---
title: Shortcuts and command palette
description: Open the command palette with Ctrl/⌘ + K to search pages, threads, docs, research and members and jump straight there; switch between common pages with two-key combos starting with G; plus the shortcuts in the input box, the Inbox and the document editors.
group: "Collaboration"
order: 180
updated: 2026-11-24
---

Most things in Thinkloft can be done without touching the mouse. This page covers the most useful one first, the **command palette**, then lists every shortcut by context.

:::note About the mod key
On a Mac, every <kbd>Ctrl</kbd> below becomes <kbd>⌘</kbd>, and <kbd>Alt</kbd> is <kbd>⌥</kbd>. The **Search** button in the sidebar shows `Ctrl K` or `⌘ K` to its right depending on your system.
:::

## Command palette

![The command palette, opened with Ctrl K](shots/command-palette.webp)

### Opening and closing

- Press <kbd>Ctrl</kbd> + <kbd>K</kbd>. It works **even when focus is in an input box**, so you can call it up while typing.
- Or click the **Search** button at the top of the left sidebar.
- Press <kbd>Ctrl</kbd> + <kbd>K</kbd> again, or <kbd>Esc</kbd>, to close it.

### How to use it

:::steps
1. Press <kbd>Ctrl</kbd> + <kbd>K</kbd>. The palette opens with the cursor in the search box; the placeholder is "Search pages, threads, docs, research, members...".
2. Type keywords. You can type several words separated by spaces; a result is listed only if every word matches.
3. Use <kbd>↑</kbd> / <kbd>↓</kbd> to choose and press <kbd>Enter</kbd> to open.
:::

The bottom of the palette always shows these hints: <kbd>↑</kbd><kbd>↓</kbd> Select, <kbd>Enter</kbd> Open, and "G then T Back to Hub".

### What you can find

Results are shown in groups, in this order:

| Group | Contents | When it appears |
|---|---|---|
| Go to | The pages in the sidebar (Hub, My workspace, Inbox, Journals and Conferences, Threads, Docs…), Settings, Help center | Always |
| Actions | New personal session, Invite members, Switch to light / dark, New project, Sign out, Replay onboarding tour | Always |
| Settings | One entry per settings section, such as "Settings · Model" and "Settings · Notifications" | After you type a keyword |
| Threads | Project threads, with a status dot in front and tags after | With no input only the 6 most recent; after typing, matched by title |
| Docs | Full-text search results over documents, with a snippet | After you type a keyword |
| Research spaces / Research materials / Research findings | Records, materials and findings in research spaces | After you type a keyword |
| Skills, commands & MCP | Skills, custom commands, MCP servers and research Profiles | After you type a keyword |
| Members | Project members with role and email, at most 6 | After you type a keyword |
| My sessions | Your personal sessions in My workspace | Always |
| Switch project | The other projects you belong to | Always |

Some notes:

- **Settings entries have aliases.** For example, typing "斜杠" (slash) or "自定义指令" (custom commands) finds "Settings · Shortcuts"; typing "api key" or "推理强度" (reasoning effort) finds "Settings · Model"; typing "飞书" (Feishu) or "webhook" finds "Settings · Notifications".
- **Skills can be searched by invocation name.** Typing `/paper` finds `/paper-deep-read`. Each result's hint says where it comes from, such as "Built-in Skill · …" or "Project Skill · …". Choosing one opens the matching section in Settings. Built-in slash commands (such as `/stop`) aren't listed here; they're in the `/` menu of the input box. See [Slash commands, Skills and Profiles](/guide/slash-commands).
- **Choosing a member** opens **Settings → Members**, where you can see their role and change permissions.
- **Document search** waits about 0.2 seconds and sends the request only after you stop typing; meanwhile it shows "Searching docs...". At most the first 200 characters of the query are used.
- When nothing is found, it shows `No results for "…"`.

:::tip Useful even without typing
If you open the command palette and type nothing, the list shows the common jumps, actions and the 6 most recent threads, which makes it a handy quick-switch menu.
:::

## Global shortcuts

These work on any page:

| Keys | What it does |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Open the command palette |
| <kbd>G</kbd> then <kbd>T</kbd> | Back to the Hub |
| <kbd>G</kbd> then <kbd>I</kbd> | Open the Inbox |
| <kbd>G</kbd> then <kbd>W</kbd> | Open My workspace |
| <kbd>?</kbd> | Open the Help center |
| <kbd>Esc</kbd> | Close popovers, dialogs and tours |
| <kbd>Alt</kbd> + <kbd>B</kbd> | Open the **Send feedback** dialog; press again to close |

### How to press the G combos

Press <kbd>G</kbd> once and release it, then press the second key **within 1.2 seconds**. Don't hold them down together.

These combos (and <kbd>?</kbd>) **don't work** in the following cases, to avoid accidental triggers:

- focus is in an input, text area, dropdown or editable area, i.e. you're typing;
- <kbd>Ctrl</kbd>, <kbd>⌘</kbd> or <kbd>Alt</kbd> is held down at the same time;
- a dialog is open on the page (including the command palette itself).

<kbd>?</kbd> also doesn't fire while you're typing with an input method. To use these shortcuts from an input box, first press <kbd>Esc</kbd> or click a blank part of the page so focus leaves the input box.

## Chat input box

In the input boxes of the Hub, threads, personal sessions and side-panel threads:

| Keys | What it does |
|---|---|
| <kbd>Enter</kbd> | Send |
| <kbd>Shift</kbd> + <kbd>Enter</kbd> | New line |
| <kbd>/</kbd> at the start of the line | Open the slash command menu |

While the slash menu is open:

| Keys | What it does |
|---|---|
| <kbd>↑</kbd> / <kbd>↓</kbd> | Move up and down |
| <kbd>Enter</kbd> or <kbd>Tab</kbd> | Confirm |
| <kbd>Esc</kbd> | Close the menu; it won't open again until you change the input |

When you're typing with an input method and the candidate window is still open, <kbd>Enter</kbd> only confirms the candidate; it doesn't send the message or pick a menu item.

## Editing goals and to-dos

| Where | Keys | What it does |
|---|---|---|
| The goal bar above the input box, while rewriting the goal | <kbd>Ctrl</kbd> + <kbd>Enter</kbd> | Save |
| Same | <kbd>Esc</kbd> | Cancel the rewrite |
| A to-do's **Mark done** dialog | <kbd>Ctrl</kbd> + <kbd>Enter</kbd> | Submit the evidence of completion |

See [Goal, default model and muting the coordinator](/guide/goal-model-mute) and [Side panel](/guide/side-panel#to-dos).

## Inbox

With focus in the list:

| Keys | What it does |
|---|---|
| <kbd>↑</kbd> / <kbd>↓</kbd> | Previous / next item |
| <kbd>Home</kbd> / <kbd>End</kbd> | First / last item |
| <kbd>Enter</kbd> | Open the current item |
| <kbd>E</kbd> | Archive the current item (only under the **Pending** tab) |

See [Inbox and notifications](/guide/inbox).

## Side panel

| Where | Keys | What it does |
|---|---|---|
| Tab bar (Threads, To-dos, Activity, Usage) | <kbd>←</kbd> / <kbd>→</kbd> | Move to the adjacent tab, wrapping at both ends |
| Same | <kbd>Home</kbd> / <kbd>End</kbd> | First / last tab |
| **Show and reorder tabs** menu | <kbd>↑</kbd> / <kbd>↓</kbd> | Move focus up and down |
| Same | <kbd>Enter</kbd> or <kbd>Space</kbd> | Show / hide this tab |
| Same | <kbd>Alt</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | Move this tab up / down |
| When the side panel covers the content in a narrow window | <kbd>Esc</kbd> | Close the side panel |

## Rich-text documents

In the document editor:

| Keys | What it does |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | Bold |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> | Italic |
| <kbd>Ctrl</kbd> + <kbd>U</kbd> | Underline |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> | Strikethrough |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>H</kbd> | Highlight |
| <kbd>Ctrl</kbd> + <kbd>E</kbd> | Inline code |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>1</kbd> | Heading 1 (<kbd>2</kbd> and <kbd>3</kbd> likewise; <kbd>0</kbd> for body text) |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>8</kbd> | Bulleted list |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>7</kbd> | Numbered list |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>9</kbd> | Task list |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>B</kbd> | Quote |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>C</kbd> | Code block |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> | Comment on the selected text |
| <kbd>Ctrl</kbd> + <kbd>J</kbd> | Open the writing tools |
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> | Undo |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> | Redo |

## Sheets

| Keys | What it does |
|---|---|
| <kbd>F2</kbd> | Edit the current cell |
| <kbd>Enter</kbd> | Confirm and move down |
| <kbd>Tab</kbd> | Confirm and move right |
| <kbd>Esc</kbd> | Cancel editing |
| <kbd>Delete</kbd> | Clear the selected cells |
| <kbd>Ctrl</kbd> + arrow keys | Jump to the end of this row / column |

## LaTeX and slides

| Keys | What it does |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | LaTeX: `\textbf{}` bold |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> | LaTeX: `\textit{}` italic |
| <kbd>Ctrl</kbd> + <kbd>S</kbd> | LaTeX: compile now |
| <kbd>F5</kbd> | Slides: start the slideshow (or <kbd>Alt</kbd> + <kbd>Enter</kbd>) |

## Research spaces

On a research space's canvas page:

| Keys | What it does |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> | Undo the last action |
| <kbd>Enter</kbd> | Open the item when exactly one is selected |

## Feedback center

When viewing your ticket list in **Send feedback**:

| Keys | What it does |
|---|---|
| <kbd>/</kbd> | Focus the search box |
| <kbd>N</kbd> | Create a new feedback item |

## Viewing them in the app

Press <kbd>?</kbd>, or choose **Help center** in the command palette; the Help center has a shortcut cheat sheet. To go through the interface tour again, choose **Replay onboarding tour** in the command palette.

## Troubleshooting

**Pressing G then T does nothing?**
Most likely focus is still in an input box. Press <kbd>Esc</kbd> or click a blank part of the page first. Also, the two key presses must be within 1.2 seconds of each other.

**<kbd>Ctrl</kbd> + <kbd>K</kbd> opens the browser's search bar?**
Some browsers or extensions grab this combination. Clicking the **Search** button at the top of the sidebar also opens the command palette.

**A settings entry doesn't show up in the command palette?**
Settings entries, Skills and members appear only after you type a keyword. Try the Chinese or English name, such as "通知" or "notify".

**No Ctrl on a Mac?**
Every <kbd>Ctrl</kbd> on this page is <kbd>⌘</kbd> on a Mac, and <kbd>Alt</kbd> is <kbd>⌥</kbd>.

## Related pages

- [Slash commands, Skills and Profiles](/guide/slash-commands)
- [Inbox and notifications](/guide/inbox)
- [Side panel: threads, to-dos, activity and usage](/guide/side-panel)
