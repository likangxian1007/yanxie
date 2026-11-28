---
title: Troubleshooting
description: Look up the error or symptom you see in the interface. Each entry gives the cause and what to do, covering sign-in and invites, agent stops and model errors, credits, context, standing rules, uploads, document sync, LaTeX, notebooks, phone and language.
group: FAQ
order: 20
updated: 2026-11-25
---

This page is arranged as **what you see → why → what to do**. Quoted text is the exact wording in the interface, so you can search the page (<kbd>Ctrl</kbd>+<kbd>F</kbd>) for the sentence in front of you. A few server messages don't have an English translation yet and appear in Chinese even in the English interface; for those we show the Chinese original with a translation in brackets.

Try these three things first. They fix most problems:

:::steps
1. **Read the message carefully**: it usually states the cause and the next step. "Insufficient credits. Please top up first", for example, comes with a "Top up" button.
2. **Click "Continue" or "Retry"**: when an agent stops or a page fails to load, the interface offers the matching button.
3. **Refresh the page**: if the live connection or sign-in looks wrong, one refresh usually helps. Copy any unsent draft first.
:::

## Accounts, sign-in and invites

| What you see | Why | What to do |
| --- | --- | --- |
| "Incorrect email or password." | Email or password mistyped | Check capitalization and input method; if you can't remember, click "Forgot password?" |
| "Too many sign-in attempts. Please try again in N min." | 5 wrong attempts within 15 minutes for the same email from the same network | Wait the stated time, or reset your password |
| "This email is already registered." | An account already exists for that email | Sign in; reset the password if you forgot it |
| "Password must be at least 8 characters (currently N)", "Password too simple: it can't be all digits. Add letters or symbols", "Password too simple: it can't be a single repeated character" | The password breaks the rules | At least 8 characters, not all digits or the same character |
| "Too many sign-ups. Please try again in N min." | More than 50 sign-ups from one network within an hour (can happen when a lab creates accounts together) | Wait a while before signing up |
| No email after requesting a reset | It went to spam, or the address was mistyped | Check spam; confirm the address, then click "Try another email" |
| "Too many reset requests. Please try again in N min." | More than 3 requests for one email in 15 minutes, or more than 20 from one network | Wait the stated time; use the link in the newest email |
| "Link has expired", "This reset link is invalid or has expired" | The reset link is over 30 minutes old, was already used, or was replaced by a newer one | Click "Send a new reset email" and use the newest one |
| All my other devices were signed out after changing the password | Resetting a password signs out every device, by design | Sign in again on each device with the new password |
| "This invite can't be used" + "This invite link has expired." | Invite links are valid for 7 days | Ask the owner for a new invite |
| "This invite can't be used" + "This invite link has already been used." | A targeted invite (with an email) works once | Ask the owner for a new one, or for a general link without an email |
| "This invite can't be used" + "This invite was sent to a different email address." | A targeted invite only accepts the invited email | Sign out and register or sign in with the invited email, or ask the owner to resend to your address |
| "This invite can't be used" + "You've been removed from this project. Ask an admin for a new invite link." | You were removed from the project after the invite was created, so the old link no longer works | Ask the owner for a new link |
| "This invite can't be used" + "Invalid invite link." or "Project not found." | The link was copied incompletely, or the project was archived | Copy the full link again; check the project still exists |
| "The project does not exist or you are not a member." | You aren't in this project (non-members always see this, so the project's existence isn't revealed) | Ask the owner to invite you |
| "Your role doesn't have edit permission.", "Your role doesn't have manage permission." | You're a guest or member and the action needs a higher role | Ask the owner to change your role under Settings → Members; see [Members, roles and invites](/guide/members) |
| "Your session has expired and live updates have stopped. Refresh the page to sign in again." | The 30-day sign-in expired, or the password was changed elsewhere | Refresh and sign in; copy any unsent draft first |

