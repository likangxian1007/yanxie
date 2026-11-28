---
slug: bayesian-analysis
name: 贝叶斯分析流程
nameEn: Bayesian analysis workflow
summary: 设定先验、拟合模型、检查收敛与后验预测、做先验敏感性，按 BARG 报告
summaryEn: Set priors, fit, check convergence and posterior predictions, test prior sensitivity, report per BARG
description: 当课题想用贝叶斯方法估计参数或比较模型、需要量化支持零假设的证据、样本小需要借助先验信息、模型复杂（多层、测量误差、缺失）频率方法难以拟合，或审稿人要求补贝叶斯因子时加载：给出先验设定、brms/PyMC/Stan 建模、收敛诊断、后验预测检查、LOO 比较、贝叶斯因子与敏感性分析流程。
category: data
group: 统计推断
disciplines: [general, life, social, eng, cs]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 想直接给出参数的概率陈述（如「效应大于 0 的后验概率」）。
- 需要量化支持零假设或等效的证据，而不是「不显著」。
- 样本小或数据稀疏，有可靠的历史数据或文献可形成先验。
- 多层模型、非线性模型、测量误差模型在频率框架下难以收敛。
- 需要序贯分析（按预定贝叶斯因子阈值停止收集数据）。

## 你需要准备

缺哪项就问成员：

1. 研究问题与参数：关心的是效应估计、模型比较，还是假设检验。
2. 数据结构与似然：结局分布（正态、二项、Poisson、有序等）、分组与嵌套。
3. 先验信息：历史数据、元分析、领域知识、合理取值范围；没有就用弱信息先验。
4. 决策需求：是否有实际等效区间（ROPE）、是否需要贝叶斯因子。
5. 软件：R（brms、rstanarm、BayesFactor）、Python（PyMC、Bambi）、Stan、JASP；笔记本能否安装编译器（Stan 需要 C++ 工具链）。

## 步骤

1. **写模型**。用公式写出似然与参数，例如 y ~ Normal(μ, σ)，μ = β₀ + β₁x。确定每个参数的含义与合理范围。
2. **设定先验**：
   - 弱信息先验（推荐默认）：标准化变量后系数用 Normal(0, 1) 或 Student-t(3, 0, 2.5)，标准差参数用 Half-Normal 或 Half-Student-t，相关矩阵用 LKJ(2)；
   - 信息先验：来自元分析或历史数据，需写明来源和换算过程，引用前用 library_read 核对原文数值，查不到就说查不到；
   - 避免「无信息」的极宽均匀先验（会产生不合理的预测，且使贝叶斯因子失真）。
   R `brms::get_prior()` 查看默认先验，`set_prior()` 修改。先验设定用 ask_decision 请成员确认。
3. **先验预测检查**。只从先验抽样生成模拟数据（brms `sample_prior = "only"`，PyMC `pm.sample_prior_predictive()`），看模拟数据是否落在合理范围内；出现大量不可能值说明先验过宽。
4. **拟合**（edit_notebook、run_notebook_cells）：
   - R：`fit <- brms::brm(y ~ x + (1 | id), data = d, family = gaussian(), prior = pri, chains = 4, iter = 4000, warmup = 1000, seed = 2024)`；
   - Python：`with pm.Model(): ... idata = pm.sample(2000, tune = 1000, chains = 4, random_seed = 2024)`，或 `bambi.Model("y ~ x + (1|id)", d).fit()`；
   - 简单检验：R `BayesFactor::ttestBF()`、`anovaBF()`、`regressionBF()`，或 JASP。
5. **收敛诊断**（ArviZ `az.summary()`、`az.plot_trace()`，R `bayesplot`、`posterior::summarise_draws()`）：
   - R̂ < 1.01（Vehtari 等 2021 的改进 R̂）；
   - bulk-ESS 与 tail-ESS 均 > 400；
   - 无发散转移（divergent transitions），有则提高 `adapt_delta`（如 0.95–0.99）或重新参数化（多层模型用非中心化参数化）；
   - 树深度未频繁达到上限；trace 图各链交织混合良好。
   不通过不得解读结果。
