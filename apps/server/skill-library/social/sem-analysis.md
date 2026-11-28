---
slug: sem-analysis
name: 结构方程模型（SEM）
nameEn: Structural equation modeling
summary: 测量模型与结构模型两步法，含拟合指标、信效度、共同方法偏差与测量不变性
summaryEn: Two-step SEM with fit indices, reliability and validity, common-method bias and invariance
description: 当课题用多题项量表测量潜变量、要检验潜变量之间的路径关系或多组比较时加载：给出 CFA 测量模型、估计方法选择、拟合指标阈值、CR/AVE/HTMT、共同方法偏差检验、测量不变性和结构模型报告流程（lavaan、Mplus、Stata sem）。
category: social
group: 定量 · 问卷与测量
disciplines: [social, econ]
stages: [analyze]
version: 1
---

## 什么时候用

- 问卷研究中有多个潜变量（每个由 3 个以上题项测量），要检验理论模型中的路径关系。
- 需要做验证性因子分析（CFA）、多组比较（性别、地区、时间）或纵向测量不变性。
- 审稿人要求报告拟合指标、区分效度、共同方法偏差。

量表本身的开发与初步信效度见 `scale-development`；只有观测变量的中介调节见 `mediation-moderation`。

## 你需要准备

缺项先问成员：

1. 理论模型图：潜变量、题项归属、假设路径。
2. 数据：样本量、题项计分方式（5 点、7 点李克特或二分），是否有反向题且是否已转码。
3. 缺失情况与正态性（偏度、峰度）。
4. 是否单一来源、同一时点自报（关系到共同方法偏差）。
5. 软件偏好：R `lavaan`、Mplus、Stata `sem`、AMOS；若为预测导向考虑 PLS-SEM。

## 步骤

1. **数据准备与样本量**。检查缺失（缺失随机时用全信息最大似然 FIML，lavaan `missing = "fiml"`）、单变量偏度绝对值 < 2、峰度绝对值 < 7 的常用判断、多元正态（Mardia 检验，R `MVN`）。样本量经验下限 200，或按模型自由度与 RMSEA 做功效分析（R `semPower`）。
2. **选估计方法**。连续且近似正态用 ML；非正态用稳健 ML（`estimator = "MLR"`，Satorra-Bentler 校正）；题项为 4 点及以下有序类别或严重偏态时用 WLSMV（`ordered = TRUE`）。
3. **测量模型（CFA）**。R：`fit <- cfa(model, data = d, estimator = "MLR")`，`summary(fit, fit.measures = TRUE, standardized = TRUE)`。
   - 拟合指标（Hu 与 Bentler 1999）：CFI 与 TLI ≥ 0.95 良好、≥ 0.90 可接受；RMSEA ≤ 0.06 良好、≤ 0.08 可接受，并报告 90% 置信区间；SRMR ≤ 0.08；χ² 及自由度照常报告。这些是经验阈值，不是硬性标准。
   - 标准化载荷建议 ≥ 0.5，理想 ≥ 0.7。
   - 修正指数（`modindices(fit, sort = TRUE)`）只在有理论依据时采纳，例如同一构念内措辞相近题项的误差相关；不允许跨构念加误差相关来凑拟合。
4. **信度与效度**。
   - 组合信度 CR ≥ 0.7，McDonald's ω（R `semTools::compRelSEM()`）；
   - 收敛效度：平均方差抽取量 AVE ≥ 0.5（`semTools::AVE()`）；
   - 区分效度：HTMT < 0.85（严格）或 < 0.90（Henseler 等 2015，`semTools::htmt()`）；Fornell-Larcker 准则（AVE 平方根大于构念间相关）作为补充。
