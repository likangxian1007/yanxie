---
slug: survival-analysis
name: 生存分析
nameEn: Survival analysis
summary: KM 曲线、Cox 回归、比例风险检验、竞争风险与 RMST 的完整流程
summaryEn: KM curves, Cox models, PH checks, competing risks and RMST
description: 当课题结局是到某事件发生的时间（死亡、复发、再入院等），需要画生存曲线、做 Cox 回归、检查比例风险假设、处理竞争风险或时间依存协变量时加载：给出从 stset 到报告的完整流程与 R/Stata 代码。
category: life
group: 临床与流行病学
disciplines: [life, eng, social]
stages: [analyze, write]
version: 1
---

## 什么时候用

- 结局是事件发生时间且存在删失：总生存、无进展生存、复发、再入院、器械失效、毕业或离职时间等。
- 要比较组间生存差异、估计 HR、建立预后模型（建模部分另调 `clinical-prediction-model`）。
- 已有 Cox 结果，需要核查比例风险假设、竞争风险或永恒时间偏倚。

## 你需要准备

缺哪项就问成员：

1. 时间零点的定义（确诊日、随机化日、手术日、开始用药日）与事件定义；复合终点包含哪些成分。
2. 删失规则：失访、研究截止、其他原因死亡如何处理；数据截止日期。
3. 是否存在竞争事件（关心复发时，复发前死亡就是竞争事件）。
4. 协变量是否随时间变化（如随访中开始的治疗、反复测量的指标）。
5. 数据格式：每人一行，还是计数过程格式（start, stop, event）。
6. 使用 R、Stata 还是 Python（`lifelines`）。

## 步骤

1. **整理时间变量**。计算随访时间 = 事件或删失日期 − 时间零点；检查负值、零值和超出截止日的记录。Stata 用 `stset time, failure(event==1) id(id)`；R 用 `survival::Surv(time, event)`。中位随访时间用反向 KM 法估计（把删失当事件），不要用全体随访时间的中位数。产出：随访与事件汇总表。
2. **描述生存**。Kaplan-Meier 估计：R `survfit(Surv(time, event) ~ group)` 配合 `survminer::ggsurvplot(risk.table = TRUE)`，Stata `sts graph, by(group) risktable`。报告中位生存时间及 95% CI、特定时点生存率（如 1 年、3 年、5 年）。图下方必须附风险人数表。
3. **组间比较**。log-rank 检验（R `survdiff`，Stata `sts test`）；曲线交叉或预期早期差异时补充 Wilcoxon 型检验或 RMST。
4. **Cox 比例风险回归**。R `coxph(Surv(time, event) ~ group + age + ..., data = d)`，Stata `stcox`。调整变量的选择依据因果结构，调 `confounding-dag`。连续变量用限制性立方样条（`rms::rcs`）检查非线性。多中心数据可按中心分层（`strata(center)`）或用脆弱模型。事件数与参数数之比过低时（常用经验值约每个参数 10 个事件，只是粗略参考）减少参数或用惩罚方法。
5. **检查比例风险假设**。Schoenfeld 残差检验：R `cox.zph(fit)` 并画图，Stata `estat phtest, detail`；同时看 log(−log) 生存曲线是否大致平行。不满足时：对该变量分层、加入与时间的交互项（`tt()` 函数）、分时段估计 HR，或改报 RMST。注意大样本中检验很容易显著，应结合残差图判断偏离是否有实际意义。
6. **竞争风险**。存在竞争事件时，用 1 − KM 估计累积发生率会高估。描述用累积发生函数（CIF，R `cmprsk::cuminc` 或 `tidycmprsk`，Stata `stcompet`），组间比较用 Gray 检验。病因学问题报告病因别风险比（cause-specific HR，把竞争事件当删失的 Cox 模型）；预测个体绝对风险时用 Fine-Gray 子分布风险模型（R `crr`，Stata `stcrreg`）。两者回答的问题不同，最好都报告并说明。
7. **时间依存协变量与永恒时间偏倚**。随访中才发生的暴露（如移植、开始某治疗）不能作为基线分组变量，否则产生永恒时间偏倚；应转为计数过程格式的时间依存协变量（R `tmerge`，Stata `stsplit`），或用标志点分析（landmark analysis），在预先规定的标志时间点按当时状态分组。
8. **RMST**。限制平均生存时间不依赖比例风险假设，解释直观（τ 时间内平均多活多少时间）。R `survRM2::rmst2(time, status, arm, tau)`；τ 需预先规定且在两组都有足够随访。
9. **参数与灵活参数模型（按需）**。需要外推到随访期之外（如卫生经济学评价）、需要平滑的风险函数或绝对风险预测时，用 Weibull、对数正态、对数 logistic 等参数模型或 Royston-Parmar 灵活参数模型（R `flexsurv`，Stata `streg`、`stpm2`）。用 AIC、BIC 比较模型，并把拟合曲线叠加在 KM 曲线上目视检查；外推结果对模型选择非常敏感，必须报告多种模型的结果范围，而不是只给一个数字。
10. **记录**。全部代码在笔记本中运行（edit_notebook、run_notebook_cells），图用 `figure-style` 规范；结果表用 `results-table`。主要结论用 research_finding 记录，比例风险检验结果一并保存。

## 产出物

- 笔记本：数据整理、KM、log-rank、Cox、PH 诊断、竞争风险、RMST，可重跑；
- KM 或 CIF 曲线（含风险人数表）；
- 课题文档「生存分析结果」（create_document）：随访汇总、中位生存与时点生存率表、Cox 结果表（HR、95% CI、P）、PH 诊断、敏感性分析。

## 检查清单

- [ ] 时间零点与事件、删失定义一致且写明
- [ ] 中位随访时间用反向 KM 法
- [ ] KM 图附风险人数表，曲线尾部样本少时有说明
- [ ] 做了比例风险检验并报告处理方式
- [ ] 存在竞争事件时没有用 1 − KM
- [ ] 随访中发生的暴露按时间依存变量处理
- [ ] HR 报告了 95% CI，没有只报 P 值

## 常见坑

- 把随访中才发生的事件当基线分组，产生永恒时间偏倚，使暴露组生存显得更好。
- 用 1 − KM 估计有竞争风险时的累积发生率。
- 把 Fine-Gray 的子分布 HR 当作病因学效应解释。
- KM 曲线尾部只剩少数人时解读末端差异。
- 删失与结局相关（信息性删失），如病重者转院失访，却默认删失独立。
- 只报 log-rank P 值，不报效应量。
- PH 假设不满足时仍报告单一 HR 且不加说明。

## 使用案例

### 比较两组的生存结局
**你说**：/survival-analysis 我的课题是【分组/暴露】与【事件结局】的关系，数据是【N 例，时间零点为……，截止日期……】，可能的竞争事件是【……】，请完成生存分析。
**产出**：
- 随访汇总：| 组别 | n | 事件数 | 中位随访（反向 KM） |
- KM/CIF 曲线：【附风险人数表】
- 生存描述表：| 组别 | 中位生存（95% CI） | 【1/3/5】年生存率 |
- Cox 结果表：| 变量 | HR | 95% CI | P |
- PH 诊断：【Schoenfeld 检验与残差图结论】；竞争风险：【CS-HR 与 SHR】
- RMST 差值：【τ 内的差值与 95% CI】
