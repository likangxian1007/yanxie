---
slug: did-analysis
name: 双重差分（DID）
nameEn: Difference-in-differences
summary: 用政策前后×处理/对照的差异估计因果效应，含平行趋势与交错处理检验
summaryEn: Estimate causal effects with DID, incl. parallel-trend and staggered-adoption checks
description: 当课题要评估某项政策或干预的效果、手里有处理组和对照组在干预前后的面板数据时加载：给出设定、事件研究、交错 DID 稳健估计量（CS、SA、dCDH、BJS）与稳健性检验流程。
category: social
group: 定量 · 因果识别
disciplines: [social, econ]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 政策、试点、制度改革在某些单位实施、另一些单位未实施，且有实施前后的面板或重复截面数据。
- 处理是一次性同时发生（经典 2×2 或多期同时处理），或分批交错推行（staggered adoption）。
- 已经跑了双向固定效应（TWFE）DID，需要按前沿要求补交错 DID 稳健估计量和平行趋势诊断。

## 你需要准备

缺哪项就问成员，不要猜：

1. 处理定义：哪些单位、哪一期开始受处理；处理是否可能退出（处理状态会反转）；处理是二元还是强度变量。
2. 面板结构：单位 ID、时间变量、是否平衡、处理前至少几期（建议 ≥ 3 期以做事件研究）。
3. 是否存在从未处理组（never-treated）；若没有，只能用尚未处理组（not-yet-treated）做对照。
4. 结果变量、协变量（只用处理前取值或不随时间变化的变量）、聚类层级（通常是处理分配层级）。
5. 使用 Stata 还是 R，笔记本中能否装对应的包。

## 步骤

1. **整理数据与处理时点**。生成首次处理期变量 `gvar`（从未处理设为 0），相对时间 `rel = year - gvar`。画处理推行时间图（R 包 `panelView`，Stata `panelview`），确认处理批次和每批单位数。产出：处理时点分布表。
2. **基准 TWFE 与诊断**。
   - Stata：`reghdfe y treat_post $X, absorb(id year) vce(cluster id)`
   - R：`fixest::feols(y ~ treat_post | id + year, cluster = ~id, data = d)`
   若处理交错，用 Goodman-Bacon 分解检查「已处理组作对照」的比较权重：Stata `bacondecomp y treat_post, ddetail`，R `bacondecomp::bacon()`；用 de Chaisemartin 与 D'Haultfœuille 的负权重诊断 `twowayfeweights y id year treat_post, type(feTR)`。负权重或「晚处理对早处理」比较占比高时，TWFE 结果不能作为主结论。
3. **事件研究与平行趋势**。以处理前一期（rel = −1）为基期估计动态效应，画系数图。前期系数整体不显著是必要但不充分条件：Roth（2022）指出预检验功效常常不足，应报告前期系数的联合检验，并用 Rambachan 与 Roth 的 HonestDiD 做「平行趋势允许偏离 M」的敏感性分析（Stata `honestdid`，R `HonestDiD`）。
4. **交错 DID 稳健估计量**（至少报告两种，互相印证）：
   - Callaway 与 Sant'Anna（2021）：Stata `csdid y $X, ivar(id) time(year) gvar(gvar) notyet` 后接 `estat event`、`estat simple`；R `did::att_gt(yname="y", tname="year", idname="id", gname="gvar", control_group="notyettreated", data=d)`，再 `aggte(type="dynamic")`。协变量默认双重稳健估计。
   - Sun 与 Abraham（2021）：R `feols(y ~ sunab(gvar, year) | id + year, cluster=~id)`；Stata `eventstudyinteract y rel_*, cohort(gvar) control_cohort(never_treat) absorb(id year) vce(cluster id)`。
   - de Chaisemartin 与 D'Haultfœuille：允许处理开关与强度变化，Stata/R `did_multiplegt_dyn y id year treat, effects(5) placebo(3) cluster(id)`。
   - Borusyak、Jaravel 与 Spiess（2024）插补法：Stata `did_imputation y id year gvar, horizons(0/5) pretrends(3)`，R `didimputation`。
   - Wooldridge 扩展 TWFE：Stata `jwdid`，R `etwfe`。
   产出：各估计量的总体 ATT 与动态效应对比表、合并事件研究图。
5. **推断**。在处理分配层级聚类；聚类数少于约 30–40 时用野自助法（Stata `boottest`，R `fwildclusterboot`）。只有一个或极少处理单位时转 `synthetic-control`。
6. **稳健性与安慰剂**。假处理时间（提前 2–3 期）、假处理组随机置换（Stata `ritest`）、剔除同期其他政策影响地区、更换对照组（never vs not-yet）、加入地区×年份或行业×年份固定效应、三重差分（DDD）。详细清单调 `robustness-checks`。
7. **异质性与机制**。按事前特征分组估计；机制部分避免简单「三步法」中介，见 `mediation-moderation`。
8. **结果解读与写作**。说明每个估计量的对照组定义和加权方式：CS 的总体 ATT 按批次规模加权，事件研究按相对时间汇总；不同估计量结论不一致时，先检查样本、对照组和窗口是否相同，再解释差异来源。动态效应逐期增大可能是真实的累积效应，也可能是后期只剩早处理批次造成的构成变化，应报告平衡窗口下的结果作为对照。
9. **记录与拍板**。在笔记本中跑全部代码（edit_notebook、run_notebook_cells），主估计量的选择用 ask_decision 交给成员；关键结果用 research_finding 记录，附代码单元位置。

## 产出物

- 笔记本：数据整理、TWFE、诊断、事件研究、稳健估计量、稳健性检验，全部可重跑；
- 课题文档「DID 分析报告」（create_document）：识别假设、处理时点表、主结果表（TWFE 与各稳健估计量并列）、事件研究图、HonestDiD 敏感性图、稳健性汇总表、局限说明。

## 检查清单

- [ ] 处理时点变量和相对时间无误，从未处理组编码一致
- [ ] 交错处理时已做 Bacon 分解或负权重诊断
- [ ] 至少两种异质性稳健估计量，结论方向一致或已解释差异
- [ ] 事件研究基期、窗口、端点合并方式已写明
- [ ] 报告了前期联合检验和 HonestDiD 敏感性
- [ ] 协变量均为处理前取值
- [ ] 聚类层级与处理分配层级一致，少聚类时用野自助
- [ ] 所有数字来自实际运行输出，没有手填

## 常见坑

- 交错处理下只报 TWFE 系数，已处理组被当作对照导致偏误甚至符号反转。
- 用处理后的协变量做控制，吸收了部分处理效应。
- 把「前期系数不显著」当作平行趋势成立的证明。
- 事件研究窗口两端样本只来自少数批次，却解读为长期效应。
- 处理存在溢出（邻近地区受影响），对照组被污染。
- 不同估计量用了不同样本或对照组，比较时没有说明。

## 使用案例

### 评估分批推行政策的效果
**你说**：/did-analysis 我的课题是【某政策对某结果的影响】，政策在【年份范围】分批在【地区/企业】推行，数据是【单位×年份面板，N 个单位】，请做交错 DID 并检验平行趋势。
**产出**：
- 处理时点分布表：| 批次 | 首次处理年 | 单位数 |
- Bacon 分解：【各类比较的权重】
- 主结果表：| 估计量 | ATT | 标准误 | 95% CI |（TWFE、CS、SA、dCDH）
- 事件研究图：【rel −5 至 +5 系数】
- HonestDiD：【M 取值与稳健置信区间】
- 稳健性汇总与局限：【……】
