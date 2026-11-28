---
title: Notebook kernels and isolation
description: Where a notebook's kernel runs, how compute environments (images with a field's packages preinstalled) pin versions and self-check, how per-project containers isolate network and resources, why pip can only reach PyPI, how the execution queue and outputs are written into the collaborative document in real time, and how kernel crashes, sleeping and capacity limits are handled
group: Research Capabilities
order: 540
updated: 2026-11-25
---

Thinkloft notebooks are Jupyter-style lab notebooks: cell content is a collaborative document that several people and agents edit at once; code runs in a real kernel (Python or R) on the server, and outputs appear in real time for everyone who has the notebook open. Notebooks are reached from research spaces; run orchestration in research spaces is covered in [Research space runs and artifacts](/engineering/research).

This page covers the kernel: where it runs, how it is isolated and how it is scheduled. The code is in `apps/server/src/modules/notebooks/`; the kernel image and network rules are in `deploy/kernel/`, `deploy/pypi-proxy/` and `deploy/kernel-firewall.sh`.

::diagram[notebook-kernel]

## Overall structure

| Layer | What it is | Source |
| --- | --- | --- |
| Cell content | One Y.Doc: an array of cells (`id`, `type`, `source`, `outputs`, `execution_count`), plus two Maps, `kernel` (kernel state) and `runs` (queued / running cells) | `nbformat.ts` |
| Collaboration | The same Hocuspocus as collaborative documents (`/collab/:notebookId`) | [Collaborative documents (CRDT)](/engineering/collab) |
| Scheduling | An in-process `KernelManager`: one kernel session and one execution queue per notebook | `kernel/manager.ts` |
| Session | One WebSocket to the Jupyter Kernel Gateway; outputs are routed to the matching execution by the message's parent id | `kernel/session.ts` |
| Host | Production: one Docker container per project and compute environment in use; local development: one shared, pre-existing Kernel Gateway | `kernel/host.ts` |
| Compute environments | Seven images with a field's packages preinstalled, pinned by lock files and self-checked after each build | `deploy/kernel/envs/`, `modules/notebooks/envs/` |

Kernel state and run state are both written into the Y.Doc rather than pushed over a separate channel: anyone who opens the notebook sees "kernel idle / which cell is running / who clicked run", and everything realigns automatically after a reconnect.

## One container per project

With `KERNEL_MODE=docker` (the default in `docker-compose.yml`), the server creates containers per project through the Docker Engine API (`DockerHost`, `apps/server/src/modules/notebooks/kernel/host.ts`):

| Resource | Name | Notes |
| --- | --- | --- |
| Container | `srh-kernel-<projectId>` (general environment), `srh-kernel-<projectId>-<env>` (other environments) | Runs the Kernel Gateway; shared by the notebooks of one project and environment, each with its own kernel process. The general environment keeps the old container name, so upgrades need no migration |
| Network | `srh-kn-<projectId>` | A project-only internal network; the interface name is `srhkn` plus the first 10 characters of a hash of the project id |
| Volume | `srh-nb-<projectId>` | Mounted at `/home/jovyan/work`, the kernel's working directory; survives restarts |

Container runtime settings:

| Limit | Value | Source |
| --- | --- | --- |
| CPU | 2 cores (`KERNEL_CPUS`) | `config.ts` |
| Memory | 2048 MB (`KERNEL_MEMORY_MB`) | `config.ts` |
| Processes | 512 | `host.ts` |
| Root filesystem | Read-only; `/tmp` is a 512 MB tmpfs | `host.ts` |
| Shared memory | 256 MB | `host.ts` |
| User | uid 1000, `cap-drop ALL`, `no-new-privileges` | `host.ts` |
| Gateway auth | A random 24-byte token generated when the container is created, stored in a container label | `host.ts` |

