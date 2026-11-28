---
title: Notebook 内核与隔离
description: Notebook 的内核跑在哪里、计算环境（预装领域包的镜像）怎样锁版本和自检、每个课题的容器怎样隔离网络和资源、pip 为什么只能连 PyPI、执行队列与输出如何实时写进协同文档，以及内核崩溃、休眠与容量上限的处理
group: 科研能力
order: 540
updated: 2026-11-25
---

研协的 Notebook 是 Jupyter 式的实验笔记本：单元格内容是协同文档，多人和 agent 同时编辑；代码在服务器上的真实内核（Python 或 R）里执行，输出实时出现在每个打开它的人面前。Notebook 的入口在研究空间里，研究空间的运行编排见 [研究空间的运行与产物](/engineering/research)。

本页讲内核：它跑在哪、怎么隔离、怎么调度。代码在 `apps/server/src/modules/notebooks/`，内核镜像与网络规则在 `deploy/kernel/`、`deploy/pypi-proxy/`、`deploy/kernel-firewall.sh`。

::diagram[notebook-kernel]

## 总体结构

| 层 | 是什么 | 出处 |
| --- | --- | --- |
| 单元格内容 | 一个 Y.Doc：单元格数组（`id`、`type`、`source`、`outputs`、`execution_count`），外加 `kernel`（内核状态）和 `runs`（排队 / 运行中的单元格）两个 Map | `nbformat.ts` |
| 协同 | 与协同文档同一个 Hocuspocus（`/collab/:notebookId`） | [协同文档（CRDT）](/engineering/collab) |
| 调度 | 进程内的 `KernelManager`：每本 Notebook 一个内核会话、一条执行队列 | `kernel/manager.ts` |
| 会话 | 到 Jupyter Kernel Gateway 的一条 WebSocket，按消息的 parent id 把输出分给对应的执行 | `kernel/session.ts` |
| 宿主 | 生产：每个课题、每个用到的计算环境一个 Docker 容器；本地开发：共用一个现成的 Kernel Gateway | `kernel/host.ts` |
| 计算环境 | 七个预装领域包的镜像，锁文件固定版本，构建后自检 | `deploy/kernel/envs/`、`modules/notebooks/envs/` |

内核状态和运行状态都写在 Y.Doc 里，而不是另开一条推送通道：任何人打开 Notebook 就能看到“内核空闲 / 正在运行第几个单元格 / 谁点的运行”，断线重连后也自动对齐。

## 每个课题一个容器

`KERNEL_MODE=docker`（`docker-compose.yml` 的默认值）时，服务端通过 Docker Engine API 按课题建容器（`DockerHost`，`apps/server/src/modules/notebooks/kernel/host.ts`）：

| 资源 | 名字 | 说明 |
| --- | --- | --- |
| 容器 | `srh-kernel-<projectId>`（通用环境）、`srh-kernel-<projectId>-<环境>`（其他环境） | 跑 Kernel Gateway；同一课题、同一环境的 Notebook 共用，每本一个独立内核进程。通用环境沿用旧容器名，升级时不用迁移 |
| 网络 | `srh-kn-<projectId>` | 课题专属的 internal 网络，网卡名 `srhkn` + 课题 id 哈希前 10 位 |
| 数据卷 | `srh-nb-<projectId>` | 挂到 `/home/jovyan/work`，内核的工作目录，重启不丢 |

容器的运行参数：

| 限制 | 值 | 出处 |
| --- | --- | --- |
| CPU | 2 核（`KERNEL_CPUS`） | `config.ts` |
| 内存 | 2048 MB（`KERNEL_MEMORY_MB`） | `config.ts` |
| 进程数 | 512 | `host.ts` |
| 根文件系统 | 只读；`/tmp` 是 512 MB 的 tmpfs | `host.ts` |
| 共享内存 | 256 MB | `host.ts` |
| 用户 | uid 1000，`cap-drop ALL`，`no-new-privileges` | `host.ts` |
| 网关鉴权 | 建容器时生成 24 字节随机令牌，存在容器标签里 | `host.ts` |

