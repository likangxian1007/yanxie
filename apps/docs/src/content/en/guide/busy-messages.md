---
title: "Messaging a busy agent: steer, queue and /btw"
description: You can keep sending messages while an agent is working. By default your message steers the current turn and the agent sees it at its next step; you can also queue it until the current turn finishes, steer a queued message now or withdraw it, or ask a side question with /btw without interrupting.
group: "Collaboration"
order: 115
updated: 2026-11-25
---

A coordinator or thread agent turn can run for several minutes. You do not have to wait: the composer still sends, you only choose *when* the agent receives the message. This works the same in the coordinator timeline and in thread discussions.

## Which one to use

| Mode | When the agent sees it | Good for |
| --- | --- | --- |
| Steer (default) | At the next step of the current turn, before the next model call | Correcting course, adding information it needs now |
| Queue | After the current turn ends; a new turn starts for it automatically | A new request unrelated to the current work |
| `/btw <question>` | Never in the conversation; answered separately | A quick question you do not want to interrupt with or keep |

:::tip When unsure, steer
Steering does not cancel a running tool call; the agent simply sees your message at its next step. The earlier you correct a wrong direction, the fewer credits are spent.
:::

## Steer

While the agent works, a Steer / Queue switch appears next to the send button, set to Steer. Your message is merged into the current turn before the agent's next model call, and it responds in its following reply.

## Queue

Switch to Queue before sending. The message shows a "Queued" badge and stays in the conversation, but the agent does not read it in this turn. When the turn ends, the scheduler sees an unprocessed message and starts the next turn for it; the badge then disappears.

:::steps
1. While the agent works, switch the send mode to Queue and send.
2. Under your message you see "Queued" plus "Steer now" and "Withdraw" (visible only to you).
3. Changed your mind: "Steer now" lets the agent see it at its next step; "Withdraw" deletes the message so the agent never sees it.
4. Do nothing: it is handled automatically when the turn ends.
:::

:::note Why a button sometimes does nothing
Both actions only work while the message is still unprocessed. If the next turn has just picked it up, you are told it is too late: the agent already has it.
:::

Messages in the team discussion are never queued, and API tokens or external agents cannot steer or withdraw queued messages.

## /btw side questions

Type `/btw` followed by a question, for example `/btw which files are you about to change in this turn?`. The agent answers separately with its current model and context (including its compaction summary and the conversation so far):

- it does not interrupt the running turn, and works whether the agent is busy or idle;
- the answer is not added to the conversation history, and the agent will not remember the exchange;
- no tools are called, so it can only answer from what it already knows;
- model usage is billed as usual, to the member who asked.

## Related

- [Threads](/guide/threads): stopping, continuing, branching into a new thread
- [Slash commands](/guide/slash-commands): `/btw` and the other built-ins
- [One turn, step by step](/engineering/turn): how steering messages are picked up inside a turn
