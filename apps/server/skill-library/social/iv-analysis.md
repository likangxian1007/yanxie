---
slug: iv-analysis
name: 工具变量（IV）
nameEn: Instrumental variables
summary: 用外生工具变量处理内生性，含弱工具检验、AR 置信区间与排他性论证
summaryEn: Address endogeneity with IV, incl. weak-IV tests, AR intervals and exclusion arguments
description: 当关键解释变量存在内生性（遗漏变量、反向因果、测量误差），且有一个只通过该变量影响结果的外生变动来源时加载：给出 2SLS 设定、有效 F 与 tF 弱工具检验、AR 置信区间、排他性论证与 Bartik 工具诊断流程。
category: social
group: 定量 · 因果识别
disciplines: [social, econ]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 解释变量与误差项相关，OLS 有偏，且找到了候选工具变量：自然实验、地理或历史变量、制度规则、份额移动（shift-share / Bartik）工具、法官或审查员随机分派工具。
- 随机实验中存在不完全服从，用随机分配作为实际处理的工具。
- 审稿人要求报告弱工具检验、过度识别检验或排他性讨论。

## 你需要准备

缺项先问成员：

1. 内生变量、结果变量、候选工具变量及其来源和生成方式。
2. 工具变量影响内生变量的机制（相关性论证），以及为什么不通过其他渠道影响结果（排他性论证）。
3. 数据层级与聚类层级，样本量；工具变量个数（恰好识别还是过度识别）。
4. 控制变量与固定效应设定；分析软件（Stata 或 R）。

## 步骤

1. **写出识别论证**。三个条件逐条写：相关性（可检验）、外生性/独立性、排他性（不可检验，只能论证）。在异质性效应下还需单调性，此时 2SLS 估计的是服从者的局部平均处理效应（LATE，Imbens 与 Angrist 1994）。产出：识别论证段落与可能违背排他性的渠道清单。
2. **检索先例**。用 paper_search 查同类工具变量在领域内的使用与批评（例如某类地理或历史工具常被质疑的渠道）。只写真实查到的文献；查不到就说明。
3. **第一阶段与约简式**。
   - Stata：`ivreghdfe y $X (x = z), absorb(id year) cluster(cid) first`，或 `ivreg2 y $X (x = z), cluster(cid) first`
   - R：`fixest::feols(y ~ controls | id + year | x ~ z, cluster = ~cid, data = d)`，再 `fitstat(m, ~ ivf + ivwald + wh + sargan)`
   报告第一阶段系数与符号是否符合机制、约简式（y 对 z）系数。约简式不显著而 2SLS 显著时要特别谨慎。
4. **弱工具检验（按前沿要求）**。
   - 聚类或异方差稳健情形下，不要用 Cragg-Donald F 对照 Stock-Yogo 临界值；单个内生变量时报告 Montiel Olea 与 Pflueger（2013）有效 F：Stata `weakivtest`；多内生变量报告 Kleibergen-Paap rk Wald F 并谨慎解读。
   - 「F > 10」经验法则已不够：Lee、McCrary、Moreira 与 Porter（2022）指出，用常规 t 检验做 5% 水平推断时第一阶段 F 需大于 104.7，否则应使用 tF 调整后的临界值。
   - 报告对弱工具稳健的 Anderson-Rubin（AR）置信区间：Stata `weakiv` 或 `twostepweakiv`，R `ivmodel::AR.test()`，恰好识别时 AR 区间是首选推断。
   - 多个弱工具时可用 LIML 作为对照（Stata `ivregress liml`）。
5. **过度识别与内生性检验**。过度识别时报告 Hansen J（`ivreg2` 自动输出）；注意 J 检验通过不证明工具有效，只说明工具之间不矛盾。内生性检验：`ivreg2` 的 `endog(x)` 选项或 `estat endogenous`。
6. **排他性的半定量检验**。
   - 在不受内生变量影响的子样本中检查工具与结果是否相关（零第一阶段检验）；
   - Conley、Hansen 与 Rossi（2012）「近似外生」：允许工具对结果有直接效应 γ，报告结论在多大 γ 内成立，Stata `plausexog`；
   - 控制被质疑的替代渠道后看系数变化。
7. **份额移动（Bartik）工具专项**。按 Goldsmith-Pinkham、Sorkin 与 Swift（2020）计算 Rotemberg 权重，找出主导份额并检查其与基期特征的相关性（Stata `bartik_weight`）；或按 Borusyak、Hull 与 Jaravel（2022）把识别放在冲击层面，Stata `ssaggregate` 转换到冲击层回归。
8. **写作中的论证顺序**。正文先讲制度背景与工具变量为何会改变内生变量，再给第一阶段和约简式，最后给 2SLS；排他性部分逐条列出最可能的替代渠道，说明为什么可以排除或已经控制，并附近似外生分析，让读者自行判断结论对排他性违背有多敏感。
9. **解释与记录**。说明服从者是谁，可用 Abadie 的 κ 加权描述服从者特征；对比 OLS 与 2SLS 差异并解释方向。全部代码放笔记本（edit_notebook、run_notebook_cells）；工具变量取舍用 ask_decision 交成员拍板；主结果用 research_finding 记录。

## 产出物

- 可复现笔记本：第一阶段、约简式、2SLS、弱工具诊断、AR 区间、过度识别、近似外生敏感性；
- 课题文档「工具变量分析报告」：识别论证、排他性威胁清单与回应、主结果表（OLS、第一阶段、约简式、2SLS 并列，附有效 F、AR 区间、J 统计量）、敏感性图、LATE 解释说明。

## 检查清单

- [ ] 三个识别条件逐条写明，排他性有具体渠道讨论
- [ ] 报告第一阶段、约简式和 2SLS
- [ ] 弱工具用有效 F 或 KP F，并按 tF 或 AR 方法做稳健推断
- [ ] 没有用 Stock-Yogo 临界值判断聚类稳健情形下的 F
- [ ] 过度识别结果的解释没有过度
- [ ] 结论按 LATE 表述
- [ ] 所有数字来自实际运行输出

## 常见坑

- 只说「F 大于 10，不存在弱工具」，没有稳健推断。
- 用滞后一期的内生变量当工具，几乎不满足排他性。
- 工具变量过多导致 2SLS 向 OLS 偏，且 Hansen J 检验失效。
- 第一阶段控制变量与第二阶段不一致（手工两步法），标准误也不对。
- 同一个工具被领域内多篇论文用于不同内生变量，排他性显然冲突。
- 2SLS 系数远大于 OLS 时不解释，直接当作「OLS 低估」。

## 使用案例

### 为内生解释变量构造并检验工具变量
**你说**：/iv-analysis 我的课题是【X 对 Y 的影响】，担心【遗漏变量/反向因果】，候选工具变量是【Z 及其来源】，数据是【样本与层级】，请做 2SLS 并完成弱工具检验和排他性讨论。
**产出**：
- 识别论证：相关性【……】；排他性威胁【渠道 1、渠道 2】及回应
- 结果表：| 模型 | OLS | 第一阶段 | 约简式 | 2SLS |
- 弱工具诊断：有效 F【……】，tF 调整后结论【……】，AR 95% 区间【……】
- 近似外生敏感性：结论在 γ ≤【……】内成立
- LATE 解释：服从者为【……】