内核镜像见下一节 [计算环境](#计算环境)。

镜像换了（升级重建）或 pip 代理设置变了，下次启动时重建容器，数据卷保留。课题归档时删除容器和专属网络（每课题一个网桥，不删会耗尽地址池），数据卷仍保留，恢复课题后文件还在（`reclaimProject`）。另有兜底清理：启动 1 分钟后一次、之后每 30 分钟一次，删掉课题已归档或已不存在的内核容器（`startSweeper`，`apps/server/src/modules/notebooks/kernel/manager.ts`）。

### 为什么按课题，而不是按用户或按 Notebook

- **按课题**对应权限边界：课题成员本来就能看到彼此的数据和文件，同一容器里的内核互相能看到工作目录是可接受的；不同课题之间必须隔开。
- 每本 Notebook 一个容器太重：一个课题常有十几本 Notebook，每个容器都要加载一遍科研栈。
- 课题内共享工作目录还有实际用处：一本 Notebook 处理好的数据存成文件，另一本直接读。

## 计算环境

每本 Notebook 选一个计算环境（`notebooks.env`，默认 `general`）；课题的默认环境存在 `notebook_project_settings.default_env`，新建 Notebook 不指定环境时用它。参考了 [tsingyuai/scientify](https://github.com/tsingyuai/scientify)（MIT）的做法：领域软件预装、锁版本、构建后自检，并把包清单交给 agent。

| 环境 | 语言 | 主要包 | 比共用底层多出（实测） |
| --- | --- | --- | --- |
| `general` 通用数据科学 | Python | scikit-learn、statsmodels、sympy | 102 MB |
| `social` 社会科学定量 | Python | statsmodels、linearmodels、pingouin、semopy、factor-analyzer、lifelines、pyreadstat、scikit-posthocs | 133 MB |
| `text` 文本与社会网络 | Python | jieba、snownlp、gensim、nltk + 语料、networkx、igraph、wordcloud | 212 MB |
| `bio` 生命医学 | Python | scanpy、anndata、pydeseq2、biopython、lifelines、leidenalg | 340 MB |
| `chem` 化学与材料 | Python | rdkit、ase、pymatgen、pyscf、mdanalysis | 413 MB |
| `ml` 机器学习 | Python | torch / torchvision（CPU）、transformers、xgboost-cpu、lightgbm | 916 MB |
| `r` R 统计 | R（IRkernel） | lme4、lmerTest、plm、lavaan、psych、ggplot2、haven、emmeans 等 23 个 | 约 453 MB（估算） |

「多出」是 2026-11-25 用 uv 按 Linux x86_64 / Python 3.12 把锁文件实际装一遍、量 site-packages 得到的；共用底层（Kernel Gateway、numpy、pandas、scipy、matplotlib、seaborn、pyarrow 等）是 524 MB，所有环境共享同一份镜像层，不重复占磁盘。R 环境的数字是按 Debian trixie 软件包的 `Installed-Size` 累加依赖闭包得到的估算。

### 镜像分层

一个 `Dockerfile` 用 `--build-arg ENV=<环境>` 构建所有环境（`deploy/kernel/Dockerfile`）：

:::steps
1. **共用层**：固定 digest 的 `python:3.12-slim-trixie`；`deploy/kernel/apt.lock` 里锁版本的中文字体（Noto CJK、文泉驿微米黑）和 tini；`uv pip install --no-deps -r envs/base.lock`；matplotlib 中文配置并预热字体缓存。这几层每个环境都一样，Docker 只存一份。
2. **环境层**：`envs/<环境>/requirements.lock`（完整依赖闭包、精确版本，`--no-deps` 安装，任何漏锁的依赖都会在自检里暴露）；可选的 `apt.lock`（R 环境）、`uv-args`（机器学习环境用 PyTorch 的 CPU 源）和 `post-install.sh`（文本环境下 NLTK 语料，R 环境注册 IRkernel）。
3. **自检层**：以内核用户（uid 1000）运行 `envs/<环境>/selftest.py`，任何一项失败构建就失败，旧镜像保持不变。
:::

锁文件由 `deploy/kernel/envs/refresh-locks.sh` 生成（`uv pip compile`，以 `base.lock` 为约束，保证每个环境的共用包版本一致）；改完锁文件运行 `node deploy/kernel/envs/gen-manifest.mjs`，把包清单写进 `apps/server/src/modules/notebooks/envs/manifest.generated.json`，界面和 agent 读这份清单。测试 `apps/server/test/notebooks/envs.test.ts` 检查清单与锁文件一致。

R 环境只用 Debian 官方仓库的 `r-cran-*` 二进制包（构建时可以用 `--build-arg DEBIAN_SNAPSHOT=<时间戳>` 固定到 snapshot.debian.org），不连 CRAN。不在 Debian 里的 fixest、modelsummary、performance、mediation 没有装。

### 自检

自检脚本共用一个小框架（`deploy/kernel/selftest/srh_selftest.py`），每个环境做三类检查：

| 检查 | 例子 |
| --- | --- |
| 导入 | 逐个 `import` 主要包并记下版本 |
| 小计算 | 社科：Cronbach's α、KMO / Bartlett / EFA、semopy CFA、HC3 稳健标准误、面板固定效应、Kaplan–Meier 与 Cox、读写 .sav / .dta；文本：jieba 分词、snownlp 情感、LDA、Word2Vec、Louvain / Leiden 社区发现；R：lmerTest、plm 的 Hausman 检验、lavaan CFA |
| 出图 | 画一张带中文标签的图，matplotlib 报告缺字形就算失败 |
| 内核 | 真的启动一个 Jupyter 内核执行一段代码 |

`deploy/kernel/build-env.sh` 先构建候选镜像，取出自检报告，压缩后写进镜像标签 `srh.env.report`，同时写 `srh.env.buildSeconds`，再把候选镜像改名为 `srh-kernel-<环境>:latest`。服务端从 Docker 读镜像标签和大小（`envs/service.ts`），界面显示「已自检 · 日期」、每一项的结果和自检画的图。

自检在开发阶段已经抓到一个真实问题：factor_analyzer 0.5.1（最新版）调用了 scikit-learn 1.8 删掉的参数，所以社科环境把 scikit-learn 锁在 1.7.x（`envs/social/requirements.in` 里写了原因）。

### 服务端与界面

| 端点 | 权限 | 说明 |
| --- | --- | --- |
| `GET /projects/:id/notebook-envs` | 成员、访客 | 七个环境、各自的自检状态和主要包，以及课题默认环境 |
| `GET /projects/:id/notebook-envs/:env` | 成员、访客 | 完整包清单、自检项、自检图 |
| `PUT /projects/:id/notebook-envs/default` | 负责人、导师 | 改课题默认环境 |
| `PATCH /projects/:id/notebooks/:id` `{ env }` | 可写成员 | 换环境：关闭内核、更新导出用的 kernelspec |

内核启动时按 Notebook 的环境选镜像和内核名（R 环境是 `ir`，跳过 Python 引导代码；`manager.ts`）。镜像不存在时报错并提示管理员在 `KERNEL_ENVS` 里加上这个环境；通用环境在新镜像没构建时回退到旧的 `KERNEL_IMAGE`。

agent 的 `read_notebook` 返回当前环境的主要包和用法提示，`edit_notebook` 新建时可以指定环境；运行结果里出现 `ModuleNotFoundError` 时会附上「哪个环境预装了这个包」（`apps/server/src/agents/tools/notebooks.ts`）。

### 构建与磁盘

部署脚本按 `.env` 的 `KERNEL_ENVS`（空格分隔，默认只有 `general`）逐个构建；某个环境构建或自检失败只打警告，旧镜像继续用（`deploy/deploy.sh`）。磁盘估算见 `deploy/kernel/README.md`。

## 网络隔离

内核要防的是两件事：访问到服务器内部的东西（数据库、应用接口、宿主机端口），以及成为对外的跳板。研协用三层叠加：

**第一层：internal 网络。** 课题网络建成 Docker 的 internal 网络（`KERNEL_ALLOW_INTERNET` 默认 `false`），没有默认路由，出不了外网。应用容器也接入这个网络才能连到内核；数据库不在上面。

**第二层：宿主机防火墙。** internal 网络里仍有应用容器，网关 IP 又是宿主机本身，所以内核原本能连到应用的端口和宿主机的 SSH、Web 端口。`deploy/kernel-firewall.sh` 用 iptables 按 `srhkn+` 网卡通配收紧（每次部署自动执行，新建课题的网络不用再跑）：

| 方向 | 规则 |
| --- | --- |
| 网桥内转发 | 只放行新连接到 `:8888`（应用 → 内核的 Kernel Gateway）和 `:3128`（内核 → pip 代理）；其余新连接丢弃，内核不能主动连应用或别的容器 |
| 发往宿主机 | 只放行回包；内核连不到宿主机任何端口 |
| IPv6 | 全部丢弃 |

**第三层：只放行 PyPI 的 pip 代理。** 装包是 Notebook 的刚需。研协没有开放外网，而是部署一个 tinyproxy 容器，白名单只有两个域名（`deploy/pypi-proxy/filter`）：

```text
^pypi\.org$
^files\.pythonhosted\.org$
```

代理只允许 HTTPS 的 443 端口，白名单之外的域名（包括应用、宿主机 IP、内网地址）一律拒绝（`deploy/pypi-proxy/tinyproxy.conf`）。启动内核时，应用把代理容器接入该课题的内核网络，别名 `pypi-proxy`，并给内核注入 `HTTP(S)_PROXY=http://pypi-proxy:3128`（`host.ts`）。内核网络本身仍是 internal，不走代理的流量照样出不去。

`pip install` 默认装到 `~/.local`，即课题数据卷，重启内核或容器后不用重装（`deploy/kernel/pip.conf`）。入口脚本在 Python 启动前就建好用户 site-packages 目录，否则第一次装完要重启内核才 import 得到（`deploy/kernel/srh-entrypoint.sh`）。pip 超时 30 秒、重试 3 次。

所以对用户的表述是：**Notebook 内核只能从 PyPI 装包，访问不了其他外网地址，也没有 GPU。** 需要外网数据时，把数据作为项目文件上传；需要 GPU 训练时在自己的服务器上跑，把日志传进课题再分析。整体安全边界见 [安全边界](/engineering/security)。

## 执行队列

```ts
enqueue(notebookId, cellIds, actor):
  去掉已在队列里或正在运行的单元格
  每个单元格分配 runId，写进 Y.Doc 的 runs：{ state: 'queued', by: actor }
  启动这本 Notebook 的 worker（已在跑就不重复启动）

work():                                         // 每本 Notebook 只有一个 worker
  while 队列非空:
    session = ensureSession()                   // 必要时启动内核；崩溃后等自动重启
    item = 队首
    runCell(item)
    if 内核崩了:      排队的单元格全部报错「这个单元格没有运行：…请重新运行。」
    elif 出错或中断:  排队的单元格全部取消                  // 与 Jupyter 一致
    每 5 秒持久化一次 Y.Doc
```

（`enqueueItems`、`work`，`apps/server/src/modules/notebooks/kernel/manager.ts`）

同一本 Notebook 串行执行，不同 Notebook 并行。成员和 agent 点运行进的是同一条队列：agent 用 `run_notebook_cells` 工具时，单元格排在成员已排的后面，等跑完（默认最多 180 秒，可设 5–600 秒）返回每个单元格的输出摘要（`apps/server/src/agents/tools/notebooks.ts`）。

研究空间的运行会传入“冻结代码”：执行时不读单元格的实时内容，而是用启动那一刻固定下来的源码，保证运行记录与代码对得上（`enqueueFrozen`）。普通 Notebook 执行仍读实时内容。

### 输出怎样流到每个人

`runCell` 执行前清空该单元格的旧输出、把 `runs` 标成 running；执行中收到的输出先攒一批，**每 50 ms 写一次 Yjs 事务**，避免每个 `print` 一次事务（`runCell`）。处理细节（`apps/server/src/modules/notebooks/kernel/output.ts`）：

| 情形 | 处理 |
| --- | --- |
| 连续的同名流输出（stdout / stderr） | 合并成一条，与 Jupyter 前端一致 |
| `\r` 回车 | 按终端语义覆盖同一行，tqdm 进度条原地刷新 |
| 单条流输出超过 1000000 字符 | 保留尾部，前面写明省略了多少字符（`MAX_STREAM_CHARS`） |
| `clear_output(wait=True)` | 等下一条输出到来时再清空，避免闪烁 |
| `update_display_data` | 在整本里找同 `display_id` 的输出原地替换 |

输出写进 Y.Doc，持久化走协同层的防抖落库，worker 另外每 5 秒主动持久化一次，长时间运行的单元格中途刷新页面也能看到已有输出。

### 内核里预置的东西

Python 环境的内核启动时静默执行一段引导代码（`KERNEL_STARTUP_CODE`，`apps/server/src/modules/notebooks/kernel/session.ts`）：

- 注入 `srh` 模块：`srh.log_param('lr', 3e-4)`、`srh.log_metric('acc', 0.91)` 以一种专用 MIME 输出参数和指标，服务端识别后交给研究空间记录；
- `%matplotlib inline`，图片格式固定为 PNG；
- 把 `tqdm.auto` 换成文本进度条——ipywidgets 进度条走 comm 消息，研协前端不渲染，看起来会一直卡在 0%。镜像的 IPython 启动脚本里也做了同样的替换（`deploy/kernel/startup/00-srh-tqdm.py`）。

Notebook 不支持 `input()` 交互输入，调用时报 `StdinNotImplementedError`：“Notebook 暂不支持 input() 交互输入，请把值直接写在代码里”。

变量查看器也是静默执行一段代码，列出用户变量的类型、形状、大小和 200 字符以内的摘要，最多 500 个（`VARIABLES_CODE`）。内核正忙时只等 2 秒，空闲时等 15 秒，不让界面卡住（`variables`）。

## 崩溃、OOM 与自动重启

内核进程可能因为内存超限被杀。会话层识别四种“内核没了”（`KernelDiedError`，`session.ts`）：

| 类型 | 含义 |
| --- | --- |
| `restarting` | 网关报告内核正在自动重启（通常是内存超限） |
| `dead` | 网关报告内核已死或不存在 |
| `disconnected` | 到网关的 WebSocket 断开（容器被杀、网关重启） |
| `lost` | 网关说内核空闲，但我们的执行请求一直没有回复 |

消息可能丢，所以执行期间还有看门狗：每 15 秒向网关问一次内核状态；网关连续 3 次说内核空闲或刚启动、而我们的请求还没回复，就判定请求丢了（`watchdogMs`、`LOST_STRIKES`，`manager.ts`）。

判定是不是内存超限：启动内核时记下容器 cgroup 的 `oom_kill` 计数，崩溃后再读一次，变大了就是 OOM；`docker inspect` 的 `OOMKilled` 作补充（`detectOom`、`oomState`）。之所以看 cgroup 计数，是因为内核进程被杀时容器本身通常还活着（PID 1 是 tini 和网关）。

崩溃后的处理（`onKernelDied`）：

:::steps
1. 内核状态广播成「正在重启」。
2. 正在运行的单元格写一条错误输出：“内核已崩溃（内存超过上限 2048 MB），已自动重启，之前的变量已清空。”或“内核意外退出，已自动重启，之前的变量已清空。”
3. 排队的单元格全部报错并要求重新运行，不自动续跑——变量已经清空，盲目续跑只会连锁报错。
4. 关掉旧内核，自动启动新内核；说明文字保留在内核状态里，直到下一个单元格开始运行。
:::

「中断内核」先确认内核还活着：网关说它在重启或已死，就按崩溃处理；内核已不存在则直接重启（`interrupt`）。

## 容量与休眠

服务器内存有限，几个人同时跑大数据集就可能把机器拖垮。两条机制：

**同时运行的内核数上限**（`KERNEL_MAX_RUNNING`，默认 3）。启动新内核时如果已到上限，先休眠一个最久没用、也没在执行、队列为空的内核：关掉进程、变量清空，在它的 Notebook 里留言“为了给其他 Notebook 腾出资源，这个内核已自动休眠，变量已清空；重新运行单元格会自动启动。”所有内核都在忙时报错：“资源不足：服务器上已有 3 个内核在运行，而且都在执行代码。请等别人的单元格跑完再试，或在用完的 Notebook 里点「内核 → 关闭」。”（`makeRoom`、`sleep`，`manager.ts`）

名额检查和占位之间不能有 `await`，否则并发启动会一起越过上限——代码里专门写了这条约束（`ensureSession`）。

**空闲回收**（`KERNEL_IDLE_MINUTES`，默认 60）。课题的内核超过 60 分钟没有执行、也没有在跑的单元格，就关掉这个课题的所有内核并停掉容器，释放内存（`IdleReaper`）。某课题最后一个内核被休眠时容器也一起停。

## 本地开发模式

`KERNEL_MODE=gateway` 时所有课题共用 `KERNEL_GATEWAY_URL` 指向的一个本地 Kernel Gateway，没有容器隔离，只用于开发（`GatewayHost`）。`KERNEL_MODE=none`（代码默认值）时 Notebook 只能编辑不能运行，界面提示「服务器还没有配置 Python 内核，暂时只能编辑。」，agent 的 `run_notebook_cells` 工具也不出现。

## 导出

`GET …/notebooks/:id/export?format=` 支持 `ipynb`、`py`、`md`、`html`、`pdf`、`zip`（打包全部格式和图片目录），全部带运行结果和图。PDF 由应用容器里的无头 Chromium 打印 HTML 得到，打印时关闭 JavaScript、离线进行（`apps/server/src/modules/notebooks/export.ts`、`Dockerfile`）。

## 常见问题

**`ModuleNotFoundError`。** 当前计算环境没有这个包。在 Notebook 工具栏点内核标签搜一下，换到预装它的环境；或者 `pip install`（只能装 PyPI 上的；通用环境装在 `~/.local`，其他环境按环境分开存放在 `~/.local/envs/<环境>`）。

**`pip install` 某个包失败。** 内核只能访问 PyPI。包需要从 GitHub 或其他源下载（例如某些 `setup.py` 里会下载额外文件）时会失败；改用 PyPI 上的发行版，或把需要的文件作为项目文件上传。

**跑着跑着提示内核已崩溃、变量清空。** 多半是内存超过 2048 MB。分块读数据、及时 `del` 大对象，或降低数据精度。

**内核被“自动休眠”了。** 服务器上同时运行的内核到了上限，你的内核最久没用，被腾给了别人。重新运行单元格会自动启动，之前的变量需要重算。

**图没显示出来。** 不要用 `matplotlib.use("Agg")`；画完调用 `plt.show()`，或让 figure 作为单元格最后一个表达式。`savefig` 存的文件只在内核的工作目录里，项目文件里看不到。
