---
slug: panel-fixed-effects
name: 面板数据与固定效应
nameEn: Panel data and fixed effects
summary: 面板模型设定、固定效应选择、聚类标准误与动态面板 GMM 诊断
summaryEn: Specify panel models, choose fixed effects, cluster errors and diagnose dynamic-panel GMM
description: 当数据是个体×时间面板、需要控制不随时间变化的异质性，或要在固定效应、随机效应、高维固定效应、动态面板 GMM 之间做选择并确定聚类标准误时加载：给出设定、检验与报告流程。
category: social
group: 定量 · 因果识别
disciplines: [social, econ]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 数据是企业、个人、地区等单位在多期的观测，担心单位层面不随时间变化的不可观测特征造成偏误。
- 需要决定固定效应层级（个体、年份、行业×年份、省份×年份）和标准误聚类方式。
- 模型含被解释变量滞后项（动态面板），或时间维度短、单位多。

若解释变量是政策处理且分批推行，优先转 `did-analysis`，因为双向固定效应在异质性处理效应下存在负权重问题。

## 你需要准备

缺项先问成员：

1. 单位 ID、时间变量；N（单位数）与 T（期数）；是否平衡面板。
2. 核心解释变量在单位内部是否随时间变化、变化幅度多大。
3. 理论上需要控制的维度（行业冲击、地区冲击）。
4. 处理或关键变量的分配层级（决定聚类层级）。
5. 是否需要被解释变量滞后项。

## 步骤

1. **面板描述**。`xtset id year`、`xtdescribe`、`xtsum`（Stata），R `plm::pdata.frame` 与 `fixest` 的 `panel()`。分解核心变量的组内与组间标准差：组内变异过小，固定效应估计会很不精确。产出：面板结构表与变异分解。
2. **固定效应还是随机效应**。社会科学观察数据中一般默认固定效应。若要使用随机效应，做检验：传统 Hausman `hausman fe re` 在聚类误差下不成立，改用稳健版本——Stata `xtoverid`（在 `xtreg, re vce(cluster id)` 之后），或 Mundlak 方法：在随机效应模型中加入时变变量的组内均值，检验其联合显著性。也可考虑相关随机效应或「混合模型 + 组内均值」（within-between）设定。
3. **主模型（高维固定效应）**。
   - Stata：`reghdfe y x $X, absorb(id year) vce(cluster id)`，更严格加 `absorb(id ind#year prov#year)`
   - R：`fixest::feols(y ~ x + controls | id + year, cluster = ~id, data = d)`，用 `etable()` 输出多列对比
   逐列增加固定效应，观察系数稳定性。`reghdfe` 会剔除单例组（singletons），报告剔除数。
4. **标准误**。按处理或核心变量的分配层级聚类（Abadie、Athey、Imbens 与 Wooldridge 2023 的设计视角）；不确定时比较多种层级并取保守者。聚类数少于约 30–40 时用野聚类自助法：Stata `boottest x, cluster(id) reps(9999)`，R `fwildclusterboot::boottest()`。存在横截面相关（宏观冲击）时，用 Pesaran CD 检验 `xtcsd, pesaran`，可报告 Driscoll-Kraay 标准误 `xtscc`；双向聚类 `vce(cluster id year)`（年份聚类数要足够）。序列相关检验 `xtserial`。
5. **动态面板**。含 y 的滞后项且 T 小时，固定效应估计有 Nickell 偏误（量级约 1/T）。用差分 GMM 或系统 GMM：Stata `xtabond2 y L.y x $X i.year, gmm(L.y, lag(2 4) collapse) iv(i.year $X) twostep robust`，R `plm::pgmm()`。必须报告：AR(1) 应显著、AR(2) 应不显著；Hansen J 的 p 值不宜过高（接近 1 往往是工具过多的信号）；工具数不超过组数，用 `collapse` 和限制滞后阶数控制工具数量（Roodman 2009）。同时报告 OLS 与固定效应下滞后项系数作为上下界参照。
6. **常见扩展**。非线性面板：二元结果用固定效应 Logit（条件 Logit）或线性概率模型；计数结果用 Poisson 伪最大似然 Stata `ppmlhdfe`，R `fixest::fepois`。交互固定效应或因子模型（Bai 2009）处理随时间变化的共同冲击。
7. **结果解读**。固定效应系数只利用单位内部随时间的变化，解释时应写成「同一单位在 X 较高的年份，Y 平均变化多少」，而不是单位之间的差异；若核心变量大多数单位几乎不变，估计实际只由少数变化较大的单位驱动，应报告这些单位的特征。加入行业×年份或省份×年份固定效应后系数明显变化，说明存在随时间变化的行业或地区冲击，需在文中讨论。
8. **记录**。全部模型在笔记本中运行（edit_notebook、run_notebook_cells），固定效应层级与聚类层级用 ask_decision 请成员确认，主结果用 research_finding 记录。

## 产出物

- 可复现笔记本：面板描述、模型逐步对比、标准误比较、动态面板诊断；
- 课题文档「面板模型分析报告」：面板结构与变异分解、模型对比表（每列标注固定效应与聚类方式）、设定检验结果（稳健 Hausman 或 Mundlak、AR 检验、Hansen J、工具数）、局限说明。

## 检查清单

- [ ] 报告 N、T、是否平衡、剔除的单例组
- [ ] 核心变量组内变异足够
- [ ] 随机效应的使用有稳健检验支持
- [ ] 每列注明固定效应层级与聚类方式
- [ ] 聚类数少时用了野自助法
- [ ] 动态面板报告 AR(1)、AR(2)、Hansen J 和工具数
- [ ] 分批处理的政策变量已转用交错 DID 方法核对

## 常见坑

- 不聚类或按观测层级聚类，标准误严重偏小。
- 加了个体固定效应后又放入不随时间变化的变量，被吸收后误读结果。
- 系统 GMM 工具数量远超组数，Hansen J p 值等于 1.000 仍称「工具有效」。
- 把固定效应当作解决全部内生性，忽略随时间变化的混杂和反向因果。
- 只看 R² 判断模型好坏；高维固定效应下 R² 主要来自固定效应。
- 对数因变量含 0 时直接 log(y+1)，应考虑 Poisson 伪最大似然。

## 使用案例

### 设定面板模型并确定聚类方式
**你说**：/panel-fixed-effects 我的课题是【X 对 Y 的影响】，数据是【N 个单位 × T 年面板】，X 在【层级】变化，请帮我设定固定效应、选聚类层级并输出模型对比表。
**产出**：
- 面板结构：N =【……】，T =【……】，X 组内/组间标准差【……】
- 模型对比表：| 列 | 固定效应 | 聚类 | X 系数 | 标准误 | N |
- 设定检验：Mundlak 检验【……】；聚类数【……】，野自助 p 值【……】
- 动态面板（如适用）：AR(2)【……】，Hansen J【……】，工具数/组数【……】
