---
slug: mediation-moderation
name: 中介与调节效应
nameEn: Mediation and moderation analysis
summary: 中介效应的自助法与因果中介分析、调节效应与简单斜率、被调节的中介
summaryEn: Bootstrap and causal mediation, moderation with simple slopes, and moderated mediation
description: 当课题要检验「X 通过 M 影响 Y」的机制，或「X 对 Y 的影响随 W 变化」时加载：给出自助法间接效应、因果中介与敏感性分析、交互项与 Johnson-Neyman 区间、被调节中介指数，以及经济学因果研究中的机制分析做法。
category: social
group: 定量 · 因果识别
disciplines: [social, econ]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 主效应成立后要检验作用机制（中介）或边界条件（调节）。
- 心理学、管理学、传播学问卷研究中的中介、调节、被调节的中介模型。
- 经济学因果识别论文的机制分析与异质性分析。

## 你需要准备

缺项先问成员：

1. 理论模型图：X、Y、中介 M、调节 W、控制变量，以及每条路径的理论依据。
2. 研究设计：截面问卷、纵向多时点、实验（X 是否随机）、观察性面板。
3. 变量的测量方式（潜变量量表还是观测变量）、样本量。
4. 所属领域的惯例（心理管理类多用 PROCESS 或 SEM；经济学因果研究审稿更关注识别）。

## 步骤

1. **先判断能做多强的推断**。中介分析的因果解释需要「序贯可忽略」：X 对 M、X 对 Y、M 对 Y 三段都没有未控制混杂。即便 X 随机分配，M 也不是随机的。截面问卷只能做「与机制一致」的描述。产出：一段说明本研究中介结论的证据强度。
2. **中介效应（心理、管理、传播常用）**。
   - 不再以 Baron 与 Kenny 逐步法和 Sobel 检验为主；用间接效应 a×b 的偏差校正或百分位自助置信区间（5000 次重抽样），区间不含 0 则间接效应显著（Preacher 与 Hayes 2008；Hayes 2022 第 3 版 PROCESS）。
   - SPSS/SAS/R 用 PROCESS 宏：模型 4（简单中介）、模型 6（链式中介）；
   - R：`lavaan` 定义 `ind := a*b`，`sem(model, data, se = "bootstrap", bootstrap = 5000)`，再 `parameterEstimates(fit, boot.ci.type = "bca.simple")`；
   - Stata：`sem (M <- X) (Y <- M X)` 后 `estat teffects`，自助法用 `bootstrap` 前缀；
   - 潜变量中介用 SEM（转 `sem-analysis`）。
3. **因果中介分析**（Imai、Keele 与 Tingley 2010）。R `mediation::mediate(model.m, model.y, treat = "X", mediator = "M", boot = TRUE, sims = 1000)`，报告平均因果中介效应（ACME）、直接效应（ADE）、总效应和中介比例；用 `medsens()` 做敏感性分析，报告 ACME 变为 0 时的误差相关 ρ。Stata `medeff` 与 `medsens`。存在处理后混杂时考虑交互效应分解（VanderWeele 2015）。
4. **经济学因果研究中的机制分析**。江艇（2022，《中国工业经济》）指出「三步法」在因果识别框架下存在严重问题：M 对 Y 的回归通常不可识别。推荐做法：只用同一识别策略估计 X 对 M 的因果效应，M 对 Y 的作用用理论和既有文献论证；或用异质性分析（机制越强的子样本效应越大）提供间接证据。用 ask_decision 请成员决定采用哪种机制论证方式。
5. **调节效应**。
   - 模型 Y = b0 + b1X + b2W + b3X·W + 控制；连续变量可中心化以便解释主效应（中心化不改变 b3 和其显著性）。
   - 简单斜率：W 取均值 ±1 标准差或有实际意义的取值；Johnson-Neyman 区间给出 X 效应显著的 W 范围。R `interactions::sim_slopes(fit, pred = X, modx = W, johnson_neyman = TRUE)`、`interact_plot()`；Stata `margins, dydx(X) at(W = (…))` 后 `marginsplot`。PROCESS 模型 1。
   - 检查交互是否线性、W 的共同支撑是否充足：Hainmueller、Mummolo 与 Xu（2019）的 `interflex`（R、Stata），用分箱估计和核估计。
   - 经济学中常以分组回归做异质性，组间系数差异需检验（似无相关 `suest` 或交互项、自助法组间差异检验）。
6. **被调节的中介**。PROCESS 模型 7（调节前半路径）、14（调节后半路径）、58 等；报告被调节中介指数（Hayes 2015）及其自助置信区间，以及 W 不同取值下的条件间接效应。
7. **设计上加强机制证据**。条件允许时把 X、M、Y 分在不同时点测量（至少三波纵向数据），或在实验中同时操纵中介（并行设计、交叉设计），比单次截面问卷更能支持中介结论；调节变量应在 X 之前测量或不受 X 影响，否则交互项解释会被污染。
8. **执行与记录**。在笔记本中实现（edit_notebook、run_notebook_cells），画中介路径图和调节效应图并用 view_image 检查；主要结论用 research_finding 记录，注明证据强度。

## 产出物

- 可复现笔记本：中介、调节、被调节中介的估计与作图；
- 课题文档「机制与边界条件分析」：理论模型图、证据强度说明、中介结果表（路径系数、间接效应及自助 CI、ACME 与敏感性 ρ）、调节结果表与简单斜率图、Johnson-Neyman 区间、被调节中介指数。

## 检查清单

- [ ] 写明中介结论的证据强度和所需假设
- [ ] 间接效应用自助置信区间，不只用逐步法或 Sobel
- [ ] 做了因果中介敏感性分析或说明为何不做
- [ ] 经济学因果研究中没有直接用「三步法」宣称机制
- [ ] 调节效应报告简单斜率或 Johnson-Neyman 区间并作图
- [ ] 分组回归的组间系数差异做了检验
- [ ] 被调节中介报告了指数及 CI

## 常见坑

- 截面数据上的中介写成「X 导致 M 进而导致 Y」的因果结论。
- 中介变量与结果在同一时点同一问卷自报，共同方法偏差放大间接效应。
- 两组分别显著与不显著，就说存在调节效应。
- 交互项显著但未画图，主效应解读错误（未中心化时 b1 是 W = 0 时的效应）。
- 中介比例大于 100% 或为负时未解释（可能存在遮掩效应）。
- 自助法次数过少或未设随机种子，结果不可复现。

## 使用案例

### 检验机制与边界条件
**你说**：/mediation-moderation 我的课题是【X 对 Y 的影响】，想检验中介【M】和调节【W】，数据是【问卷/面板，样本量】，研究设计是【截面/多时点/实验】，请选择合适的方法并完成分析。
**产出**：
- 证据强度说明：【本设计可支持的结论类型】
- 中介结果：| 路径 | 系数 | 自助 95% CI |；ACME【……】，敏感性 ρ【……】
- 调节结果：交互项【……】；简单斜率图；J-N 区间 W ∈【……】
- 被调节中介指数：【……】，CI【……】
