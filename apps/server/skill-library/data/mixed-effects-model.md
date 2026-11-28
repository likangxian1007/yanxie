---
slug: mixed-effects-model
name: 混合效应与重复测量
nameEn: Mixed-effects and repeated-measures models
summary: 为嵌套或重复测量数据建线性/广义混合模型，处理随机效应结构、中心化与推断
summaryEn: Fit linear and generalized mixed models for nested or repeated data, incl. random-effect structure, centering and inference
description: 当数据存在嵌套结构（学生嵌套于班级、细胞嵌套于动物、患者嵌套于医院）、同一对象被多次测量（重复测量、纵向追踪、被试×条目设计），或需要分离组内与组间效应时加载：给出 ICC、随机截距与随机斜率设定、中心化、lme4/nlme/glmmTMB/Stata mixed 建模、收敛与奇异拟合处理、推断与报告。
category: data
group: 统计推断
disciplines: [general, social, life, eng]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 观测不独立：同一被试、动物、样品、学校、医院贡献了多条记录。
- 重复测量或纵向数据，各人测量次数不同、存在缺失（混合模型在 MAR 下可直接使用全部观测）。
- 心理语言学等被试×条目交叉设计。
- 多层线性模型（HLM），需要分析跨层交互（如班级特征调节个体层关系）。

面板数据与固定效应因果识别转 `panel-fixed-effects`；仅需聚类稳健标准误的情况见 `regression-diagnostics`；所需聚类数与样本量用 `sample-size-power` 的模拟法。

## 你需要准备

缺哪项就问成员：

1. 数据层级：每一层的单位与数量（如 30 所学校、每校 20 名学生、每人测 4 次）。
2. 结局类型：连续、二分类、计数、有序。
3. 关注的固定效应：处理、时间、个体层与群体层预测变量、跨层交互。
4. 哪些预测变量在组内变化、哪些只在组间变化。
5. 时间变量的编码与测量间隔是否一致。
6. 软件：R（lme4、nlme、glmmTMB）、Stata（mixed、melogit）、SPSS MIXED、HLM、Python statsmodels。

## 步骤

1. **整理为长格式**。每行一次观测，包含各层 ID（R `tidyr::pivot_longer`，Stata `reshape long`）。检查每组观测数分布。
2. **零模型与 ICC**（edit_notebook、run_notebook_cells）。拟合只含随机截距的模型 `lmer(y ~ 1 + (1 | school), data = d)`，ICC = 组间方差 / (组间方差 + 残差方差)（R `performance::icc()`）。ICC 很小且组数少时可考虑普通回归加聚类稳健标准误，但嵌套设计一般仍建议保留随机效应。
3. **中心化与组内组间分解**。层 1 预测变量做组均值中心化（个体值减本组均值），同时把组均值作为层 2 变量加入，分别得到组内效应与组间效应（Enders 与 Tofighi 2007）；不分解时组内和组间效应混在一起。层 2 变量做总均值中心化。R `datawizard::demean()` 可一步完成。
4. **设定随机效应结构**：
   - 主要关注的组内预测变量考虑随机斜率：`(1 + time | id)`；
   - 交叉随机效应：`(1 | subject) + (1 | item)`；
   - Barr 等（2013）主张验证性分析使用设计允许的最大随机效应结构，Matuschek 等（2017）指出过度复杂会降低功效；折中做法是从最大结构开始，不收敛或奇异时按方差最小的成分逐步简化（先去掉随机相关，用 `||` 语法），简化过程记录在案。
   随机效应结构用 ask_decision 请成员确认。
5. **拟合**：
   - R 线性：`lmerTest::lmer(y ~ time * group + x_within + x_between + (1 + time | id), data = d, REML = TRUE)`；
   - 广义：`lme4::glmer(y ~ ... , family = binomial)`，计数过度离散或零膨胀用 `glmmTMB::glmmTMB(family = nbinom2, ziformula = ~1)`；
   - 残差相关结构（AR(1)、非结构化）：`nlme::lme(..., correlation = corAR1(form = ~ time | id))` 或 `glmmTMB` 的 `ar1()`；
   - Stata：`mixed y i.group##c.time || id: time, cov(unstructured) reml`，`melogit`、`menbreg`；
   - Python：`statsmodels.formula.api.mixedlm("y ~ time*group", d, groups=d["id"], re_formula="~time")`。