5. **共同方法偏差**。程序控制写入设计（Podsakoff 等 2003：时间分离、匿名、题项顺序）。统计检验：Harman 单因素检验只作为最弱证据；推荐未测量潜在方法因子（ULMC）比较拟合与载荷变化，或标记变量法（marker variable），或 CFA 比较单因子模型与多因子模型的拟合差异。
6. **结构模型**。在测量模型基础上估计路径：`sem(model, data, estimator = "MLR")`。报告标准化路径系数、标准误、p 值、R²；间接效应用自助置信区间（见 `mediation-moderation`）。比较竞争模型时用 χ² 差异检验（嵌套，MLR 下用 Satorra-Bentler 缩放差异 `lavTestLRT`）或 AIC、BIC。
7. **测量不变性（多组或纵向）**。依次估计构形、度量（载荷等同）、标量（截距等同）、严格不变性：`cfa(model, data, group = "g", group.equal = c("loadings", "intercepts"))`，`semTools::measEq.syntax()` 可自动生成。判断标准：ΔCFI ≤ 0.01（Cheung 与 Rensvold 2002），ΔRMSEA ≤ 0.015（Chen 2007）。标量不变性成立后才可比较潜变量均值；不成立时考虑部分不变性。
8. **PLS-SEM 情形**。目标是预测、样本较小或含形成性构念时可用 SmartPLS 或 R `seminr`，报告 HTMT、自助路径显著性、PLSpredict；不要用协方差 SEM 的拟合指标套用。
9. **结果写作**。先报告测量模型再报告结构模型；假设检验表逐条写明路径、标准化系数和是否支持；拟合指标不理想时如实报告并讨论可能原因，不要只挑选达标的指标。横截面数据的结构模型只能说明数据与理论模型相容，不能证明因果方向，讨论部分要写明。
10. **记录**。在笔记本中运行（edit_notebook、run_notebook_cells），模型修改每一步写入修改日志；涉及删题项、加误差相关的决定用 ask_decision 请成员确认；最终结果用 research_finding 记录。

## 产出物

- 可复现笔记本：数据检查、CFA、信效度、共同方法偏差、结构模型、不变性检验；
- 课题文档「结构方程模型分析报告」：模型图、估计方法及理由、拟合指标表、载荷与信效度表（载荷、CR、AVE、ω）、HTMT 矩阵、共同方法偏差检验、路径系数表、不变性检验表、模型修改日志。

## 检查清单

- [ ] 估计方法与数据类型匹配（MLR 或 WLSMV 的选择有说明）
- [ ] 报告 χ²、df、CFI、TLI、RMSEA（含 90% CI）、SRMR
- [ ] 报告 CR、AVE、HTMT
- [ ] 共同方法偏差不只依赖 Harman 单因素检验
- [ ] 所有模型修改都有理论依据并记录在修改日志
- [ ] 多组比较前完成测量不变性检验
- [ ] 数字均来自运行输出

## 常见坑

- 依据修正指数大量添加误差相关，模型成为数据拟合而非理论检验。
- 有序类别题项按连续变量用 ML 估计。
- 把拟合良好等同于模型正确；等价模型可能拟合完全相同。
- 跳过测量模型直接估计结构模型。
- 未做不变性检验就比较组间路径或均值。
- 删题项只为提高 AVE，导致构念内容效度受损。
- 样本量偏小却估计参数很多的复杂模型，出现负的误差方差或标准化载荷大于 1 等不合理解，仍照常报告。

## 使用案例

### 检验问卷研究的理论模型
**你说**：/sem-analysis 我的课题是【理论模型名称】，潜变量有【构念列表及题项数】，样本量【N】，数据来自【单一来源自报/多来源】，请做测量模型和结构模型并报告信效度。
**产出**：
- 拟合指标表：| 模型 | χ²/df | CFI | TLI | RMSEA [90% CI] | SRMR |
- 测量模型表：| 构念 | 题项 | 标准化载荷 | CR | AVE | ω |
- HTMT 矩阵：【构念两两 HTMT】
- 共同方法偏差：ULMC 比较【……】
- 路径系数表：| 假设 | 路径 | β | SE | p | 是否支持 |
- 不变性检验：| 层级 | CFI | ΔCFI | RMSEA | ΔRMSEA |
