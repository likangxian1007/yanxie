---
title: Test your results for significance in a Notebook
description: Run a paired t-test in the project's Python kernel with output everyone sees live; let an agent write and run the cells, check conclusions with the stats-check Skill, and export for your advisor.
group: Data and analysis
order: 40
updated: 2026-11-25
---

## What this page solves

"F1 drops 3 points without this module" needs a significance test before it goes into a paper. A Thinkloft Notebook is a Jupyter-style notebook running in the project's own Python kernel, and output syncs live to everyone who has it open. Write it yourself, or let an agent write and run it first and then review.

## Who it is for

- Students adding statistics to ablations and comparisons
- Labs that want the advisor to see results without screenshots
- Anyone who wants an agent to draft the statistics code first

## Steps

:::steps
1. **Prepare the data**: upload results as project files or put them in a team sheet. The kernel cannot download datasets.
2. **Ask an agent to create the Notebook**: in the Hub, say "Create a Notebook and run a paired t-test on macro-F1 over 5 seeds for the full model versus the model without positional encoding; report t, p and the mean difference." The agent creates the Notebook, writes cells and runs them.
3. **Open it together**: use the link in the agent's reply. Cells show when Thinkloft is running them, and output appears on everyone's screen.
4. **Edit and rerun**: <kbd>Shift</kbd> + <kbd>Enter</kbd> runs a cell and moves on; the Run menu has "Run all". `pip install` missing packages in a cell (PyPI only).
5. **Check the conclusion**: in the Hub run `/stats-check check the test and conclusion in this Notebook` to review sample size, assumptions and multiple comparisons.
6. **Export**: File → Download exports `.ipynb`, HTML, PDF and more with outputs; the PDF is handy for your advisor.
:::

![Notebook: a Markdown note and two code cells, the paired t-test output under the cell](shots/learn/notebook.webp)

## What you should see

- Code that reruns from the top, with output stating the test statistic and p-value.
- Later agent edits to the Notebook arrive as change proposals; click "View changes" to review each one.
- Version history shows every change.

## FAQ

**The status says unavailable?**
The server has no Python kernel configured, so you can edit and export but not run. The demo server in the screenshot is set up that way. Ask the operator to enable the Notebook kernel.

**Can I train models on a GPU?**
No, the kernel has no GPU. Train on your own servers, upload logs or result files, and analyze them in the Notebook.

**Where do `savefig` images go?**
Only into the kernel's working directory. Call `plt.show()` to see the figure in the output.

**Does running code cost credits?**
Running code in the kernel is free. When an agent writes or runs the Notebook, its own model calls are charged like any thread.

Related: [Notebooks](/guide/notebooks), [Slash commands, Skills and Profiles](/guide/slash-commands).
