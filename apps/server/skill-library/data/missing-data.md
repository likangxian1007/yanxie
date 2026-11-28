---
slug: missing-data
name: 缺失值处理
nameEn: Missing data handling
summary: 判断缺失机制，选择完整案例、多重插补或 FIML，并做 MNAR 敏感性分析
summaryEn: Diagnose missingness, choose complete-case, multiple imputation or FIML, and test MNAR sensitivity
description: 当分析数据存在缺失值、需要决定删除还是插补、怎么做多重插补、怎么在论文中报告缺失处理，或审稿人质疑缺失处理方式时加载：给出缺失模式描述、MCAR/MAR/MNAR 判断、多重插补（mice、Stata mi）与 FIML 流程、合并规则和敏感性分析。
category: data
group: 数据处理
disciplines: [general, life, social, econ]
stages: [analyze]
version: 1
---

## 什么时候用

- 分析变量中存在缺失，完整案例比例明显低于总样本。
- 纵向研究存在失访或中途退出。
- 需要在多重插补、完整案例分析、全信息最大似然（FIML）之间做选择。
- 论文需要按报告规范说明缺失数据处理（STROBE 第 12c 条、CONSORT 2010 第 13b 与 16 条、Sterne 等 2009 年 BMJ 多重插补报告建议）。

机器学习建模中的插补需在交叉验证每一折内部拟合，避免预处理泄漏，见 `dataset-validate`。

## 你需要准备

缺哪项就问成员：

1. 分析模型：结局、暴露或自变量、协变量，模型类型（线性、logistic、Cox、多层等），是否有交互项或非线性项。
2. 缺失编码：哪些值代表缺失，是否区分「不适用」「拒答」「未测」（不适用不属于需要插补的缺失）。
3. 缺失原因的背景知识：为什么会缺（失访、仪器故障、跳转、检出限以下），与结局是否可能有关。
4. 可用的辅助变量：与缺失或缺失变量相关、但不进入分析模型的变量。
5. 使用的软件（R、Stata、SPSS、Python、Mplus）。

## 步骤

1. **描述缺失**（edit_notebook、run_notebook_cells）。逐变量缺失数与比例、完整案例数、缺失模式：R `naniar::miss_var_summary()`、`naniar::vis_miss()`、`mice::md.pattern()`、`VIM::aggr()`；Python `missingno.matrix()`；Stata `misstable summarize`、`misstable patterns`。产出：缺失比例表与缺失模式图。
2. **探索缺失机制**。Rubin 的三类机制：
   - MCAR（完全随机缺失）：缺失与任何变量无关；
   - MAR（随机缺失）：缺失只与已观测变量有关；
   - MNAR（非随机缺失）：缺失与未观测值本身有关（如收入高者更不愿报告收入）。
   做法：比较有缺失与无缺失者在已观测变量上的差异（t 检验、卡方或以缺失指示变量为结局的 logistic 回归）；Little's MCAR 检验（R `naniar::mcar_test()`）只能拒绝 MCAR，不能证明 MAR，也无法区分 MAR 与 MNAR。MAR 与 MNAR 的判断依靠背景知识，用 ask_decision 请成员确认合理的假定。
3. **选择处理方法**：
   - 完整案例分析：在 MCAR 下无偏；若缺失只依赖于协变量而不依赖结局，回归系数也常无偏。缺失比例很低（如 < 5%）且机制合理时可作为主分析，但仍需说明。
   - 多重插补（MI）：MAR 下的标准做法，适合协变量缺失、多变量缺失。
   - FIML：结构方程、多层模型中常用，R `lavaan` 设置 `missing = "fiml"`，Mplus 默认；线性混合模型在 MAR 下直接利用所有观测，重复测量的结局缺失通常无需插补。
   - 不推荐：均值填补、末次观测结转（LOCF）、缺失指示变量法，它们会低估方差或引入偏倚。