Kernel images are described in [Compute environments](#compute-environments) below.

When the image changes (an upgrade rebuild) or the pip proxy settings change, the container is recreated on the next start and the volume is kept. When a project is archived, its container and dedicated network are deleted (one bridge per project; not deleting them would exhaust the address pool), but the volume is kept, so the files are still there when the project is restored (`reclaimProject`). There is also a fallback cleanup: once 1 minute after startup and then every 30 minutes, it deletes kernel containers whose project is archived or no longer exists (`startSweeper`, `apps/server/src/modules/notebooks/kernel/manager.ts`).

### Why per project, not per user or per notebook

- **Per project** matches the permission boundary: project members can already see each other's data and files, so it is acceptable for kernels in the same container to see each other's working directory; different projects must be kept apart.
- One container per notebook is too heavy: a project often has a dozen or more notebooks, and every container would load the scientific stack again.
- A shared working directory within a project is also practically useful: one notebook saves processed data to a file, and another reads it directly.

## Compute environments

Each notebook picks a compute environment (`notebooks.env`, default `general`). The project default is stored in `notebook_project_settings.default_env` and applies when a notebook is created without one. The approach follows [tsingyuai/scientify](https://github.com/tsingyuai/scientify) (MIT): preinstall domain software, pin versions, self-check after the build, and give the package list to the agent.

| Environment | Language | Key packages | Extra over the shared base (measured) |
| --- | --- | --- | --- |
| `general` General data science | Python | scikit-learn, statsmodels, sympy | 102 MB |
| `social` Quantitative social science | Python | statsmodels, linearmodels, pingouin, semopy, factor-analyzer, lifelines, pyreadstat, scikit-posthocs | 133 MB |
| `text` Text & social networks | Python | jieba, snownlp, gensim, nltk + corpora, networkx, igraph, wordcloud | 212 MB |
| `bio` Life & medical sciences | Python | scanpy, anndata, pydeseq2, biopython, lifelines, leidenalg | 340 MB |
| `chem` Chemistry & materials | Python | rdkit, ase, pymatgen, pyscf, mdanalysis | 413 MB |
| `ml` Machine learning | Python | torch / torchvision (CPU), transformers, xgboost-cpu, lightgbm | 916 MB |
| `r` R statistics | R (IRkernel) | lme4, lmerTest, plm, lavaan, psych, ggplot2, haven, emmeans and others, 23 in all | about 453 MB (estimate) |

The "extra" column was measured on 2026-11-25 by installing each lock file with uv for Linux x86_64 / Python 3.12 and measuring site-packages. The shared base (Kernel Gateway, numpy, pandas, scipy, matplotlib, seaborn, pyarrow and so on) is 524 MB and is one set of image layers shared by every environment, so it isn't stored twice. The R figure is an estimate that sums the `Installed-Size` of the Debian trixie dependency closure.

### Image layers

One `Dockerfile` builds every environment with `--build-arg ENV=<env>` (`deploy/kernel/Dockerfile`):

:::steps
1. **Shared layers**: `python:3.12-slim-trixie` pinned by digest; CJK fonts (Noto CJK, WenQuanYi Micro Hei) and tini at the versions in `deploy/kernel/apt.lock`; `uv pip install --no-deps -r envs/base.lock`; matplotlib Chinese font config with a pre-warmed font cache. These layers are identical across environments, so Docker stores them once.
2. **Environment layers**: `envs/<env>/requirements.lock` (the full dependency closure at exact versions, installed with `--no-deps`, so any dependency missing from the lock surfaces in the self-check); optional `apt.lock` (R), `uv-args` (the PyTorch CPU index for machine learning) and `post-install.sh` (NLTK corpora for text, IRkernel registration for R).
3. **Self-check layer**: runs `envs/<env>/selftest.py` as the kernel user (uid 1000). Any failed check fails the build and the old image stays in place.
:::

Lock files are generated by `deploy/kernel/envs/refresh-locks.sh` (`uv pip compile` constrained by `base.lock`, so shared packages have the same version in every environment). After changing a lock file, run `node deploy/kernel/envs/gen-manifest.mjs` to write the package list into `apps/server/src/modules/notebooks/envs/manifest.generated.json`, which the UI and agent read. The test `apps/server/test/notebooks/envs.test.ts` checks that this list matches the lock files.

The R environment uses only `r-cran-*` binaries from the official Debian repository (the build can pin them to snapshot.debian.org with `--build-arg DEBIAN_SNAPSHOT=<timestamp>`) and never contacts CRAN. fixest, modelsummary, performance and mediation aren't in Debian, so they aren't included.

### Self-check

The self-check scripts share a small framework (`deploy/kernel/selftest/srh_selftest.py`). Each environment runs these kinds of checks:

| Check | Examples |
| --- | --- |
| Imports | `import` each key package and record its version |
| Small computations | Social science: Cronbach's α, KMO / Bartlett / EFA, semopy CFA, HC3 robust standard errors, panel fixed effects, Kaplan–Meier and Cox, reading and writing .sav / .dta. Text: jieba segmentation, snownlp sentiment, LDA, Word2Vec, Louvain / Leiden communities. R: lmerTest, the plm Hausman test, lavaan CFA |
| Figure | Draw a plot with Chinese labels; a missing-glyph warning from matplotlib fails the check |
| Kernel | Actually start a Jupyter kernel and run code in it |

`deploy/kernel/build-env.sh` builds a candidate image, reads its self-check report, compresses it into the image label `srh.env.report` along with `srh.env.buildSeconds`, then retags the candidate as `srh-kernel-<env>:latest`. The server reads image labels and size from Docker (`envs/service.ts`), and the UI shows "Self-checked · date", each check's result and the figure.

The self-check already caught a real problem during development: factor_analyzer 0.5.1 (the latest release) calls a parameter that scikit-learn 1.8 removed, so the social science environment pins scikit-learn to 1.7.x (the reason is noted in `envs/social/requirements.in`).

### Server and UI

| Endpoint | Access | Notes |
| --- | --- | --- |
| `GET /projects/:id/notebook-envs` | Members, guests | The seven environments with their self-check status and key packages, plus the project default |
| `GET /projects/:id/notebook-envs/:env` | Members, guests | Full package list, checks and the self-check figure |
| `PUT /projects/:id/notebook-envs/default` | Owners, advisors | Change the project default |
| `PATCH /projects/:id/notebooks/:id` `{ env }` | Members with edit access | Switch environment: shuts down the kernel and updates the kernelspec used for export |

When a kernel starts, the image and kernel name come from the notebook's environment (R uses `ir` and skips the Python bootstrap code; `manager.ts`). If the image doesn't exist, the error tells the admin to add the environment to `KERNEL_ENVS`; the general environment falls back to the old `KERNEL_IMAGE` until its new image is built.

The agent's `read_notebook` returns the current environment's key packages and usage hints, and `edit_notebook` can choose an environment when creating a notebook. When a run hits `ModuleNotFoundError`, the result says which environments preinstall that package (`apps/server/src/agents/tools/notebooks.ts`).

### Builds and disk

The deploy script builds each environment listed in `KERNEL_ENVS` in `.env` (space-separated, default `general` only). If one fails to build or self-check, it logs a warning and the old image stays in use (`deploy/deploy.sh`). Disk estimates are in `deploy/kernel/README.md`.

## Network isolation

The kernel has to be prevented from two things: reaching anything inside the server (the database, application APIs, host ports), and becoming a stepping stone to the outside. Thinkloft stacks three layers:

**Layer 1: an internal network.** The project network is created as a Docker internal network (`KERNEL_ALLOW_INTERNET` defaults to `false`), with no default route and no way out to the internet. The application container also joins this network so it can reach the kernel; the database is not on it.

**Layer 2: host firewall.** The internal network still contains the application container, and the gateway IP is the host itself, so the kernel could otherwise reach the application's ports and the host's SSH and web ports. `deploy/kernel-firewall.sh` tightens this with iptables using the `srhkn+` interface wildcard (run automatically on every deploy; networks for new projects don't need it to be rerun):

| Direction | Rule |
| --- | --- |
| Forwarding within the bridge | Only new connections to `:8888` (application → the kernel's Kernel Gateway) and `:3128` (kernel → pip proxy) are allowed; all other new connections are dropped, so the kernel cannot initiate connections to the application or other containers |
| To the host | Only return packets are allowed; the kernel cannot reach any host port |
| IPv6 | All dropped |

**Layer 3: a pip proxy that only allows PyPI.** Installing packages is essential in a notebook. Instead of opening the internet, Thinkloft deploys a tinyproxy container whose allowlist has just two domains (`deploy/pypi-proxy/filter`):

```text
^pypi\.org$
^files\.pythonhosted\.org$
```

The proxy only allows HTTPS on port 443; any domain outside the allowlist (including the application, the host IP and internal addresses) is refused (`deploy/pypi-proxy/tinyproxy.conf`). When a kernel starts, the application attaches the proxy container to that project's kernel network with the alias `pypi-proxy`, and injects `HTTP(S)_PROXY=http://pypi-proxy:3128` into the kernel (`host.ts`). The kernel network itself is still internal, so traffic that doesn't go through the proxy still cannot get out.

`pip install` installs into `~/.local` by default, i.e. the project volume, so packages don't need reinstalling after a kernel or container restart (`deploy/kernel/pip.conf`). The entrypoint script creates the user site-packages directory before Python starts; otherwise the first install could not be imported until the kernel was restarted (`deploy/kernel/srh-entrypoint.sh`). pip has a 30-second timeout and 3 retries.

So what we tell users is: **notebook kernels can only install packages from PyPI, cannot reach any other internet address, and have no GPU.** If you need data from the internet, upload it as a project file; if you need GPU training, run it on your own server and bring the logs into the project for analysis. The overall security boundary is described in [Security boundaries](/engineering/security).

## Execution queue

```ts
enqueue(notebookId, cellIds, actor):
  drop cells that are already queued or running
  give each cell a runId and write it into the Y.Doc's runs: { state: 'queued', by: actor }
  start this notebook's worker (not started again if already running)

work():                                         // only one worker per notebook
  while the queue is not empty:
    session = ensureSession()                   // start the kernel if needed; after a crash, wait for the automatic restart
    item = head of the queue
    runCell(item)
    if the kernel crashed:   every queued cell gets the error "This cell did not run: … Please run it again."
    elif error or interrupt: every queued cell is cancelled                  // same as Jupyter
    persist the Y.Doc every 5 seconds
```

(`enqueueItems`, `work`, `apps/server/src/modules/notebooks/kernel/manager.ts`)

Cells within one notebook run serially; different notebooks run in parallel. Members and agents clicking run feed the same queue: when an agent uses the `run_notebook_cells` tool, its cells are queued after the ones members already queued, and it waits for them to finish (by default at most 180 seconds, configurable from 5 to 600 seconds) before returning an output summary for each cell (`apps/server/src/agents/tools/notebooks.ts`).

Runs from research spaces pass in "frozen code": execution does not read the cell's live content but uses the source fixed at the moment the run started, so the run record matches the code (`enqueueFrozen`). Ordinary notebook execution still reads live content.

### How output reaches everyone

Before executing, `runCell` clears the cell's old outputs and marks `runs` as running; outputs received during execution are batched and **written in one Yjs transaction every 50 ms**, rather than one transaction per `print` (`runCell`). Handling details (`apps/server/src/modules/notebooks/kernel/output.ts`):

| Case | Handling |
| --- | --- |
| Consecutive stream outputs with the same name (stdout / stderr) | Merged into one, as in the Jupyter frontend |
| `\r` carriage return | Overwrites the same line with terminal semantics, so tqdm progress bars update in place |
| A single stream output over 1000000 characters | The tail is kept, prefixed with how many characters were omitted (`MAX_STREAM_CHARS`) |
| `clear_output(wait=True)` | The clear is delayed until the next output arrives, to avoid flicker |
| `update_display_data` | Finds the output with the same `display_id` anywhere in the notebook and replaces it in place |

Outputs are written into the Y.Doc and persisted through the collaboration layer's debounced save; the worker additionally persists on its own every 5 seconds, so refreshing the page in the middle of a long-running cell still shows the output so far.

### What is preloaded in the kernel

When a Python kernel starts, it silently runs a piece of bootstrap code (`KERNEL_STARTUP_CODE`, `apps/server/src/modules/notebooks/kernel/session.ts`):

- It injects the `srh` module: `srh.log_param('lr', 3e-4)` and `srh.log_metric('acc', 0.91)` emit parameters and metrics with a dedicated MIME type, which the server recognizes and hands to the research space for recording;
- `%matplotlib inline`, with the image format fixed to PNG;
- It replaces `tqdm.auto` with a text progress bar — ipywidgets progress bars use comm messages, which the Thinkloft frontend does not render, so they would appear stuck at 0%. The image's IPython startup script makes the same replacement (`deploy/kernel/startup/00-srh-tqdm.py`).

Notebooks don't support interactive `input()`; calling it raises `StdinNotImplementedError`: "Notebooks do not support interactive input() yet. Write the value directly in your code."

The variable viewer also silently runs a piece of code that lists the type, shape, size and a summary of up to 200 characters for user variables, at most 500 of them (`VARIABLES_CODE`). When the kernel is busy it waits only 2 seconds, and 15 seconds when idle, so the UI doesn't hang (`variables`).

## Crashes, OOM and automatic restart

The kernel process may be killed for exceeding its memory limit. The session layer recognizes four kinds of "the kernel is gone" (`KernelDiedError`, `session.ts`):

| Type | Meaning |
| --- | --- |
| `restarting` | The gateway reports the kernel is restarting automatically (usually a memory overrun) |
| `dead` | The gateway reports the kernel is dead or doesn't exist |
| `disconnected` | The WebSocket to the gateway closed (container killed, gateway restarted) |
| `lost` | The gateway says the kernel is idle, but our execute request never got a reply |

Messages can get lost, so there is also a watchdog during execution: every 15 seconds it asks the gateway for the kernel state; if the gateway says 3 times in a row that the kernel is idle or just started while our request has still not been answered, the request is judged lost (`watchdogMs`, `LOST_STRIKES`, `manager.ts`).

Deciding whether it was an out-of-memory kill: when the kernel starts, the container cgroup's `oom_kill` count is recorded; after a crash it is read again, and if it went up it was an OOM; `docker inspect`'s `OOMKilled` is a supplementary signal (`detectOom`, `oomState`). The cgroup count is used because when the kernel process is killed, the container itself is usually still alive (PID 1 is tini and the gateway).

Handling after a crash (`onKernelDied`):

:::steps
1. The kernel state is broadcast as "Restarting".
2. The running cell gets an error output: "The kernel crashed (memory exceeded the 2048 MB limit) and was restarted automatically. Previous variables have been cleared." or "The kernel exited unexpectedly and was restarted automatically. Previous variables have been cleared."
3. All queued cells get an error and are asked to run again; they don't resume automatically — the variables have been cleared, so blindly continuing would only cause a chain of errors.
4. The old kernel is shut down and a new one started automatically; the explanation stays in the kernel state until the next cell starts running.
:::

**Interrupt kernel** first checks that the kernel is still alive: if the gateway says it is restarting or dead, it is handled as a crash; if the kernel no longer exists, it is simply restarted (`interrupt`).

## Capacity and sleeping

Server memory is limited, and a few people running large datasets at once could bring the machine down. There are two mechanisms:

**A cap on concurrently running kernels** (`KERNEL_MAX_RUNNING`, default 3). If the cap has been reached when a new kernel starts, one kernel that has been unused the longest, is not executing and has an empty queue is put to sleep first: its process is shut down, its variables cleared, and a message is left in its notebook: "To free up resources for other notebooks, this kernel was put to sleep automatically and its variables were cleared. Running a cell again will restart it." When all kernels are busy, the error is: "Insufficient resources: 3 kernels are already running on the server, all executing code. Wait for others' cells to finish and try again, or click 'Kernel → Shut down' in notebooks you are done with." (`makeRoom`, `sleep`, `manager.ts`)

There must be no `await` between checking for a free slot and taking it, otherwise concurrent starts would all exceed the cap together — the code explicitly documents this constraint (`ensureSession`).

**Idle reclaim** (`KERNEL_IDLE_MINUTES`, default 60). When a project's kernels have had no execution and no running cell for over 60 minutes, all kernels of that project are shut down and the container is stopped to free memory (`IdleReaper`). When the last kernel of a project is put to sleep, the container is stopped too.

## Local development mode

With `KERNEL_MODE=gateway`, all projects share one local Kernel Gateway pointed to by `KERNEL_GATEWAY_URL`, with no container isolation; this is for development only (`GatewayHost`). With `KERNEL_MODE=none` (the code default), notebooks can be edited but not run; the UI shows "No Python kernel is configured on the server; editing only for now.", and the agent's `run_notebook_cells` tool does not appear.

## Export

`GET …/notebooks/:id/export?format=` supports `ipynb`, `py`, `md`, `html`, `pdf` and `zip` (all formats plus the image directory bundled together), all including outputs and figures. The PDF is produced by headless Chromium in the application container printing the HTML, with JavaScript disabled and fully offline (`apps/server/src/modules/notebooks/export.ts`, `Dockerfile`).

## FAQ

**`ModuleNotFoundError`.** The current compute environment doesn't have that package. Click the kernel label in the notebook toolbar to search for it and switch to an environment that has it, or `pip install` it (PyPI only; the general environment installs into `~/.local`, other environments into `~/.local/envs/<env>`).

**`pip install` fails for some package.** The kernel can only reach PyPI. Packages that need to download from GitHub or other sources (for example, some `setup.py` files download extra files) will fail; use a distribution published on PyPI instead, or upload the needed files as project files.

**Partway through a run, it says the kernel crashed and variables were cleared.** Most likely memory went over 2048 MB. Read data in chunks, `del` large objects promptly, or lower the data precision.

**My kernel was "put to sleep automatically".** The number of kernels running at once on the server hit the cap, and yours had been unused the longest, so its slot was given to someone else. Running a cell again starts it automatically; earlier variables need to be recomputed.

**The plot doesn't show.** Don't use `matplotlib.use("Agg")`; call `plt.show()` after plotting, or make the figure the last expression in the cell. Files saved with `savefig` live only in the kernel's working directory and don't appear in project files.