6. **后验预测检查**。brms `pp_check(fit)`，ArviZ `az.plot_ppc()`：比较模拟数据与观测数据的分布、均值、极值、分组统计；系统偏离说明似然或结构设定有误，需修改模型。
7. **推断与汇总**。报告后验中位数（或均值）与 95% 可信区间（等尾区间或最高密度区间 HDI，需写明）；方向概率 P(β > 0)；若定义了 ROPE（如 ±0.1 个标准差），报告后验落在 ROPE 内的比例（Kruschke 的 HDI + ROPE 决策规则，R `bayestestR::rope()`、`describe_posterior()`）。
8. **模型比较**。预测性能用 PSIS-LOO（R `loo::loo()`、`loo_compare()`，ArviZ `az.compare()`），检查 Pareto k < 0.7；贝叶斯因子用 bridge sampling（`brms::bayes_factor()`）或 Savage–Dickey 比，注意贝叶斯因子对先验宽度很敏感。BF₁₀ 的常用描述：1–3 为轶事性证据，3–10 为中等，10–30 为强，> 30 为很强（Jeffreys 量表的 Lee 与 Wagenmakers 版本）。
9. **先验敏感性分析**。至少换两种先验（更宽、更窄或不同中心）重新拟合，比较主要参数的后验与贝叶斯因子；R `priorsense` 包可做幂缩放敏感性诊断。结论随先验改变时如实报告。
10. **序贯设计与停止规则**（按需）。贝叶斯因子允许在数据收集过程中多次查看，但停止阈值（如 BF₁₀ > 10 或 < 1/10）、最小与最大样本量必须事先写入预注册（见 `preregistration`），并用模拟估计在真实效应为零和不为零时各自达到阈值的样本量分布（Schönbrodt 与 Wagenmakers 2018 的贝叶斯因子设计分析，R `BFDA` 包）。
11. **向读者解释**。用直白语言写出后验结论，如「在所设先验下，效应大于 0 的后验概率为【值】，效应落在【区间】内的概率为 95%」；说明结论对先验的依赖程度；需要与频率结果对照时，并列给出频率估计与 95% CI，二者差异较大时解释原因（通常是先验在小样本中影响较大）。
12. **报告**。按 Kruschke（2021）贝叶斯分析报告指南（BARG）与 WAMBS 清单（Depaoli 与 van de Schoot 2017）：模型与似然、全部先验及理由、软件与版本、链数与迭代数、收敛指标、后验预测检查、后验汇总、敏感性分析、代码与数据可得性。关键结论用 research_finding 记录。

## 产出物

- 笔记本：先验预测检查、拟合、诊断、后验预测检查、LOO 或贝叶斯因子、敏感性分析；
- 课题文档「贝叶斯分析报告」（create_document）：模型说明、先验表（参数、分布、来源）、诊断表（R̂、ESS、发散数）、后验汇总表、模型比较表、敏感性对比、方法部分报告段落。

后验汇总表：| 参数 | 后验中位数 | 95% CrI | P(>0) | ROPE 内比例 | R̂ | ESS |

## 检查清单

- [ ] 每个参数的先验写明并有理由
- [ ] 做了先验预测检查
- [ ] R̂ < 1.01、ESS > 400、无发散转移
- [ ] 做了后验预测检查
- [ ] 可信区间类型（等尾或 HDI）写明
- [ ] 贝叶斯因子报告时说明了先验并做敏感性分析
- [ ] 报告了软件、版本、链数、迭代数和种子

## 常见坑

- 用默认极宽先验计算贝叶斯因子，结果被人为推向零假设。
- 有发散转移或 R̂ 偏大仍然解读结果。
- 把可信区间与置信区间混用，或把后验概率说成 p 值。
- 看过数据后挑选先验使结论更好看。
- 只报贝叶斯因子，不报参数估计及其不确定性。

## 使用案例

### 用贝叶斯模型估计效应并量化不确定性
**你说**：/bayesian-analysis 我的课题是【研究问题】，结局是【变量及分布】，数据结构是【分组/嵌套/重复测量】，样本量【N】，已有的先验信息是【文献或历史数据/无】，我想知道【效应大小/是否支持零假设】，请做贝叶斯分析。
**产出**：
- 模型与先验表：| 参数 | 先验分布 | 来源或理由 |
- 先验预测检查：【模拟数据范围是否合理】
- 诊断表：| 参数 | R̂ | bulk-ESS | tail-ESS | 发散数 |
- 后验汇总：| 参数 | 中位数 | 95% CrI | P(>0) | ROPE 内比例 |
- 敏感性分析：| 先验设定 | 主要参数后验 | BF₁₀ |
