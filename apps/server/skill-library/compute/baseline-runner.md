---
slug: baseline-runner
name: baseline 复现与对齐
nameEn: Baseline runner
summary: 在与主实验相同的协议下真实跑出 baseline 数字，并写清可比程度
summaryEn: Run baselines under the main experiment protocol and document how comparable they are
description: 当课题需要可信的 baseline 数字、要在与自己方法相同的数据划分和评测协议下跑经典方法或文献方法时加载：建立 baseline 矩阵，逐个运行或最小适配，标明可比程度，绝不编造数字。
category: compute
group: 机器学习实验
disciplines: [cs, eng]
stages: [execute, analyze]
version: 1
credit: 参考 tsingyuai/scientify（MIT）
---

## 什么时候用

- 实验计划里已经列了 baseline，需要在自己的数据划分和评测脚本下得到对照数字。
- 论文里直接抄了别人的数字，但设置不完全一致，需要自己重跑确认。
- 主方法效果看起来很好，想先确认 baseline 没被跑弱。
- 不适用：还没定评测协议（先用 `eval-protocol`）；要完整复现某篇论文的全部结果（用 `repro-checklist`）。

## 你需要准备

缺哪项就问成员，不要猜：

1. 评测协议：数据集与版本、划分方式、主指标与计算脚本、seed 数（通常已写在实验计划文档中）。
2. baseline 名单及来源：论文、官方仓库、常用库中的实现（scikit-learn、Hugging Face、PyG、torchvision 等）。
3. 主方法的调参预算（试验次数、卡时），用来给 baseline 分配对等预算。
4. 可用算力与时间。

## 步骤

1. **读评测契约**。用 read_document 读实验计划或 `ablation-plan` 产出，提取：数据集与划分、主指标及其实现、预处理、seed 数、调参只用验证集的规则。契约不清楚的地方先问成员，不要各 baseline 各用一套。
2. **建 baseline 矩阵**。每个 baseline 一行：名称、来源（论文与仓库）、指标、协议、状态。状态三档：
   - 可直接运行：代码可用，输入输出格式与本课题一致；
   - 需要适配：只需写数据加载、输出格式或评测接口的薄适配层；
   - 缺失：没有代码、需要大量重新实现，或依赖拿不到的数据与权重。
   推荐选 2–3 个强 baseline，而不是一长串弱 baseline；至少包含一个简单强基线（逻辑回归、梯度提升树如 XGBoost 或 LightGBM、BM25、kNN、线性探针等），它常常比想象中强。
3. **对齐协议**。所有 baseline 用同一份划分文件、同一个评测函数、同样的 seed 列表；预处理差异（如归一化、分词器）写明。调参预算对等：主方法做了 50 次搜索，强 baseline 也应有相当的搜索（见 `hyperparameter-search`），至少用原论文推荐超参并在验证集上微调关键项。
4. **逐个运行**。在笔记本或脚本中运行（edit_notebook、run_notebook_cells，长任务见 `hpc-slurm`），保存日志、配置与 commit 哈希。需要适配时只写最小适配层，不改 baseline 的核心算法；改了就在报告中说明。无法诚实运行的 baseline 标为「缺失」，写原因，不用论文数字冒充本协议下的结果。
5. **核对合理性**。把自己跑出的数字与原论文报告值对比：同一数据集同一设置下差距明显时，先按 `repro-checklist` 的顺序排查（评测实现、数据版本、有效 batch size、seed 波动），确认不是把 baseline 跑弱了。
6. **判定可比程度**。每个结果标注：完全可比（同协议、同数据、同预算）/ 部分可比（如用了论文默认超参未调、预训练数据不同）/ 仅供参考（引用论文数字）。在报告中明确哪一个是「最可比的主对照」。
7. **处理特殊情况**。baseline 原本面向不同任务设定时（如输入模态、标签粒度不同），写明改动方式并把它归为「部分可比」；baseline 依赖的预训练权重或外部数据规模远大于主方法时，同时报告同等数据条件下的版本，或在正文中说明这一差别；原作者代码有已知错误时，以修正后的版本为准并注明修正内容与出处（issue 链接或勘误）。
8. **记录与拍板**。哪些 baseline 进主表、哪些进附录，用 ask_decision 交成员决定；结果用 research_finding 记录，附日志位置。

## 产出物

- 课题文档「baseline 结果报告」（create_document）：
  - 评测契约：数据集、划分、指标、协议、seed 数；
  - baseline 矩阵：| baseline | 来源 | 指标 | 协议 | 状态 | 备注 |；
  - 运行结果：| baseline | 状态（已运行/部分/缺失） | 结果（均值 ± 标准差） | 证据来源（日志或单元格） | 可比程度 | 备注 |；
  - 与论文报告值的对照及差距原因；
  - 最可比的主对照及理由；未补齐的 baseline、原因与补齐办法。
- 笔记本或脚本：适配层代码、运行命令与原始输出。

## 检查清单

- [ ] 所有 baseline 用同一份划分、同一评测函数、同一组 seed
- [ ] 调参预算对等，或已注明不对等之处
- [ ] 包含至少一个简单强基线
- [ ] 每个数字都能追溯到日志或笔记本输出
- [ ] 与原论文报告值对比过，差距有解释
- [ ] 每个结果标注了可比程度
- [ ] 跑不了的 baseline 标为缺失，没有编造或「估算」

## 常见坑

- baseline 用默认超参、主方法精调，提升里有一大块来自调参预算不对等。
- 把论文报告值与自己协议下的结果混在一张表里，不加说明。
- 适配时无意改了 baseline 的关键行为（如截断长度、负采样方式）。
- 评测函数各写一份，指标定义悄悄不一致。
- baseline 跑不出来就填「估计值」，红线，绝不允许。

## 出处

本流程参考 tsingyuai/scientify（MIT）的 baseline-runner 改写。

## 使用案例

### 在自己的协议下跑一组 baseline
**你说**：/baseline-runner 我的课题是【研究问题】，评测协议是【数据集、划分、主指标、seed 数】，要对比的 baseline 是【方法 1、方法 2、方法 3】，主方法调参预算约【N 次试验】，请建 baseline 矩阵并逐个跑。
**产出**：
- baseline 矩阵：| baseline | 来源 | 协议 | 状态 |
- 运行结果：| baseline | 结果（均值 ± 标准差） | 日志位置 | 可比程度 |
- 与论文报告值对照：| baseline | 论文值 | 本协议结果 | 差距原因 |
- 主对照：【baseline 名】，理由【……】
- 缺失项：【baseline】，原因【……】，补齐办法【……】
