---
title: Standardize your lab's way of working with Skills
description: Write "how our lab searches literature" and "how we write meeting reports" as project Skills and custom commands, so agents follow the same process every time and new members can call them by name.
group: Meetings and collaboration
order: 70
updated: 2026-11-25
---

## What this page solves

Every lab has its own rules: which databases to search, which columns a results table has, how many sections a meeting report has. Usually they live in a senior student's head, and newcomers keep asking. A **Skill** is a written process the agent follows; a **custom command** saves a prompt you use often as `/name`. When owners and advisors create them at project scope, the whole lab can use them.

## Who it is for

- Owners and advisors who want agents to follow the lab's process
- Anyone who pastes the same request every week
- Labs that want newcomers to work the lab's way on day one

## Steps

:::steps
1. **Start from the built-ins**: **Settings → Skills** lists the 21 built-in Skills, such as literature search protocol, related-work matrix, ablation planning and group meeting report. Call one directly, e.g. `/literature-search-protocol`.
2. **Copy and adapt**: built-ins are read-only. Open one and click **Copy to project** to get a same-name copy you can rewrite; the copy overrides the built-in.
3. **Or create one**: click **New Skill**, fill in the name, the call name (lowercase letters, digits and hyphens), a one-line "when to use" and the steps. A clear "when to use" lets the agent load it on its own. Have a SKILL.md already? Click **Import SKILL.md**.
4. **Save a command**: **Settings → Shortcuts**, **New command**, e.g. name `weekly` with the template "Summarize this week's progress, focusing on $ARGUMENTS, as a meeting report with what we did / results / next week."
5. **Use them in the Hub**: type `/` to open the menu, pick your Skill or `/weekly ablation`.
:::

![Settings → Skills: 21 built-in Skills; import SKILL.md or create one at the top right](shots/learn/skills.webp)

## What you should see

- Your Skills carry a "project" scope badge in Settings → Skills.
- They show up in the `/` menu in the Hub, and agents load them for matching tasks.
- Newcomers call `/your-skill` and follow the same process.

## FAQ

**Can regular members create Skills?**
Yes, at personal scope, which only applies in their own personal sessions. Project scope is for owners and advisors.

**A Skill is missing from the menu?**
Check whether it is disabled or set to agent-only.

**How are Skills different from standing rules?**
A Skill is "how to do it", loaded when needed. A standing rule is "never do this", applied every turn. Add rules in Settings → Coordinator instructions → Standing rules.

Related: [Slash commands, Skills and Profiles](/guide/slash-commands), [Instructions and memory](/guide/memory).
