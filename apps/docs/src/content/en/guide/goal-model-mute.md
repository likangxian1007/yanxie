---
title: Goals, default models and muting the coordinator
description: Give an agent a standing goal so it keeps pushing on its own; set the project's default models for the coordinator and new threads, or switch model and reasoning effort in a single session; mute the coordinator when you don't want it involved in a thread.
group: "Collaboration"
order: 160
updated: 2026-11-24
---

This page covers three things that control agent behavior:

- **Standing goal (Goal)**: tell the agent "keep going until this is done or you need me to decide".
- **Models and reasoning effort**: project-level defaults, and temporary switches within a single session.
- **Mute coordinator**: stop the coordinator from messaging, nudging or interrupting a thread.

All three can be done with [slash commands](/guide/slash-commands), and all three have matching buttons.

## Standing goals

### What problem it solves

Normally an agent stops after each reply and waits for your next message. A big task (such as "read these 20 papers closely and compile a comparison table") often takes several turns, and you have to keep saying "continue".

A standing goal changes that. Once a goal is set, if the agent can't finish in one turn it **automatically carries on with the next turn**, until it believes the goal is achieved or it reaches something you need to decide.

Each session (the coordinator, a given thread, your personal session) has at most one standing goal. Setting a new one replaces the old one.

### Setting a goal

In the input box of the Hub, a thread or a personal session, type at the start of a line:

```text
/goal Read the 20 papers in docs one by one and compile a method comparison table in the "Related work" document
```

After you send it:

:::steps
1. The message appears in the conversation as usual, and the goal is written to this session.
2. The agent first lists the steps to reach the goal in its plan checklist, then starts working.
3. If the goal isn't done at the end of a turn, it automatically moves forward another turn.
4. When the goal is achieved, the agent marks it complete itself, and the goal bar disappears.
5. When it hits something you need to decide, or can't continue for lack of materials, the agent marks the goal "Blocked", writes down why, and stops to wait for you.
:::

Goal text is at most 4000 characters.

:::warning Automatic continuation has a limit
To keep an agent from running forever and using too many credits, the same goal **continues automatically at most 3 turns** without you stepping in. After 3 turns it stops and waits for you. Reply with anything (even just "continue") and it carries on.
:::

### The goal bar

Once a goal is set, a **Standing goal** bar appears above the input box. It stays visible, so you don't have to open anything to see it:

- On the left are a target icon, the word "Goal" and a status badge;
- Below is the first line of the goal; click it to expand the full text;
- When blocked, the whole bar gets a warning-colored border and an extra line, "Blocked: …".

There are three statuses:

| Badge | Meaning | Continues automatically? |
|---|---|---|
| Active | Moving forward normally | Yes |
| Paused | A member paused it; the agent only responds to new messages | No |
| Blocked | The agent is stuck, waiting for a member's decision or more materials | No |

Members with write access have three buttons on the right of the bar:

- **Edit goal** (pencil icon): edit in place. When done, click **Save**, or press <kbd>Ctrl</kbd> + <kbd>Enter</kbd> (<kbd>⌘</kbd> + <kbd>Enter</kbd> on Mac); press <kbd>Esc</kbd> to cancel. After editing, the status goes back to Active.
- **Pause goal** / **Resume goal**: Pause shows while Active; Resume goal shows while Paused or Blocked, and clicking it goes back to Active.
- **Clear goal** (×): removes the goal, and the agent stops working toward it.

Guests can see the goal bar but don't get these buttons.

When you change the goal with the buttons, the agent reads a note the next time it wakes (for example "成员 张三 暂停了持续目标" (Member Zhang San paused the standing goal)) and adjusts accordingly. It isn't woken separately for this.

The goal shows up elsewhere too: each card in the thread list, under the title on the thread details page, and each row of the Threads panel in the side panel show a one-line goal summary, such as "Blocked: missing the second set of experiment data" or "Paused · Read the 20 papers in docs…".

