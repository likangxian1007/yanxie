---
slug: research-code-structure
name: 科研代码仓库结构
nameEn: Research code repository structure
summary: 搭建或整理科研代码仓库的目录、环境、配置、测试与文档，便于协作和开源
summaryEn: Set up or tidy a research repo layout, environment, configs, tests and docs for sharing
description: 当新课题要建代码仓库、已有代码散乱需要整理、多人协作同一套代码，或准备随论文开源代码时加载：给出目录结构、环境锁定、配置与脚本分离、数据与产物管理、最小测试、README 与许可证规范。
category: compute
group: 算法与代码
disciplines: [cs, eng, general]
stages: [execute, publish]
version: 1
---

## 什么时候用

- 课题刚开始写代码，想一开始就把结构定好。
- 现有代码是一堆笔记本和 `final_v2_new.py`，换人接手或几个月后自己都跑不起来。
- 组里多人共用代码，需要统一约定。
- 论文投稿或录用后要开源代码（可用性声明见 `data-availability-statement`）。

## 你需要准备

缺哪项就问成员，不要猜：

1. 主要语言与框架：Python（PyTorch、JAX、scikit-learn）、R、MATLAB、Julia、C++ 或 Fortran 求解器等。
2. 现有代码位置与大致组成（list_files、read_file 查看）。
3. 数据：规模、存放位置、能否公开、是否有隐私限制。
4. 运行环境：个人电脑、实验室服务器、HPC 集群（见 `hpc-slurm`）。
5. 是否计划开源、目标许可证。

## 步骤

1. **定目录结构**。以 Python 项目为例（可参考 Cookiecutter Data Science 的约定）：
   - `src/<包名>/`：可复用的核心代码（模型、数据加载、损失、评测），用 `pyproject.toml` 安装为可编辑包（`pip install -e .`），避免到处改 `sys.path`；
   - `configs/`：实验配置（YAML 或 Hydra），见 `ml-experiment-tracking`；
   - `scripts/`：入口脚本（`train.py`、`evaluate.py`、`make_figures.py`），只做参数解析和调用，不写核心逻辑；
   - `notebooks/`：探索与作图，按 `01-数据探索.ipynb` 编号；笔记本里沉淀出的函数要移入 `src/`；
   - `data/`：`raw/`（只读原始数据）、`processed/`（脚本生成），不纳入 git；
   - `results/` 或 `runs/`：运行产物，不纳入 git；
   - `tests/`：测试；
   - `README.md`、`LICENSE`、`CITATION.cff`、环境文件。
   R 项目可用 RStudio Project 加 `renv`，MATLAB 项目用 `+包名` 目录与 `startup.m` 设置路径，仿真项目可把算例目录按 `cases/<算例名>/` 组织。
2. **锁定环境**。Python 用 `environment.yml`（conda、mamba）或 `pyproject.toml` 加锁文件（uv、poetry），写明 Python 与 CUDA 版本；R 用 `renv::snapshot()`；需要系统级依赖时提供 Dockerfile 或 Apptainer 定义文件。记录在哪台机器上验证过。
3. **配置与代码分离**。路径、超参、随机种子都从配置读入；绝对路径（如 `C:\Users\...`、`/home/...`）一律改为配置项或环境变量。
4. **数据与大文件管理**。`.gitignore` 排除数据、checkpoint、日志和笔记本输出；大文件用 DVC、git-lfs 或数据仓库（Zenodo、Figshare、机构库）管理；提供 `scripts/download_data.sh` 或说明获取方式。原始数据只读，所有处理通过脚本生成，保证可追溯。
5. **代码质量的最低要求**。用格式化与静态检查工具（Python 用 `ruff`、`black`，R 用 `styler`、`lintr`），配 `pre-commit` 在提交时自动执行；关键函数写类型标注与文档字符串；随机种子统一由一个函数设置。
6. **最小测试**。不要求覆盖率，但至少包括：数据加载输出形状与类型、指标函数在手算小例子上的结果、模型前向能跑通、一个几分钟内跑完的端到端冒烟测试（极小数据、几步训练）。用 `pytest` 组织，可接入 GitHub Actions 等持续集成。
7. **文档**。README 至少包含：项目一句话介绍、环境安装、数据获取、复现论文每个主要表格和图的命令（表号 → 命令 → 预计耗时与硬件）、目录说明、引用方式与许可证。代码许可证常用 MIT、BSD-3-Clause、Apache-2.0；数据与代码许可证分开写；依赖了 GPL 代码时注意传染性，许可证选择用 ask_decision 交成员决定。
8. **协作约定**。多人共用仓库时约定分支策略：`main` 只放能跑通的代码，个人实验在各自分支上进行，合并前跑冒烟测试；提交信息写清改了什么、为什么改；论文每个版本对应的代码打 tag（如 `paper-v1`、`camera-ready`），以便日后准确复现投稿时的结果。笔记本提交前清除输出（`nbstripout`），减少合并冲突。
9. **整理已有代码的迁移顺序**。先建目录和环境文件，把能跑的入口迁到 `scripts/`，再逐步把重复代码提取到 `src/`；每迁移一步就用冒烟测试确认结果不变（同 seed 下指标一致）。不要一次性大重写。
10. **约定落地**。把目录与规范写成课题文档，用 memory_write 记入项目记忆；用 todo_add 把迁移步骤加入进度清单。

## 产出物

- 课题文档「代码仓库规范」（create_document）：目录树、各目录职责、环境与依赖管理方式、命名与提交约定、测试要求、开源清单；
- 可直接使用的模板文件内容：`.gitignore`、`pyproject.toml` 或 `environment.yml`、`.pre-commit-config.yaml`、README 骨架、`CITATION.cff`；
- 已有代码的迁移计划与进度清单。

## 检查清单

- [ ] 核心代码、入口脚本、配置、笔记本分开存放
- [ ] 环境文件锁定了语言、框架与 CUDA 版本
- [ ] 代码中没有硬编码的绝对路径和个人凭据
- [ ] 数据与大文件不进 git，有获取说明
- [ ] 至少有冒烟测试和指标函数测试
- [ ] README 写明复现每个主要结果的命令
- [ ] 许可证与引用信息齐全

## 常见坑

- 把数据、checkpoint 甚至 API 密钥提交进 git 历史，删文件也删不掉记录。
- 核心逻辑写在笔记本里，靠单元格执行顺序才能跑通。
- 只写 `requirements.txt` 不写版本号，半年后装不出同样的环境。
- 开源前一次性大重构，结果与论文数字对不上。
- README 只有一行，别人不知道哪个脚本对应哪张表。

## 使用案例

### 整理课题已有代码
**你说**：/research-code-structure 我的课题是【研究问题】，代码在【位置】，用【语言与框架】，现在的状况是【笔记本和脚本混杂等】，在【个人电脑 / 服务器 / 集群】上跑，打算【是否开源】，请给出仓库结构和迁移计划。
**产出**：
- 目录树：【src/、configs/、scripts/、notebooks/、data/、tests/……】
- 环境方案：【conda / uv / renv / 容器】
- 迁移计划：| 步骤 | 内容 | 验证方式 |
- README 骨架：| 表或图 | 复现命令 | 预计耗时 |
- 开源清单：【许可证、数据获取、引用】
