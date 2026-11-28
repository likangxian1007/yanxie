---
slug: ml-experiment-tracking
name: 实验追踪与配置管理
nameEn: Experiment tracking and config management
summary: 让每次运行的配置、代码版本、数据版本和结果都可追溯、可重跑
summaryEn: Make every run traceable and rerunnable via configs, code and data versions and logged results
description: 当计算实验开始批量运行、需要管理大量配置与结果，或出现「这个数字是哪次跑的」「复现不出上周结果」时加载：设计配置体系、运行命名、日志与指标记录、产物归档和结果汇总流程。
category: compute
group: 机器学习实验
disciplines: [cs, eng]
stages: [execute, manage]
version: 1
---

## 什么时候用

- 课题进入密集实验阶段，每周几十上百次运行，靠文件名和记忆已经管不住。
- 写论文时找不到某个表格数字对应的配置与 checkpoint。
- 多人共用一套代码，需要统一的配置、日志和命名约定。
- 数值仿真的参数扫描同样适用：把「训练」换成「算例」即可。

## 你需要准备

缺哪项就问成员，不要猜：

1. 代码仓库与运行方式：脚本入口、是否已用 git、是否在集群上跑。
2. 当前配置方式：命令行参数、YAML、硬编码。
3. 可用的追踪工具：能否访问 Weights & Biases（W&B），或只能离线（MLflow、TensorBoard、CSV）；数据是否允许上传到外部服务。
4. 存储：checkpoint 放在哪里，容量多大，保留多久。

## 步骤

1. **定配置体系**。所有可变项进配置文件，不在代码里硬编码。推荐 Hydra（`configs/` 下按 `model/`、`data/`、`optim/` 分组，命令行覆盖如 `python train.py model=resnet50 optim.lr=3e-4`）或 OmegaConf、ml_collections；简单项目可用 YAML 加 argparse。每次运行把最终合并后的完整配置写入运行目录，而不是只记差异。
2. **定运行标识与命名**。每次运行有唯一 ID（时间戳加短哈希），并带可读标签：`{实验组}-{变体}-s{seed}`，如 `abl-woA-s1`。实验组对应 `ablation-plan` 中的实验 ID，便于把结果填回矩阵。
3. **记录「四件套」**。每次运行必须自动记录：
   - 代码版本：git commit 哈希，工作区有未提交修改时记录 `git diff` 或拒绝启动正式实验；
   - 配置：完整配置文件；
   - 数据版本：数据文件哈希（如 MD5）或 DVC 版本、划分文件名；
   - 环境：Python 与关键包版本、CUDA、GPU 型号、主机名。
   再加上随机种子和启动命令。
4. **记录指标与产物**。训练曲线（loss、学习率、梯度范数、验证指标）按步记录；最终指标写成结构化文件（如 `metrics.json`）；checkpoint 只保留最好与最后各一个，并记录「最好」是按验证集哪个指标选的。工具选择：
   - W&B：`wandb.init(project=..., group=实验组, config=cfg)`，可用 sweep 与报告页；
   - MLflow：`mlflow.log_params`、`log_metrics`、`log_artifact`，可自建服务器，适合数据不能外传的情况；
   - TensorBoard 或 CSV：最轻量，需自己写汇总脚本。
5. **结果汇总**。写一个汇总脚本，从各运行目录或追踪服务器拉取 `metrics.json`，按实验组和变体聚合多个 seed（均值、标准差、n），生成论文表格。表格中的每个数字都能反查到运行 ID。汇总在笔记本中完成（edit_notebook、run_notebook_cells），不手抄数字。
6. **失败与异常运行**。崩溃、NaN、被抢占的运行保留记录并标注状态，不静默删除；排除某次运行要写理由，避免事后挑 seed。
7. **实验日志与决策记录**。除了机器自动记录的数据，再维护一份人写的实验日志：每天或每批运行写几句「为什么跑这批、预期是什么、结果说明了什么、下一步做什么」，并链接到对应的运行 ID 或实验组。这份日志是后来写论文方法部分、回答审稿意见和组会汇报时最有用的材料，也能避免重复跑已经否定过的配置。可以在课题文档中按日期追加（edit_document），重要转折点用 research_finding 单独记录。
8. **清理与归档**。定期清理明显无效的探索性运行的大文件（保留配置与指标，删 checkpoint），正式结果对应的运行打上标签（如 W&B 的 tag 或 MLflow 的 run tag「paper-main」）并长期保留；论文投稿时导出最终结果表对应的全部运行清单。
9. **约定落地**。把配置约定、命名规则、必记字段写成课题文档，并用 memory_write 记入项目记忆，让后续协作者和 agent 遵循；关键实验批次的结论用 research_finding 记录并附运行 ID。

## 产出物

- 课题文档「实验管理约定」（create_document）：配置结构、命名规则、必记字段、存储与保留策略、汇总流程；
- 代码改动建议：配置文件模板、运行目录结构（`runs/{运行 ID}/config.yaml`、`metrics.json`、`git.txt`、`env.txt`、`ckpt/`）、日志初始化代码；
- 汇总笔记本：从运行记录自动生成结果表，每格可追溯到运行 ID。

## 检查清单

- [ ] 所有可变参数都在配置中，运行目录保存完整配置
- [ ] 每次运行记录 commit 哈希、数据版本、环境、seed 和命令
- [ ] 正式实验不在有未提交修改的工作区上运行，或已保存 diff
- [ ] checkpoint 的选择依据是验证集指标并有记录
- [ ] 结果表由脚本汇总，数字可反查运行 ID
- [ ] 失败和排除的运行有记录与理由

## 常见坑

- 只记「改了什么」，不存完整配置，几周后默认值变了就无法复现。
- 代码改了没提交就跑正式实验，commit 哈希对不上真实代码。
- 结果手抄进表格，抄错或抄成另一次运行。
- 只保留成功运行，失败的被删掉，等于暗中挑 seed。
- 把含隐私或保密数据的样本日志上传到外部服务。

## 使用案例

### 为课题建立实验管理约定
**你说**：/ml-experiment-tracking 我的课题是【研究问题】，代码在【仓库位置】，现在用【命令行参数/YAML】配置，能用【W&B/MLflow/TensorBoard】，请设计配置体系和记录规范。
**产出**：
- 配置结构：`configs/`【model、data、optim 分组】
- 命名规则：【实验组】-【变体】-s【seed】
- 必记字段：| 字段 | 来源 | 存放位置 |
- 运行目录结构：【runs/运行 ID/……】
- 汇总脚本：输出 | 实验组 | 变体 | 均值 | 标准差 | n | 运行 ID |