The full reset and invite flows are in [Common questions](/faq/common#accounts-sign-in-and-invites) and [Members, roles and invites](/guide/members).

## The agent stopped or isn't responding

| What you see | Why | What to do |
| --- | --- | --- |
| "Sent, waiting for the Coordinator to pick it up…" doesn't change, and "Wake up" appears | The coordinator hasn't started 20 seconds after the message arrived | Click "Wake up"; if nothing happens, check back shortly |
| You spoke in Team discussion and no agent reacted | Team discussion is for people only and reaches no agent | Say it in the Hub or the thread; see [Team discussion](/guide/discussion) |
| A thread stays "Working" and the side panel shows "No progress for N min" | A running thread has had no model or tool activity for 10 minutes; it's probably stuck | Open the "Activity log" to see the step it's on; click "Stop agent", then reply "continue" |
| The activity log shows 「本轮用满了 24 步还没结束，自动续跑 1/2」 ("this turn used all 24 steps; auto-continuing 1/2") | A turn has at most 24 steps; when they run out it runs another turn, up to 2 times | Nothing to do; let it finish |
| "This is a big job (all 3 rounds in a row used their full step budget (24 steps each)), so it paused. …" | All 3 turns, 72 steps, ran out; it pauses for you. This isn't a failure | Check the progress checklist and outputs for what's done, then click "Continue"; split big requests in future |
| Banner "The agent stopped before finishing" | An error, or it ran out of steps | The banner shows where in the checklist it stopped; click "Continue" |
| Banner "Agent stopped" | Someone stopped this turn, and queued wake-ups were cancelled | Click "Continue" or reply with new instructions |
| "This turn ended without a reply" | The agent finished a turn without posting | Click "Retry" or reply |
| "This turn stopped on an error (a model API or tool error; details are in the reasoning). …" | A model API or tool failed | Expand the activity log to see why; click "Continue" to resume where it stopped. If it keeps failing, see the next section |
| The activity log shows 「服务重启，这一轮被打断；重启后自动接着做」 ("service restarted, turn interrupted; it resumes automatically") | The platform was updated or restarted | Nothing to do; it resumes after the restart |
| "Couldn't resume the agent" | That session no longer exists | Reply "continue" in the thread to wake it |
| After setting a Goal the agent stopped with the goal unfinished | One goal auto-continues at most 3 times; paused or blocked goals don't auto-continue | Check the goal bar's status and "Blocked: …" reason, add what's missing or click "Resume goal"; see [Goal, default model and muting the coordinator](/guide/goal-model-mute) |

Step and continuation numbers come from `apps/server/src/agents/runtime/turn.ts` (24 steps per turn, 2 auto-continuations, wrap-up reminder with 4 steps left) and `apps/server/src/agents/harness/index.ts` (goal auto-continues 3 times). The mechanism is in [Executing a turn (engineering)](/engineering/turn).

## Model and agent errors

| What you see | Why | What to do |
| --- | --- | --- |
| 「这一轮停下了：这个模型暂时不可用（平台的上游额度不足，已通知运维）。可以在输入框左下角换成 DeepSeek 继续。」 ("this turn stopped: the model is temporarily unavailable because the platform's upstream quota ran out; operations has been notified. Switch to DeepSeek at the bottom left of the input box to continue.") | The platform's quota with the model provider (such as OpenRouter) ran out and the upstream returned 402. **This is not your credits** | Switch to DeepSeek at the bottom left of the input box or with `/model`, then click "Continue" |
| An English error containing 429 or 503 after 「出错：」 ("error:") | Upstream rate limit or a temporary outage. The platform already retried 3 times (waiting 1, 2 and 4 seconds) | Wait a minute or two and click "Continue"; if it keeps happening, switch models |
| 「还没有配置模型密钥」 ("no model key configured yet") | The server has no platform model and the project has no usable provider | Ask the deployer to configure one, or ask the owner to connect a provider in Settings; see [Models and providers](/guide/models) |
| "No models available yet. Ask the owner to configure one in Settings." in the model menu | Same as above | Same as above |
| "Model "…" not found" | The name after `/model` is wrong | Type `/model` alone and pick from the list |
| "The current model doesn't support "…"" | This model has no such reasoning effort level | Use one of the options listed, or type `/effort` and pick from the list |
| "Guests can't change the model" | Guests are view-only | Ask the owner to change your role |
| The agent says it can't see the curves or colors in an image | The production server has no vision model; image reading is OCR only | Send the data behind the figure (CSV, a table) or a written description |

Retry rules are in `apps/server/src/agents/llm/complete.ts`: 408, 409, 429, 500, 502, 503 and 504 are retried, with at most 4 attempts, waiting 1, 2 and 4 seconds between them; other errors aren't retried.

## Credits and top-up

| What you see | Why | What to do |
| --- | --- | --- |
| "Insufficient credits. Please top up first" with "Top up" | The wallet to be charged (team credits or your personal credits) is at or below 0 | Click "Top up", or ask the owner to move credits to the team; then go back to the thread and click "Continue" |
| A "Top up" link next to an error in the activity log | Same as above; the agent's turn stopped for lack of credits | Same as above |
| The team still has credits but my personal credits were charged | You reached the monthly team cap the owner set for you; or this is a personal session or personal library (personal credits only) | Ask the owner to raise your cap; personal sessions always use personal credits |
| The balance is negative | The platform only checks the balance is above 0 before a call; the last call can go slightly negative | Topping up evens it out |
| "Not enough personal credits to move that many" | You tried to move more to the team than your personal balance | Move less |
| "Online top-up is not available yet", or no top-up option | The deployer hasn't enabled online top-up | Contact the deployer or an admin |
| Polishing in the document AI didn't cost anything | Tasks handled by the local model are free (the result has a green "Local model" badge) | That's expected |

The charging order and formula are in [Credits, top-up and usage](/guide/billing) and [Billing and the credit ledger (engineering)](/engineering/billing).

## Context and compaction

| What you see | Why | What to do |
| --- | --- | --- |
| The ring next to the input box turns yellow | Context is at 70% | Nothing needed; to save credits, open the ring and click "Compact now" |
| The ring turns red with "Almost full: earlier conversation will be compacted into a summary before the next turn." | Context is at 90% | Nothing needed; it compacts automatically before the next turn. You can also click "Compact now" or type `/compact` |
| "Compact now" is greyed out with "The agent is working. Compact after this turn ends" | The agent is running and compaction would interrupt it | Compact after this turn ends |
| "Compact now" is greyed out with "Guests can't compact" | You're a guest | Ask the owner to change your role |
| The ring turns grey with "Just compacted or cleared. This updates after the next reply." | You just compacted or ran `/clear`, so the old reading is stale | Wait for the agent to reply once |
| "No context usage yet" | This session hasn't replied yet | It shows up after the agent replies once |
| After compaction the agent seems to have forgotten earlier details | Earlier conversation was summarized and some details can be lost | Put key requirements in [project instructions or standing rules](/guide/memory), which compaction doesn't touch; or use "Branch into a new thread" for a clean start |

The ring's thresholds are in `apps/web/src/features/harness/context-meter.ts`; compaction is explained in [Context compaction (engineering)](/engineering/compaction).

## Blocked by a standing rule

| What you see | Why | What to do |
| --- | --- | --- |
| A tool result in the activity log reads 「这次调用被成员的常驻规则拦下了：「…」，参数里含有「…」。……」 ("this call was blocked by a member's standing rule '…'; its arguments contain '…'") | A block word from a rule appeared in the call's arguments, so the platform refused the call | Usually nothing to do; the agent works around it and tells you. If the work really needs it, delete or edit the rule under Settings → Coordinator instructions → Standing rules, or via "N rules" by the thread title |
| The agent says a rule won't let it do something you think should be allowed | The block word is too broad (a common word, for example) | Make the block word more specific; to constrain how it works without blocking specific text, leave block words empty |
| 「常驻规则只能由成员在界面上添加」 / 「常驻规则只能由成员删除」 ("standing rules can only be added / deleted by members in the interface") | Rules exist to constrain agents, so agents and API tokens can't change them | A member makes the change in the interface |
| 「一个课题最多 50 条规则」, 「每条规则最多 10 个拦截词」, 「规则最多 500 个字」 ("at most 50 rules per project", "at most 10 block words per rule", "a rule can be at most 500 characters") | A limit was reached | Merge or delete rules you no longer need |
| 「这条规则已经不在了」 ("this rule no longer exists") | Someone else already deleted it | Refresh the list |

Matching is case-insensitive string matching, and the arguments are also checked joined together. It guards against forgetting, not against deliberately splitting words to get around it. Limits are in `packages/shared/src/agent-settings.ts`, matching in `apps/server/src/modules/projects/boundaries.ts`.

## Uploads and attachments

| What you see | Why | What to do |
| --- | --- | --- |
| "Files cannot exceed 20 MB.", "Files can't exceed 20 MB. Remove it and choose again." | Chat attachments, document images and research space originals are limited to 20 MB each | Compress or split; put PDF papers in the library (100 MB limit) and reference them in the chat |
| "You can add up to 20 attachments per message." | More than 20 attachments in one message | Send them across several messages |
| "PDF cannot exceed 100 MB.", "… exceeds 100 MB" | Library PDFs are limited to 100 MB each | Split or compress the PDF |
| ".ipynb can't exceed 50 MB." | The imported notebook is too large, usually because of saved outputs | Clear outputs locally and import again |
| "Avatar images must be 2 MB or smaller" | The avatar is too big | Use a smaller image |
| "Each image must be 8 MB or less" | Feedback screenshots are limited to 8 MB, diagnostic logs to 1 MB | Compress the screenshot |
| "Slash commands don't send attachments. You can send them with a message later." | You typed a slash command with attachments in the draft | The attachments stay in the draft; send them with your next message |
| "File upload failed. Please try again." | The network dropped or the service had a problem | Check your connection and retry |

## Documents, collaboration and conflicts

| What you see | Why | What to do |
| --- | --- | --- |
| "Unsynced changes" next to the document title | Changes are saved on this device but haven't reached the server yet | Wait for "Synced" before closing the page |
| "Offline", "Offline · Unsynced changes" | The network is down | Changes are kept on this device and sync automatically once you're online; no need to retype |
| "Reconnecting", "Reconnecting · Unsynced changes" | The connection to the collaboration service dropped | Let it reconnect; if it doesn't recover, refresh (wait for "Synced" first, or copy the unsynced text) |
| "Live connection lost. Reconnecting... Messages sent meanwhile will appear once it's restored." at the top of the page | The live connection has been down for over 3 seconds (common when switching networks or backgrounding a phone) | No need to refresh; missed messages fill in once it's back |
| A conflict warning in the Inbox | Two agents tried to change overlapping parts of the same resource, and the later one was refused the claim | Click "Coordinate" to have the coordinator divide the work; see [The Hub and the coordinator](/guide/coordinator) |
| Some chunks are marked as conflicts when merging a change proposal | That original text was changed by someone after the proposal | Conflicting chunks are left untouched; compare and edit by hand. See [Change proposals, comments and version history](/guide/proposals) |
| "Project threads cannot be deleted, but they can be archived." | Project threads are shared team records and can only be archived | Use "Mark as resolved" or "Archive"; "Delete" only applies to personal sessions. See [Threads](/guide/threads) |
| Others can't open the personal session link I sent | Only the owner can open a personal session | Use "Share to workspace" to share the part they need; see [My workspace and sharing](/guide/workspace) |
| An old link shows "Content removed" | The link points to a feature that has been retired | Use the button on the page to continue in the research space |

## LaTeX compilation

| What you see | Why | What to do |
| --- | --- | --- |
| No "Compile" button, and <kbd>Ctrl</kbd>+<kbd>S</kbd> says "LaTeX compilation isn't enabled on the server." | The deployer hasn't installed a compiler or has turned compilation off | Use the draft preview and "Export PDF (print)"; or download the project .zip and compile locally |
| "Compilation timed out", and the log ends by saying some packages need downloading the first time | A package (such as ctex) is being used for the first time and the server is downloading it | Wait and compile again; later runs use the cache |
| "Compiling too often. Please wait a minute and try again." | This project hit its per-minute compile limit | Wait a minute, or turn off "Auto-compile" for now |
| "The compile service is busy. Please try again later." | Too many compiles queued across the site | Try again later |
| "Not compiled: invalid project" | Source over 4 MB, images over 60 MB in total, or a reference to a file outside the project | Expand the log for the exact reason and fix it |
| "N errors · No PDF generated" | The source has errors | Open the "Issues" panel and fix from the first error; try "Fix with AI" |
| Every citation is [?], with "Missing .bib, citations show as [?]" | The .bib named in `\bibliography{…}` isn't in the project | Create a .bib with that name, or use "Insert citation" from the library |

Full details are in [LaTeX papers](/guide/latex#common-snags); where the compile limits come from is in [LaTeX compilation (engineering)](/engineering/latex).

## Notebooks

| What you see | Why | What to do |
| --- | --- | --- |
| "The server has no Python kernel configured yet, so notebooks can be edited but not run." | The deployer hasn't enabled notebook kernels | Editing only; contact the deployer to run code |
| `pip install` fails with a network error | The kernel can only reach PyPI; packages not on PyPI (installed from GitHub, say) can't be installed | Use the PyPI release; ask the deployer to add packages you really need to the kernel image |
| Downloading data from GitHub, Hugging Face or cloud drives fails | All internet access other than PyPI is blocked | Don't download from inside the notebook; bring the data in as described in [Notebooks](/guide/notebooks) |
| "The kernel crashed (memory exceeded the N MB limit) and was restarted automatically. Previous variables have been cleared." | Memory use went over the kernel limit (2048 MB by default; the deployer can change it) | Load data in batches, `del` large variables, and rerun the cells you need |
| "The kernel exited unexpectedly and was restarted automatically. Previous variables have been cleared." | The kernel process exited abnormally | Rerun the cells you need from the top |
| "To free up resources for other notebooks, this kernel was put to sleep automatically and its variables were cleared. Running a cell again will restart it." | The server hit its limit of concurrently running kernels (3 by default) and yours was the least recently used; or it sat idle beyond 60 minutes (default) and was stopped | Run a cell to start it again; variables must be recomputed, files are kept |
| "Insufficient resources: N kernels are already running on the server, all executing code. …" | The kernel limit is reached and all of them are busy | Wait for others' cells to finish; in notebooks you're done with, click "Kernel → Shut down" |
| "The cell to run does not exist; it may have been deleted." | Someone just deleted that cell | Refresh and run again |
| "Not a valid .ipynb file (…)" | The file is damaged or isn't a notebook | Open it in local Jupyter to check, then export it again |

Kernel defaults are in `apps/server/src/config.ts` (`KERNEL_MEMORY_MB`, `KERNEL_MAX_RUNNING`, `KERNEL_IDLE_MINUTES`); isolation is described in [Notebook kernels and isolation (engineering)](/engineering/notebooks). Usage is in [Notebooks](/guide/notebooks).

## Document AI and the local model

| What you see | Why | What to do |
| --- | --- | --- |
| Only ever "Cloud", never "Local model" | The server has no local model, so every task runs in the cloud | Expected; if confidentiality matters, check with the deployer first |
| "Cloud (local unavailable, fell back)" | The local model was unavailable this time, or the input exceeded the local length limit | Shorten the selection; turn on "Local only" if content must never leave the machine |
| 「这台服务器没有配置本地模型，不能使用「仅本地」」 ("this server has no local model, so Local only can't be used") | "Local only" is on but the server has no local model | Turn "Local only" off |
| 「本地模型现在不可用，内容设为仅本地处理，没有发往云端」 ("the local model is unavailable; nothing was sent to the cloud") | "Local only" is on and the local model is offline | Try again later |

The full list is in [AI in documents and local models](/guide/doc-ai#troubleshooting).

## Results

| What you see | Why | What to do |
| --- | --- | --- |
| "The main figure must be a PNG, JPEG, WebP or GIF image" | The main figure you chose isn't a raster image (SVG and PDF don't work either) | Export it as PNG and choose it again; put tables and PDFs in attachments |
| A file is missing from the publish dialog | Only shared project files are listed; personal files don't appear | Move the file into the shared project folder first |
| No **Make public** in the menu | Making a card public needs advisor or owner rights | Ask an advisor or the owner |
| The public link shows "Link has expired" | The result was made private or deleted, or the project was archived | Ask a project member for a new link |

See [Results](/guide/results) for the full guide.

## Phone and language

| What you see | Why | What to do |
| --- | --- | --- |
| The bottom tab bar has disappeared | An input still has focus, and the tab bar makes room for the keyboard | Tap an empty part of the page |
| No language switch in the phone top bar | Narrow screens don't show the top-bar language button | Open the drawer at the top left → account menu → "Switch to English" / 「切换到中文」, or Settings → Appearance → "Interface language" |
| I switched to English, but another computer is still in Chinese | The language choice is stored in the current browser | Choose it again on the new device |
| After switching to English, teammates' writing and agent replies are still in Chinese | Only the interface is translated, not content | Expected |
| The ring shows no percentage on my phone | Phones show only the ring | Tap the ring for details |

More on phone use in [Using it on your phone](/guide/mobile).

## Tried everything?

Send feedback from the account menu at the bottom left. Say which page you were on, what you did and the exact message you saw, ideally with a screenshot (8 MB at most each). You can follow progress in the feedback center; see [Feedback center and changelog](/guide/feedback).
