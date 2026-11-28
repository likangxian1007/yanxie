---
slug: multiple-comparisons
name: 多重比较校正
nameEn: Multiple comparisons correction
summary: 界定比较族，选 FWER 或 FDR 控制，做事后两两比较并规范报告校正后结果
summaryEn: Define comparison families, choose FWER or FDR control, run post-hoc tests and report adjusted results
description: 当一项研究同时做了多组两两比较、多个结局、多个时间点、多个亚组或大量变量（如组学、脑区、条目）的检验，需要决定是否校正、按什么族校正、用 Bonferroni/Holm/BH 还是 Tukey/Dunnett/Games–Howell 时加载：给出比较族界定、方法选择、R/Python 命令和报告方式。
category: data
group: 统计推断
disciplines: [general, life, social, eng, cs]
stages: [design, analyze]
version: 1
---

## 什么时候用

- ANOVA 或 Kruskal–Wallis 显著后需要事后两两比较。
- 多个处理组都要与同一对照组比较。
- 同一研究检验多个结局、多个时间点、多个亚组。
- 高通量数据（基因、蛋白、代谢物、体素、条目）同时检验成百上千个假设。
- 多方法在多个数据集上比较。

## 你需要准备

缺哪项就问成员：

1. 全部计划进行的检验清单（包括没有显著的），以及每个检验对应的假设。
2. 哪些是主要假设、哪些是次要或探索性的；是否有预注册或分析计划。
3. 比较结构：所有组两两比较、多组对一个对照、事先规定的少数对比。
4. 各组方差是否相近、样本量是否平衡。
5. 研究性质：验证性（误报代价高）还是探索性或筛选性（漏报代价高）。

## 步骤

1. **列出并计数检验**。把实际做过和计划做的所有检验列成表，包括结局、组别、时间点、亚组；不能只列显著的。产出：检验清单。
2. **界定比较族**。一个比较族是共同支撑同一个结论的一组检验，例如「三种处理中哪种有效」的所有两两比较。原则：
   - 主要结局单独成族或事先规定单一主要结局，可不校正；
   - 同一结论依赖的多个检验必须同族校正；
   - 次要与探索性分析可分开成族，但要标明为探索性。
   比较族的划分用 ask_decision 请成员确认，最好在看结果前完成并记录。
3. **选控制目标**：
   - 族错误率（FWER）：控制至少出现一个假阳性的概率，适合验证性研究、少量检验。
   - 错误发现率（FDR）：控制显著结果中假阳性的期望比例，适合大量检验的筛选研究（组学、影像、条目分析）。
4. **选方法**：
   - 通用 p 值校正：Bonferroni（α/m，最保守）；Holm 逐步法（总比 Bonferroni 更有功效，同样控制 FWER，推荐作为默认）；Hochberg（检验正相关时适用）；Benjamini–Hochberg（BH，控制 FDR）；Benjamini–Yekutieli（任意相关结构下控制 FDR，更保守）；Storey q 值（R `qvalue` 包，大规模检验时估计真零假设比例）。
   - ANOVA 后事后比较：全部两两比较且方差齐用 Tukey HSD；方差不齐或样本量不等用 Games–Howell；多组对单一对照用 Dunnett；事先规定的少量对比用计划对比加 Holm；复杂对比用 Scheffé。
   - 非参数：Kruskal–Wallis 后用 Dunn 检验加 Holm 或 BH 校正；Friedman 后用 Nemenyi 或 Conover 检验。
   - 检验高度相关时（多个相关结局、多个时间点）：置换法的 Westfall–Young max-T 比 Bonferroni 更有功效。
