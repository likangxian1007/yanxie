---
slug: psm-matching
name: 倾向得分匹配与加权
nameEn: Propensity score matching and weighting
summary: 基于可观测变量做匹配或加权，检查平衡性并做未观测混杂敏感性分析
summaryEn: Match or weight on observables, check balance and run sensitivity to unobserved confounding
description: 当只能假设处理分配取决于可观测变量、需要用倾向得分匹配、逆概率加权、熵平衡或双重稳健方法估计处理效应时加载：给出协变量选择、匹配设定、平衡诊断（SMD）、效应估计与 Rosenbaum 界、E 值等敏感性分析流程。
category: social
group: 定量 · 因果识别
disciplines: [social, econ, life]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 观察性数据中，处理组与对照组在事前特征上差异明显，需要构造可比对照组。
- 无法找到自然实验、断点或工具变量，只能依赖「条件独立假设」（在可观测协变量给定下处理分配与潜在结果独立）。
- 作为 DID 前的样本预处理（PSM-DID），或作为主回归的稳健性检验。

注意：匹配不能处理未观测混杂；结论强度取决于协变量是否充分和敏感性分析结果。

## 你需要准备

缺项先问成员：

1. 处理变量定义与处理时间点；结果变量。
2. 候选协变量清单，并确认每个都是处理发生之前测得的。
3. 目标估计量：ATT（处理组平均效应，最常用）还是 ATE。
4. 样本量、处理组占比；是否有面板结构（需要按年匹配还是一次匹配）。
5. 使用 Stata 还是 R。

## 步骤

1. **选协变量**。依据理论和 DAG 选择同时影响处理和结果的变量；不要放处理后变量、不要放只影响处理不影响结果的强预测变量（会降低重叠、放大偏误）。产出：协变量清单及理由。
2. **估计倾向得分并检查重叠**。Logit 或 Probit；也可用广义提升模型（R `WeightIt` 中 `method = "gbm"`）。画两组倾向得分分布图，检查共同支撑区间；必要时按 Crump 等（2009）规则剔除得分在 [0.1, 0.9] 之外的样本，并报告剔除数量。
3. **匹配或加权（按设定选择，至少比较两种）**。
   - R：`MatchIt::matchit(d ~ x1 + x2, data = df, method = "nearest", distance = "glm", caliper = 0.2, std.caliper = TRUE, ratio = 1, replace = FALSE)`；也可用 `method = "full"`（完全匹配）、`"optimal"`、`"genetic"`、`"cem"`（粗化精确匹配）。
   - Stata：`teffects psmatch (y) (d x1 x2, logit), atet nn(1) caliper(0.05)`；`psmatch2 d x1 x2, outcome(y) neighbor(1) caliper(0.05) common` 后接 `pstest x1 x2, both`。
   - 加权：逆概率加权 `teffects ipw`，双重稳健 `teffects ipwra` 或 `teffects aipw`；熵平衡 Stata `ebalance`，R `WeightIt(method = "ebal")`。
   卡尺经验值：倾向得分 logit 标准差的 0.2 倍（Austin 2011）。King 与 Nielsen（2019）指出单纯倾向得分最近邻匹配可能加剧不平衡，建议优先完全匹配、遗传匹配、CEM 或加权方法并比较结果。
4. **平衡诊断**。R `cobalt::bal.tab(m, un = TRUE, stats = c("m", "v", "ks"))`、`love.plot()`；Stata `tebalance summarize`。标准：标准化均值差 |SMD| < 0.1（严格）或 < 0.25（宽松），方差比在 0.5–2 之间。不要用 t 检验 p 值判断平衡（受样本量影响）。不平衡则回到步骤 1–3 调整设定，迭代时不看结果变量。
5. **估计效应**。匹配后在匹配样本上回归（可加入协变量做偏差校正），R 用 `marginaleffects::avg_comparisons(fit, variables = "d", vcov = ~subclass, newdata = subset(md, d == 1), wts = "weights")`；最近邻匹配的标准误用 Abadie-Imbens 方法（`teffects` 默认提供），不要用简单自助法。
6. **敏感性分析**。
   - Rosenbaum 界：R `rbounds` 或 `sensitivitymw`，Stata `rbounds`，报告结论失效时的 Γ 值；
   - E 值（VanderWeele 与 Ding 2017）：R `EValue`；
   - 遗漏变量敏感性（Cinelli 与 Hazlett 2020）：R/Stata `sensemakr`，报告稳健值 RV 并以已观测强协变量作基准。
7. **与面板和双重差分结合**。用匹配做 DID 的样本预处理时，只用处理前一期或处理前多期均值的协变量做匹配，匹配完成后固定对照组，再在匹配样本上估计 DID；逐年重新匹配会让对照组构成不断变化，必须说明理由。更规范的做法是直接用 Callaway 与 Sant'Anna 估计量中的双重稳健方法处理协变量（见 `did-analysis`）。另外，匹配样本只代表共同支撑区域内的处理组，写结论时要说明外推范围，并报告未匹配上的处理组与已匹配处理组在主要特征上的差异。
8. **记录与拍板**。全部在笔记本中运行（edit_notebook、run_notebook_cells）；方法选择（匹配还是加权、卡尺、比例）用 ask_decision 交成员拍板，平衡表与主效应用 research_finding 记录。

## 产出物

- 可复现笔记本：倾向得分模型、重叠图、多种匹配/加权、平衡诊断、效应估计、敏感性分析；
- 课题文档「匹配分析报告」：协变量清单与理由、共同支撑与剔除说明、平衡表与 Love 图、效应估计对比表、敏感性分析结果、局限说明。

## 检查清单

- [ ] 协变量均为处理前测量，无坏控制
- [ ] 报告了倾向得分重叠图和剔除样本数
- [ ] 用 SMD 和方差比判断平衡，所有协变量 |SMD| 达标
- [ ] 至少比较两种匹配或加权方法
- [ ] 标准误方法与匹配方式匹配
- [ ] 做了 Rosenbaum 界、E 值或 sensemakr 中至少一种
- [ ] 结论措辞体现条件独立假设的局限

## 常见坑

- 反复调匹配设定直到结果显著（看着结果调参）。
- 用匹配前后 t 检验不显著作为平衡依据。
- 把 PSM 说成「解决了内生性」；它只处理可观测选择。
- PSM-DID 中每年重新匹配导致对照组不断变化，未说明。
- 卡尺过严丢掉大量处理组，估计对象已不是原 ATT。
- 遗漏报告未匹配上的处理组样本特征。
- 把倾向得分模型的预测准确度（如 AUC 很高）当作好事；处理组与对照组过于可分恰恰说明重叠不足，匹配后的比较依赖少数样本。
- 同一协变量既用于匹配又在结果回归中以不同形式出现，却没有说明，读者无法判断估计依赖哪一步。

## 使用案例

### 用匹配构造可比对照组
**你说**：/psm-matching 我的课题是【处理 D 对结果 Y 的影响】，处理组【N1】个、对照组【N0】个，候选协变量是【变量列表】，请做匹配和加权，检查平衡并做敏感性分析。
**产出**：
- 协变量清单与理由：【……】
- 重叠图与剔除样本：【剔除数量与特征】
- 平衡表：| 协变量 | 匹配前 SMD | 匹配后 SMD | 方差比 |
- 效应对比：| 方法 | ATT | 标准误 | 95% CI |（最近邻、完全匹配、IPW、熵平衡）
- 敏感性：Γ =【……】时结论失效；E 值【……】
