---
title: Notebooks
description: Edit and run Jupyter-style notebooks together in an isolated project kernel, pick a compute environment with your field's packages preinstalled, import and export .ipynb, and review changes proposed by agents
group: Research
order: 340
updated: 2026-11-25
---

A Notebook in Thinkloft is a Jupyter-style notebook: code cells and Markdown cells mixed together, run in a kernel dedicated to the project. Outputs (text, tables, plots) sync live to everyone who has the notebook open. Each notebook uses one [compute environment](#compute-environments), which decides the preinstalled packages (Python or R).

Each notebook lives at `https://co.thinkloft.io/app/p/<project>/notebooks/<notebook>`. There is no separate Notebook list in the left navigation; you usually open one from:

- A Notebook link in an agent reply in a thread or the coordination desk (agents can create, edit and run notebooks).
- A Notebook-type material under Research materials in a [research space](/guide/research), or a Notebook processing step (click **New notebook** in the step to create one and pick its environment).
- A [change proposal](/guide/proposals) an agent made to a notebook.

## Kernel status

The kernel label at the right end of the toolbar shows the environment, language and kernel status, for example "Quantitative social science · Python 3 · Idle". Click it to open the compute environment panel.

| Status | Meaning |
| --- | --- |
| Not started | Nothing has run yet; the kernel starts on the first run |
| Starting | The kernel container is starting |
| Idle | Ready to run |
| Running | Executing cells; cells of one notebook queue and run one after another |
| Restarting | Restarting; variables are cleared |
| Stopped | The kernel was shut down or crashed |
| Unavailable | The server has no kernel configured; you can edit but not run |

## Edit and run

![A notebook: menu bar, toolbar and code cells, with kernel status at the top right](shots/notebook.webp)

:::steps
1. **Insert cells**: click **+ Code** at the bottom or use **Insert cell below** in the toolbar. The toolbar dropdown switches the current cell between code, Markdown and Raw.
2. **Edit**: select a cell and press <kbd>Enter</kbd> for edit mode; <kbd>Tab</kbd> asks the kernel for completions. Changes are saved and synced to everyone in real time.
3. **Run**: <kbd>Shift</kbd>+<kbd>Enter</kbd> runs and selects the next cell. The **Run** menu also has run all above, run selected and below, and run all.
4. **Read outputs**: outputs stream in under each cell for everyone at once. After an error, cells queued behind it are cancelled.
5. **Inspect variables**: **View → Variable inspector** lists the variables currently in the kernel.
:::

Calling `srh.log_metric("acc", 0.9)` or `srh.log_param(...)` in code shows a row of small metric cards in the cell output.

### Kernel menu

The **Kernel** menu has Interrupt, **Restart kernel**, restart and clear outputs, restart and run all, and shut down kernel. After a restart you're told that all variables were cleared and cells need to be run again.

### Keyboard shortcuts

They match JupyterLab. **View → Keyboard shortcuts** (or <kbd>H</kbd> in command mode) shows the full list. Common ones:

| Mode | Keys | Action |
| --- | --- | --- |
| Command | <kbd>A</kbd> / <kbd>B</kbd> | Insert above / below |
| Command | <kbd>D</kbd>, <kbd>D</kbd> | Delete cell |
| Command | <kbd>Z</kbd> | Undo delete |
| Command | <kbd>Y</kbd> / <kbd>M</kbd> / <kbd>R</kbd> | Change to code / Markdown / Raw |
| Command | <kbd>Shift</kbd>+<kbd>M</kbd> | Merge selected cells |
| Command | <kbd>I</kbd>, <kbd>I</kbd> | Interrupt kernel |
| Command | <kbd>0</kbd>, <kbd>0</kbd> | Restart kernel |
| Edit | <kbd>Esc</kbd> | Back to command mode |
| Edit | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>-</kbd> | Split at cursor |
| Edit | <kbd>Ctrl</kbd>+<kbd>Z</kbd> | Undo (only your own changes) |

## Compute environments

A compute environment is a set of preinstalled packages at pinned versions. Thinkloft offers seven:

| Environment | Language | Key packages | Good for |
| --- | --- | --- | --- |
| General data science | Python | numpy, pandas, scipy, matplotlib, seaborn, scikit-learn, statsmodels | Data cleaning, statistical tests, regression, plotting |
| Quantitative social science | Python | statsmodels, linearmodels, pingouin, semopy, factor-analyzer, lifelines, pyreadstat | Survey reliability and validity, factor analysis, SEM, panel regression, survival analysis, reading SPSS / Stata files |
| Text & social networks | Python | jieba, snownlp, gensim, nltk (common corpora included), networkx, igraph, wordcloud | Chinese segmentation, sentiment, topic models, word embeddings, network analysis, Chinese word clouds |
| Life & medical sciences | Python | scanpy, anndata, pydeseq2, biopython, lifelines | Single-cell, differential expression, sequences, survival analysis |
| Chemistry & materials | Python | rdkit, ase, pymatgen, pyscf, mdanalysis | Molecular descriptors, crystal structures, quantum chemistry, trajectory analysis |
| Machine learning | Python | torch (CPU), transformers, xgboost, lightgbm | Training small and medium models |
| R statistics | R | lme4, plm, lavaan, psych, ggplot2, haven, emmeans | Mixed models, panel data, SEM, scale analysis |

Which environments a server actually has is up to its admin. Environments that aren't built show "Not installed on server" and can't be selected.

### Choosing an environment

:::steps
1. **When creating**: in a research space Notebook step, click **New notebook**, enter a title and pick an environment. Agents also pick an environment that fits the task when they create a notebook.
2. **Project default**: **Settings → Compute environment** sets the default for notebooks created without an explicit choice. Owners and advisors can change it; members see it read-only.
3. **Switching**: click the kernel label at the right of the notebook toolbar (or **Kernel → Compute environment…**), then **Switch**. Switching shuts down the current kernel and clears variables; cells and outputs stay, and the next run starts in the new environment.
:::

### Self-check and package list

After each environment image is built, a self-check runs: it imports the key packages, does a few small computations (the social science environment, for example, computes Cronbach's α, fits a CFA and a panel fixed-effects model) and draws a figure with Chinese labels. Environment cards show:

| Status | Meaning |
| --- | --- |
| Self-checked · date | Every check in the latest build passed |
| Verified locally · date | The check ran on a development machine with the same package versions, not in the server image build |
| Not self-checked | The image exists but has no self-check report (built the old way) |
| Not installed on server | The server doesn't have this environment yet |

Click "N packages" on a card to see the full, searchable package list, each check's result and the figure the self-check drew.

:::tip Chinese text in figures
Every environment ships CJK fonts, so matplotlib, seaborn and wordcloud show Chinese out of the box. In the R environment, use `theme(text = element_text(family = "Noto Sans CJK SC"))` with ggplot2.
:::

## Runtime environment

- Each project gets one isolated kernel container per compute environment it uses. Variables persist between cells; notebooks of the same project and environment share a container, and all containers share the project's working directory.
- The kernel container has CPU and memory limits. If memory runs out, the kernel crashes and restarts automatically, and the cell says "The kernel crashed (memory exceeded the N MB limit) and was restarted automatically. Previous variables have been cleared."
- An idle kernel is put to sleep after a while. Variables are lost; files written to the working directory are kept.
- The server limits how many kernels run at once. When the limit is reached, the least recently used kernel is put to sleep; if all are busy, you're told resources are insufficient.

:::warning Network access is PyPI only
By default the kernel has no network access. With the pip proxy enabled, the kernel **can reach PyPI only**: you can `pip install` packages (stored separately per environment, so reinstall after switching), but you can't download datasets or pretrained models, call external APIs or visit other sites. The R environment can't reach CRAN, so `install.packages()` doesn't work. Upload the data you need as project files or research materials first.
:::

When plotting with matplotlib, call `plt.show()` after drawing (or make the figure the cell's last expression) so the plot appears in the output. Files saved with `savefig` stay inside the kernel and don't show up in project files.

## Import and export

The **File** menu has:

- **Download (with outputs)**:

  | Format | Description |
  | --- | --- |
  | Notebook (.ipynb) | Opens directly in Jupyter / Colab / VS Code |
  | HTML | With outputs and plots, opens in a browser |
  | PDF | Print version, good for sending to an advisor |
  | Markdown | Images packed in a zip |
  | Python script (.py) | Markdown becomes comments |
  | Everything (.zip) | All of the above plus images |

- **Import .ipynb...**: replaces all current content with the .ipynb file, visible to everyone at once. Files can be up to 50 MB.
- **Version history...**: view and compare earlier versions.

## When an agent edits a notebook

When you ask an agent in a thread to write code or run an experiment, it can create a notebook, insert or replace cells and run them. When it changes an existing notebook, by default it doesn't write into the content directly; it creates a [change proposal](/guide/proposals) that you review in the notebook with "View changes", accepting or rejecting each item (project settings can switch this to direct writes). While an agent runs cells, the cell shows that Thinkloft is running it, and outputs appear live for everyone.

:::note Who can do what
All project members can open notebooks, see outputs and variables, and download exports. Editing cells, running, interrupting, restarting and importing .ipynb need edit access. Guests are read-only.
:::

## Costs

Running code in the kernel doesn't use credits. When an agent writes or runs a notebook, the agent's own model calls are billed like any thread; see [Credits and billing](/guide/billing).

## Common problems

- **"No Python kernel is configured on the server; editing only for now."** → This server has no Notebook kernel enabled. You can edit and export, but not run.
- **"The server doesn't have the image for this compute environment yet…"** → This environment isn't built on the server. Switch to another one, or ask the admin to add it to `KERNEL_ENVS` in the deploy config.
- **`ModuleNotFoundError`** → The current environment doesn't include that package. Search for it in the compute environment panel and switch to an environment that has it, or `pip install` it.
- **A research space Notebook step says only Python environments are supported** → The code a step uses to inject its inputs is Python, so notebooks in the R environment can't run as steps yet.
- **"The kernel exited unexpectedly and was restarted automatically. Previous variables have been cleared."** → The kernel crashed. Re-run the cells you need from the top.
- **"The kernel crashed (memory exceeded the N MB limit) and was restarted automatically. Previous variables have been cleared."** → The data is too large, or a loop keeps large objects around. Process data in batches, or `del` variables you no longer need.
- **".ipynb can't exceed 50 MB."** → Clear outputs before importing (embedded plots are often what makes the file large).
- **"Not a valid .ipynb file."** → The file isn't a JSON Jupyter notebook. Save it again from Jupyter.
- **"The cell to run does not exist; it may have been deleted."** → Someone just deleted the cell you tried to run. Refresh and select again.
- **pip install times out or fails to connect** → The kernel can only reach PyPI, so packages from GitHub or other sources can't be installed. Use the version published on PyPI.
- **A plot was drawn but no image appears in the output** → Don't use `matplotlib.use("Agg")`; call `plt.show()` after drawing.