### Controlling it with commands

| Command | What it does |
|---|---|
| `/goal <goal>` | Set or replace the goal |
| `/goal pause` | Pause |
| `/goal resume` | Resume |
| `/goal clear` | Clear |

`pause`, `resume` and `clear` run directly in the interface. They aren't sent to the agent as messages, and the result shows as a toast, for example "Standing goal paused. The agent won't continue it on its own". Pausing a goal that's already paused shows "The standing goal is already paused"; pausing when no goal is set shows "There's no standing goal here yet".

:::note The first message of a personal session
When you create a new personal session, the session isn't actually created until you send your first message. So action commands like `/goal pause` don't work before the first message. Sending `/goal <goal>` itself as the first message is fine.
:::

### When to use it

Good for:

- Multi-step tasks with a clear end point: "Clean this batch of data and draw three plots", "Revise section 3 point by point according to the reviews".
- When you want the agent to keep going on its own and only stop at key points to ask you.

Less suited to:

- Small one-off questions; just ask.
- When you haven't worked out what you want yet. Use `/plan` first to have it produce a plan, and set the goal once you've confirmed it.

## Models and reasoning effort

![The model menu at the bottom left of the composer: pick a model, set reasoning effort, switch research role](shots/model-picker.webp)

### Project defaults

Under **Settings → Model → Workspace defaults** there are two rows:

| Setting | Who it affects |
|---|---|
| Coordinator default model | The coordinator on the Hub |
| New thread default model | Project threads the coordinator starts; personal sessions aren't affected |

Each row has two drop-downs: model and reasoning effort.

