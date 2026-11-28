---
slug: regression-diagnostics
name: 回归建模与诊断
nameEn: Regression modelling and diagnostics
summary: 按问题设定回归模型，检查线性、残差、异方差、共线性、影响点与拟合，必要时修正
summaryEn: Specify regression models and check linearity, residuals, heteroskedasticity, collinearity, influence and fit
description: 当要用线性回归、logistic 回归、Poisson/负二项回归等分析变量关系，或模型已跑完需要检查假设是否成立、系数是否可信、要不要用稳健标准误或变换时加载：给出模型设定原则、诊断图与检验（VIF、Breusch–Pagan、RESET、Cook 距离、过度离散、DHARMa 残差）和修正方法。
category: data
group: 统计推断
disciplines: [general, social, econ, life, eng]
stages: [analyze]
version: 1
---

## 什么时候用

- 用回归模型估计关联、控制混杂或做预测。
- 模型已跑完，需要检查假设，或审稿人要求补充诊断。
- 系数符号反常、标准误异常大、结果对模型设定敏感。
- 不确定是否需要变换、样条、交互项或稳健标准误。

面板与固定效应转 `panel-fixed-effects`；嵌套与重复测量转 `mixed-effects-model`；时间序列转 `time-series-analysis`；临床预测模型的开发与验证转 `clinical-prediction-model`。

## 你需要准备

缺哪项就问成员：

1. 研究目的：解释（估计某个自变量的效应）还是预测；这决定变量选择方式。
2. 结局变量类型与分布；自变量、协变量清单及选入理由（最好有因果图，见 `confounding-dag`）。
3. 样本量与事件数（二分类结局）。
4. 数据结构：观测是否独立，是否存在聚类。
5. 使用的软件（R、Stata、Python、SPSS）。

## 步骤

1. **设定模型**。按结局类型选模型：连续用 OLS；二分类用 logistic（罕见结局或要估计风险比可用 log-binomial 或修正 Poisson）；计数用 Poisson，过度离散用负二项，零过多用零膨胀或障碍模型（R `pscl`、`glmmTMB`）；比例数据用 beta 回归（`betareg`）；有序结局用有序 logistic。解释性模型的协变量按理论和因果图事先确定，不用逐步回归筛选；预测模型考虑 LASSO 等惩罚方法并做内部验证。二分类结局每个参数至少约 10 个事件仅是粗略下限。
2. **拟合**（edit_notebook、run_notebook_cells）：R `lm()`、`glm(family=binomial)`、`MASS::glm.nb()`；Python `statsmodels.formula.api.ols`、`logit`、`glm`；Stata `regress`、`logit`、`poisson`、`nbreg`。连续自变量考虑中心化，便于解释截距和交互项。
3. **线性与函数形式**。残差对拟合值图、残差对每个连续自变量的图（R `car::residualPlots()`、`car::crPlots()` 成分加残差图）；Ramsey RESET 检验（R `lmtest::resettest()`，Stata `estat ovtest`）。非线性时用限制性立方样条（R `rms::rcs()` 或 `splines::ns()`，3–5 个节点）或有理论依据的变换，不要随意分组。
4. **残差分布**。QQ 图；OLS 的残差正态性主要影响小样本推断，大样本时更关注异方差与影响点。广义线性模型用 DHARMa 模拟残差（R `DHARMa::simulateResiduals()` 后 `plot()`、`testDispersion()`、`testZeroInflation()`）。
5. **异方差**。尺度—位置图；Breusch–Pagan 检验（R `lmtest::bptest()`，Python `statsmodels.stats.diagnostic.het_breuschpagan`，Stata `estat hettest`）或 White 检验。存在异方差时使用稳健标准误：R `sandwich::vcovHC(type="HC3")` 配合 `lmtest::coeftest()`，Stata `vce(robust)`，小样本优先 HC3；聚类数据用聚类稳健标准误。
6. **多重共线性**。方差膨胀因子 VIF（R `car::vif()`，Python `variance_inflation_factor`，Stata `estat vif`）：> 5 需关注，> 10 较严重；含交互项或多项式时 VIF 天然偏高，中心化后再看，分类变量用广义 VIF（GVIF^(1/(2·df))）。控制变量之间的共线性不影响关注变量的估计，不必为降低 VIF 删除混杂变量。
7. **影响点**。Cook 距离、杠杆值、DFBETAS（阈值和命令见 `outlier-handling`）；R `car::influencePlot()`，Stata `lvr2plot`、`dfbeta`。对强影响点做剔除前后对比。
8. **独立性**。时间顺序数据用 Durbin–Watson 检验（`lmtest::dwtest()`）；空间数据用 Moran's I；聚类数据看组内相关，必要时换混合模型或聚类标准误。
9. **广义线性模型专项**：
   - 过度离散：Pearson χ²/残差自由度明显 > 1（R `performance::check_overdispersion()`），换负二项或拟 Poisson；
   - logistic 的完全或准完全分离：系数和标准误异常大，用 Firth 惩罚回归（R `logistf`）；
   - 拟合与区分：AUC、校准曲线（预测模型），Hosmer–Lemeshow 检验对样本量敏感，只作辅助。