6. **收敛与奇异拟合**。出现收敛警告时先缩放连续变量、换优化器（`control = lmerControl(optimizer = "bobyqa")`）、用 `allFit()` 比较不同优化器结果是否一致；`isSingular()` 为真说明某个方差成分接近 0 或相关为 ±1，应简化随机结构。
7. **推断**。固定效应 t 检验的自由度用 Satterthwaite（`lmerTest` 默认）或 Kenward–Roger（`pbkrtest`，小样本更稳）；模型比较：比较固定效应用 ML 拟合的似然比检验，比较随机效应用 REML；方差成分在边界上，似然比检验偏保守。参数 bootstrap（`lme4::bootMer()`、`confint(fit, method = "boot")`）可得更稳的 CI。
8. **诊断**。层 1 残差与拟合值图、QQ 图；随机效应 BLUP 的 QQ 图；影响较大的组（R `influence.ME`）；广义模型用 DHARMa 模拟残差（`DHARMa::simulateResiduals()`）。
9. **效应解读与作图**。边际均值与对比用 `emmeans`，交互作用用 `emmeans::emtrends()` 或简单斜率；预测曲线用 `ggeffects::ggpredict()` 绘制，叠加个体轨迹（细线）。报告 Nakagawa 边际 R²（固定效应解释）与条件 R²（固定加随机）：`performance::r2_nakagawa()`。
10. **时间的编码**。纵向数据中时间变量可编码为测量序号、距基线的实际时长或年龄；测量间隔不等时用实际时长；时间零点放在有解释意义的位置（如基线或干预开始），截距才有意义；非线性变化用二次项、分段线性（拐点有理论依据）或样条；重复测量 ANOVA 只能处理平衡且无缺失的数据，混合模型可处理测量时点不一致的情况。
11. **报告**。参照 Meteyard 与 Davies（2020）线性混合模型报告建议：数据层级与样本量、模型公式、随机效应结构及简化过程、估计方法（REML/ML）、自由度方法、软件版本、固定效应表、方差成分表、R²。关键结果用 research_finding 记录。

## 产出物

- 笔记本：数据整理、零模型与 ICC、模型序列、诊断、边际效应图；
- 课题文档「混合模型分析报告」（create_document）：层级结构表、ICC、模型构建步骤、随机结构简化记录、固定效应表、方差成分表、模型比较表、图示、方法部分报告段落。

固定效应表：| 项 | 估计 | SE | df | t | p | 95% CI |
方差成分表：| 层级 | 成分 | 方差 | SD | 相关 |

## 检查清单

- [ ] 各层单位数量已报告，ICC 已计算
- [ ] 组内预测变量已组均值中心化，并加入组均值
- [ ] 随机效应结构有依据，简化过程有记录
- [ ] 收敛与奇异拟合问题已处理
- [ ] 自由度方法与 REML/ML 用法正确
- [ ] 残差与随机效应已诊断
- [ ] 报告了固定效应、方差成分和 R²

## 常见坑

- 把重复测量当独立样本，用普通 t 检验或 ANOVA，标准误被低估。
- 只设随机截距，忽略随机斜率，组内效应的显著性被夸大。
- 组数很少（如 < 5）却把它当随机效应估计方差。
- 不做组内组间分解，把组间差异误读为个体层效应。
- 奇异拟合警告被忽略。
- 用 REML 拟合的模型比较不同的固定效应。

## 使用案例

### 重复测量或嵌套数据建模
**你说**：/mixed-effects-model 我的课题是【研究问题】，数据是【N 个对象，每个测量 k 次/嵌套于 J 个群体】，结局是【变量及类型】，关注【处理、时间、个体层与群体层变量】，请建混合模型并说明随机效应怎么设。
**产出**：
- 层级结构：| 层级 | 单位 | 数量 | 每组观测数 |
- 零模型 ICC：【数值】
- 模型序列：| 模型 | 固定效应 | 随机效应 | AIC | 似然比检验 |
- 固定效应表：| 项 | 估计 | SE | df | p | 95% CI |
- 方差成分与 R²：【组间、斜率、残差方差；边际与条件 R²】
- 预测轨迹图：【分组平均轨迹叠加个体轨迹】