5. **运行**（edit_notebook、run_notebook_cells）：
   - R：`p.adjust(p, method="holm")`（可选 `"bonferroni"`、`"hochberg"`、`"BH"`、`"BY"`）；`TukeyHSD(aov(y ~ g))`；`emmeans::emmeans(fit, pairwise ~ g, adjust="tukey")`，对照比较用 `trt.vs.ctrl`；`multcomp::glht(fit, linfct=mcp(g="Dunnett"))`；`rstatix::games_howell_test()`、`rstatix::dunn_test(p.adjust.method="holm")`；`PMCMRplus` 提供 Nemenyi、Conover。
   - Python：`statsmodels.stats.multitest.multipletests(p, method="holm")`（`"fdr_bh"`、`"fdr_by"`）；`statsmodels.stats.multicomp.pairwise_tukeyhsd`；`pingouin.pairwise_tukey`、`pingouin.pairwise_gameshowell`；`scikit-posthocs` 的 `posthoc_dunn`、`posthoc_nemenyi_friedman`；`scipy.stats.dunnett`（SciPy 1.11 及以后）。
   - Stata：`pwcompare g, mcompare(tukey)`、`contrast`、`margins, pwcompare`；SPSS：单因素 ANOVA 的「事后多重比较」选项。
6. **置信区间同步校正**。报告与校正方法一致的同时置信区间（`emmeans` 与 `glht` 会自动给出），而不是未校正的 95% CI 配校正后的 p 值。
7. **特殊情形**：
   - 多个主要结局：可事先规定单一主要结局，或用分层检验程序（fixed-sequence，按事先排定顺序逐个检验，前一个显著才检验下一个；或 gatekeeping 门控策略），临床试验中常见，需在方案中写明；
   - 期中分析：多次查看累积数据要用 α 消耗函数（O'Brien–Fleming 或 Pocock 边界，R `gsDesign`、`rpact`），不能每次都按 0.05 判断；
   - 机器学习多方法多数据集比较：Friedman 检验后做 Nemenyi 事后检验，或以 Holm 校正的 Wilcoxon 符号秩检验与对照方法比较（Demšar 2006），用临界差异图（critical difference diagram）展示；
   - 不做校正也可以，但须满足：比较是少量事先规定的计划对比，或研究明确是探索性的，并在报告中写明未校正及检验个数，让读者自行判断。
8. **报告**。写明比较族的定义、检验个数、校正方法、报告的是校正后 p 值还是调整后的 α；表格列出原始 p 值与校正后 p 值；FDR 方法报告 q 值和阈值（如 q < 0.05）。高通量研究附火山图或 p 值分布直方图。关键结果用 research_finding 记录。

## 产出物

- 笔记本：检验清单、校正计算、事后比较、同时置信区间；
- 课题文档「多重比较说明」（create_document）：比较族定义、方法选择理由、结果表、方法部分报告段落。

结果表：| 比较 | 差值 | 同时 95% CI | 原始 p | 校正后 p | 方法 |

## 检查清单

- [ ] 列出了全部检验，包括不显著的
- [ ] 比较族在看结果前界定并记录
- [ ] 控制目标（FWER 或 FDR）与研究性质匹配
- [ ] 事后比较方法与方差齐性、对照结构匹配
- [ ] 置信区间与 p 值采用一致的校正
- [ ] 报告写明检验个数和校正方法
- [ ] 探索性分析标注清楚

## 常见坑

- 只对显著的几项做校正，或只报告校正后仍显著的部分。
- 默认用 Bonferroni，检验很多时功效过低，可用 Holm 代替。
- 把整篇论文的全部检验当作一个族，过度校正。
- ANOVA 整体不显著仍挑出某对显著的两两比较大做文章。
- 大量组学检验只用未校正 p < 0.05 筛选。
- 校正了 p 值，图上仍标注未校正的显著性星号。

## 使用案例

### 多组实验的事后比较
**你说**：/multiple-comparisons 我的课题是【研究问题】，有【k】组（其中【对照组】），结局是【变量】，每组【n】，我想知道【所有两两之间/各组与对照】的差异，另外还有【次要结局或时间点】，请定比较族并做校正。
**产出**：
- 检验清单：| 编号 | 结局 | 比较 | 族 | 主要/次要 |
- 方法选择：【FWER/FDR，Tukey/Dunnett/Games–Howell/Holm 及理由】
- 结果表：| 比较 | 差值 | 同时 95% CI | 原始 p | 校正后 p |
- 报告段落：【比较族定义、检验个数、校正方法】