4. **建立插补模型**（以链式方程 MICE 为例）：
   - 插补模型包含分析模型的全部变量，**包括结局变量**；加入辅助变量；
   - 分析模型有交互或平方项时，插补模型也要相容：用被动插补、按组分别插补，或用 R `smcfcs`（相容性完全条件设定）；
   - 连续变量默认预测均值匹配（PMM），二分类 logistic，有序多分类 polr，无序多分类 polyreg；
   - 插补次数 m 不少于不完整案例的百分比（White 等 2011 经验法则，如 30% 不完整则 m ≥ 30），迭代次数 10–20，固定随机种子。
   - R：`imp <- mice(d, m = 30, maxit = 20, seed = 2024)`，`fit <- with(imp, lm(y ~ x + z))`，`pool(fit)`；
   - Stata：`mi set wide`、`mi register imputed`、`mi impute chained (pmm, knn(10)) x1 (logit) x2 = y z, add(30) rseed(2024)`、`mi estimate: regress y x1 x2 z`；
   - SPSS：分析 → 多重归因；Python：`statsmodels.imputation.mice.MICE`，sklearn 的 `IterativeImputer` 默认是单次插补，需 `sample_posterior=True` 并重复多次才构成多重插补。
5. **诊断插补**。收敛图（`plot(imp)` 各链交织无趋势）；插补值与观测值分布比较（`densityplot(imp)`、`stripplot(imp)`）；插补值超出合理范围时检查模型。
6. **合并结果**。按 Rubin 规则合并估计与标准误（`pool()`、`mi estimate`），报告缺失信息比例（fmi）；模型比较用 `D1`/`D3` 检验，R² 用 `pool.r.squared()`。
7. **敏感性分析**：
   - 主分析与完整案例分析结果对比；
   - MNAR 敏感性：δ 调整法（插补值整体偏移 δ，观察结论在多大偏移下改变，即 tipping-point 分析），或模式混合模型、选择模型；
   - 结论随 δ 改变的临界值用 research_finding 记录。
8. **报告**。写明各变量缺失比例、假定的缺失机制及依据、处理方法、插补模型变量、插补次数与软件、敏感性分析结果。

## 产出物

- 笔记本：缺失描述、机制探索、插补、诊断、合并、敏感性分析；
- 课题文档「缺失数据处理说明」（create_document）：缺失比例表、缺失模式图、机制假定、方法选择理由、插补模型设定、主结果与完整案例结果对照表、敏感性分析结果、方法部分报告段落。

## 检查清单

- [ ] 区分了真正缺失与「不适用」
- [ ] 报告了每个变量的缺失比例和完整案例数
- [ ] 缺失机制假定有背景依据，没有用 Little 检验「证明」MAR
- [ ] 插补模型包含结局变量和辅助变量
- [ ] 插补模型与分析模型的交互、非线性项相容
- [ ] 插补次数、迭代次数、种子已记录
- [ ] 做了插补诊断与 MNAR 敏感性分析
- [ ] 结果按 Rubin 规则合并

## 常见坑

- 插补模型不放结局变量，导致暴露效应向零偏倚。
- 在插补后的数据集上直接分析其中一份，或把多份数据堆叠当作一个大样本。
- 先插补再生成交互项，插补模型与分析模型不相容。
- 用均值填补或 LOCF 作为主分析。
- 对检出限以下的值按普通缺失插补，忽略其数值上限信息。
- 只报告插补结果，不报告缺失比例和敏感性分析。

## 使用案例

### 回归分析前处理协变量缺失
**你说**：/missing-data 我的课题是【研究问题】，分析模型是【模型类型与变量】，缺失主要在【变量及比例】，缺失原因可能是【背景】，请判断缺失机制并做多重插补和敏感性分析。
**产出**：
- 缺失比例表：| 变量 | 缺失数 | 缺失比例 | 缺失原因 |
- 机制探索：【缺失与已观测变量的关系、假定的机制及依据】
- 插补设定：【方法、插补模型变量、m、迭代次数、种子】
- 结果对照：| 变量 | 多重插补估计 (95% CI) | 完整案例估计 (95% CI) |
- 敏感性分析：【δ 取值与结论翻转点】
- 方法部分报告段落：【……】
