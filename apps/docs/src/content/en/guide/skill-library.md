---
title: Skill library and lab methods
description: Over two hundred research procedures in 10 categories, each with examples you can adapt to your own project; save the ones you use as lab methods, adapt them to your group, and see their version and usage.
group: "Collaboration"
order: 175
updated: 2026-11-25
---

A Skill is a written procedure: when to use it, what to prepare, the steps, what it produces, a self-check list and common pitfalls. The platform ships with more than two hundred of them, covering research from choosing a topic to the final defense, in 10 categories.

## Using a Skill

:::steps

1. **Find it**: open **Skill library** in the sidebar (also under **Settings → Skills**) and browse by category, or search for a method or keyword. You can also type `/` at the start of the composer followed by a category name or keyword.
2. **Read an example**: open the card. Each example is a prompt you can send as is, with the project-specific parts marked in 【】, followed by what it produces. Click **Copy prompt**.
3. **Fill in your project**: paste it in the composer, replace the parts in 【】 with your topic, data and requirements, and send.
   :::

If you don't name a Skill, the agent searches the library itself before a task that has an established procedure. Review and checking Skills (such as `/stats-check`, `/manuscript-self-audit`, `/idea-critique`) run only when you name them; the agent never uses them to review your work on its own.

## Categories

| Category | Covers |
|---|---|
| Research workflow | Ideas and topics, research design (seven method workflows, preregistration, feasibility), progress and retrospectives |
| Literature | Search and retrieval (incl. Chinese databases, arXiv source first), close reading, systematic reviews and meta-analysis, citation checks |
| Experiments & data analysis | Design and sample size, data validation and cleaning, statistical inference, figures and tables |
| Computation & engineering | ML experiments and baselines, code self-checks, numerical simulation (mesh convergence, V&V, DFT, MD, CFD, FEM), compute |
| Life sciences & medicine | Clinical and epidemiology, wet-lab protocols, omics and bioinformatics, ethics and reporting guidelines |
| Social sciences | Quantitative (causal identification, surveys and measurement) and qualitative (data collection, coding and analysis) |
| Humanities | Source criticism and collation, interpretation, conceptual history, historiography and notes |
| Writing & publishing | Paper sections, polishing and conventions, submission and rebuttals, grant proposals and theses |
| Presenting & defenses | Group meetings, talks and posters, proposal, midterm and thesis defenses |
| Lab management | Lab conventions, knowledge capture (lab notebooks, SOPs), people and collaboration |

## What a card shows

| Item | Meaning |
|---|---|
| Icon at the top left | Every built-in Skill has its own icon, tinted by category. A lab method keeps the icon of the Skill it was copied from; Skills you create or import show their category's icon |
| Name and `/name` | Call it with the name after `/` |
| One-line purpose | What problem it solves |
| Shaded block | The prompt of the first example; the parts in 【】 are what you replace with your project |
| `v1`, `v2` at the bottom | Version. Built-in Skills are updated with the platform; a lab method's version goes up with each saved edit |
| Used N× in this project | Times members named it plus times the agent loaded it in this project. Repeats within one message, or within one agent turn, count once |

## Lab methods

Built-in Skills describe the common way to do things. If your group has its own conventions, save a Skill as a lab method:

:::steps

1. In the sidebar **Skill library** (or **Settings → Skills**), open a built-in Skill and click **Save as lab method**.
2. Adapt it in the editor that opens, and save.
3. From then on, everyone in the project who names it with `/name`, and the agent when it loads it, gets your group's version.
   :::

- A lab method has the same name as the built-in Skill and **replaces** it; delete the lab method to go back to the built-in one.
- Each edit to the name, description or body bumps the version; toggling it on or off doesn't. The details show which built-in version it was copied from.
- Usage is counted by name, so counts before and after saving it as a lab method add up.
- Owners and advisors can save lab methods. Other members see **Save as my method**, which saves a personal Skill that only applies in their own personal sessions.

## Credits

Some procedures are adapted from the open-source skills in [tsingyuai/scientify](https://github.com/tsingyuai/scientify) (MIT License); those Skills credit the source at the bottom of their details.