10. **一站式诊断**。R `performance::check_model()` 一次生成线性、方差齐性、共线性、影响点、正态性面板图，适合作为附录图。
11. **修正与敏感性**。每项修正（变换、样条、稳健标准误、剔除影响点、换分布）都与原模型并列报告；修正方案用 ask_decision 请成员确认；最终模型的设定与诊断结论用 research_finding 记录。
12. **报告**。系数（或 OR、IRR）及 95% CI、标准误类型、样本量、拟合指标（R²、调整 R²、AIC），以及诊断结论摘要；表格格式见 `results-table`，解读见 `results-interpretation`。

## 产出物

- 笔记本：模型拟合、全部诊断图与检验、修正模型、敏感性对比；
- 课题文档「回归分析与诊断」（create_document）：模型设定与变量选择理由、诊断结果汇总表、修正措施、主模型结果表、敏感性对比表、附录诊断图。

诊断汇总表：| 诊断项 | 方法 | 结果 | 处理 |

## 检查清单

- [ ] 模型类型与结局分布匹配
- [ ] 协变量按理论或因果图事先确定，未用逐步回归
- [ ] 检查了函数形式，非线性用样条或有依据的变换
- [ ] 检查了异方差并选择了合适的标准误
- [ ] VIF 已报告，未为降 VIF 删除混杂变量
- [ ] 影响点已诊断并做敏感性对比
- [ ] 计数模型检查了过度离散，logistic 检查了分离
- [ ] 报告写明标准误类型和诊断结论

## 常见坑

- 只看 R² 和显著性，不看残差图。
- 把连续自变量随意分组以「避免非线性」。
- 用逐步回归挑变量后按正常推断报告 p 值。
- 有交互项却直接解释主效应系数（此时主效应是另一变量取 0 时的条件效应）。
- 计数结局用 OLS，或忽略过度离散导致标准误过小。
- 多个模型反复试设定，只报告最好看的一个。

## 使用案例

### 回归结果出来后的系统诊断
**你说**：/regression-diagnostics 我的课题是【研究问题】，结局是【变量及类型】，关注的自变量是【变量】，控制了【协变量】，样本量【N】，已经用【软件】跑了【模型】，请做诊断并给出修正建议。
**产出**：
- 模型设定说明：【模型类型、变量选择依据】
- 诊断汇总：| 诊断项 | 方法 | 结果 | 处理 |
- 诊断图：【残差—拟合、QQ、尺度—位置、影响点】
- 结果对比：| 变量 | 原模型 | 修正模型（稳健标准误/样条/剔除影响点） |
- 报告段落：【模型、标准误类型、诊断结论】
