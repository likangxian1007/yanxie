---
title: Run a mock review before you submit
description: In your personal workspace, choose the pre-submission review research role so the agent critiques the paper like a reviewer, then check citations and statistics with Skills and bring the action items back to the Hub.
group: Literature and writing
order: 60
updated: 2026-11-25
---

## What this page solves

The worst surprises are the gaps a reviewer spots at once: weak baselines, a missing ablation, wrong citations. Thinkloft ships a pre-submission review research role (a Profile); with it selected, the agent works from a reviewer's point of view. Review in your own workspace first, then bring the points you want to fix back to the lab.

A mock review is a conversation you start, and you judge the conclusions. It never edits the paper on its own.

## Who it is for

- Authors with a finished draft about to submit
- Students who want to self-check before a group meeting
- Owners who want to split review comments into tasks for the team

## Steps

:::steps
1. **Start a session in My workspace**: open **My workspace → New session**. Only you can see this chat.
2. **Choose the research role**: click "Choose research role" next to the composer and pick the pre-submission review role (id `internal-review`, maximum reasoning effort suggested). Mid-session, type `/profile internal-review`.
3. **Give it the paper**: attach the PDF or name the lab's LaTeX paper, for example "Review the team-space paper 'Lightweight model comparison' using a conference review form, with major and minor issues."
4. **Add two checks**: run `/citation-verify check the references` to see whether citations exist and support the claims, and `/stats-check check the conclusions in section 4` for the statistics.
5. **Bring it back**: select the comments you want to act on and click "Share to workspace"; only your selection and note are posted. In the Hub, ask the Coordinator to open threads for teammates, or take them yourself.
:::

![The / command menu; /profile switches the research role](shots/learn/slash.webp)

## What you should see

- A list of major and minor issues written from a reviewer's view in your personal session.
- The points you shared on the Hub, with threads handling them underneath.
- Later agent edits to the paper arrive as change proposals you review before merging.

## FAQ

**Can teammates see my mock review?**
No. Personal sessions are visible only to you, and the Coordinator cannot read them. Only snippets you share to the Hub are visible.

**Can I change the reviewer style?**
Yes. In **Settings → Profiles**, copy the built-in Profile as a personal one and edit its role description; personal ones win on name clashes.

**Will it edit my paper directly?**
Not by itself. When you ask it to edit an existing doc, the change still arrives as a proposal first.

Related: [Slash commands, Skills and Profiles](/guide/slash-commands), [My workspace](/guide/workspace), [Proposals, comments and history](/guide/proposals).