- Choosing **Deployment default** for the model means following the platform default (DeepSeek's model by default); the parentheses show which one it currently is.
- Choosing **Model default** for reasoning effort means using that model's own default level. If the selected model has only one level, the effort drop-down is greyed out.
- After switching models, if the new model doesn't support the effort you had chosen, it goes back to **Model default** automatically.

Only the project's **owner and advisors** can change these; other members see them read-only. A successful save shows "Workspace defaults saved".

After a change, every coordinator and project thread session that **hasn't had its own model chosen** uses the new default from its next call on. No restart is needed.

### Switching models in a single session

The toolbar below the input box has a button showing the current model and effort, for example "DeepSeek V4 Pro · High". Clicking it opens the **Session settings** panel:

- **Model**: available models grouped by provider. Models connected through OpenRouter are further split into "China" and "International" groups. The model that follows the project default has a **Project default** badge.
- **Reasoning effort**: a slider. It only appears when the current model has more than one level.
- **Research role**: the profile in use; click it to search for and switch to another. See [Slash commands, Skills and Profiles](/guide/slash-commands#profiles-research-roles).

The top of the panel says who you're changing: on the Hub it's "The coordinator's model. Only affects the coordinator", and in a thread it's "Only affects this thread".

Once you choose a model here, the session **no longer follows** the project default. To follow it again, open the panel and click **Use project default (model name)**.

You can also use commands:

- `/model`: opens the panel with focus on the model list; `/model model-name` switches directly, matching by model id or name, and a unique partial match also works. If nothing matches you'll see "Model "…" not found", and your draft is kept.
- `/effort`: opens the panel with focus on effort; `/effort high` or `/effort 高` switches directly. If the current model doesn't support that level, the message lists the available levels.

Guests can't change the model. The button is greyed out, and hovering shows "Guests can't change the model".

### Reasoning effort levels

There are five effort names in all:

| Value | Shown in the interface as |
|---|---|
| `off` | No thinking |
| `low` | Low |
| `medium` | Medium |
| `high` | High |
| `max` | Max |

But **each model supports only some of them**. Taking the platform's built-in models as examples:

- DeepSeek's two models: No thinking, Low, High, Max; default High.
- Models connected through OpenRouter: No thinking, Low, Medium, High; default Low.

So `/effort max` only works on models that support Max, and the same goes for `/effort medium`.

:::warning Max costs more
When you choose Max, a reminder appears above the input box: "Thinkloft thinks longer at maximum reasoning effort. Usage can be 3.5× medium effort or more." (In the coordinator session it says "Coordinator" instead.) Click × **Don't show again** and it won't show in this session any more.
:::

When you use a profile and haven't set an effort of your own, the profile's suggested effort is used.

## Muting the coordinator

### When you need it

The coordinator keeps an eye on every project thread: it chases progress, relays messages and steps in when a thread stalls. Sometimes you don't want that, for example:

- You and the thread agent are working one-on-one through a derivation and don't want to be interrupted;
- You're fully responsible for this thread and don't need the coordinator deciding anything for you.

In that case you can **mute the coordinator** for this thread.

### What happens after muting

- The coordinator **can no longer** message this thread, nudge it, reassign it, interrupt it or restart it, and it won't make decisions for it.
- When the thread agent delivers results or stops on an error, the coordinator is **no longer** notified to follow up; you check it yourself.
- The thread agent is told it doesn't need to wait for the coordinator and works with you directly.
- The coordinator **can still see** the conversation here, so when it answers questions elsewhere it still knows how this thread is going.
- The thread gets a system message saying who muted the coordinator and how to unmute.

:::tip You can still have the coordinator relay a message
After muting, if you explicitly ask the coordinator on the Hub to "pass this to such-and-such thread", it can still do so, provided the message being passed is one you sent **after** muting. Any other message it sends to this thread is blocked.
:::

### How to mute

You can only mute in **project threads**; personal sessions have no coordinator stepping in. You need write access (guests can't). These three ways have the same effect:

1. Type `/mute` in the thread and press Enter.
2. The "⋯" menu at the top right of the thread details page → **Mute coordinator**. Under the menu item it says "The coordinator stops messaging, nudging, or interrupting it (it can still read it)".
3. In the thread list, a thread card's "⋯" menu or the right-click menu → **Mute coordinator**.

On success you'll see "Coordinator muted for this thread. It won't interfere". Muting again shows "The coordinator is already muted for this thread".

### How to tell it's muted

- Under the title on the thread details page there's a small grey "Coordinator muted" tag.
- In thread list cards and the Threads panel in the side panel, a crossed-out bell icon appears next to the title; hovering shows "Coordinator muted".
- When you open the thread in the side panel, "Coordinator muted" appears next to the title.

### How to unmute

Any one of these:

- Type `/unmute`;
- Click the "Coordinator muted" tag under the title (the hover hint says "Click to unmute");
- "⋯" menu → **Unmute coordinator**.

After unmuting you'll see "Unmuted. The coordinator can follow up on this thread again". The coordinator is woken once, first looks at what happened while it was muted, and coordinates if needed.

## FAQ

**I set a goal, the agent ran three turns and stopped, but the goal still says Active?**
That's the automatic continuation limit. Reply with anything and it carries on.

**The goal says Blocked. What should I do?**
Read the "Blocked" reason first, give a decision or add the materials in the conversation, then click **Resume goal** (or send `/goal resume`).

**I changed the project default model. Why is one thread still using the old model?**
Someone chose a model for that thread in its session settings earlier. Open its session settings and click **Use project default**.

**`/effort max` says the current model doesn't support it?**
The current model has no Max level. The message lists the levels it supports; or switch to a model that does.

**Will the coordinator still mention this thread on the Hub after muting?**
Yes. It can see the conversation here, so it can answer as usual when you ask about it on the Hub. It just won't step into this thread on its own.

## Related pages

- [Coordinator](/guide/coordinator)
- [Threads](/guide/threads)
- [Slash commands, Skills and Profiles](/guide/slash-commands)
- [Standing goals and project to-dos (engineering)](/engineering/goal-todos)
