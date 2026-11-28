---
slug: test-selection
name: 统计检验选择
nameEn: Choosing a statistical test
summary: 按研究目的、结局类型、组数与配对结构选出合适的检验或模型，并核对前提
summaryEn: Pick the right test or model by aim, outcome type, number of groups and pairing, and check assumptions
description: 当需要决定用什么统计方法比较组间差异、检验关联、分析配对或重复测量数据，或不确定该用 t 检验还是非参数检验、卡方还是 Fisher、方差分析还是混合模型时加载：给出决策路径、前提检验、R/Python/SPSS/Stata 命令和报告格式。
category: data
group: 统计推断
disciplines: [general, life, social, eng, econ]
stages: [design, analyze]
version: 1
---

## 什么时候用

- 写分析计划或预注册时，要为每个假设指定检验方法。
- 数据已收集，不确定哪种检验与设计匹配。
- 前提条件（正态、方差齐性、期望频数）可能不满足，需要替代方法。
- 审稿人质疑检验选择。

复杂模型的诊断转 `regression-diagnostics`；多组两两比较的校正转 `multiple-comparisons`；生存数据转 `survival-analysis`；面板与因果识别转 `causal-identification`。

## 你需要准备

缺哪项就问成员：

1. 研究假设：比较差异、检验关联、预测，还是检验等效或非劣效。
2. 结局变量类型：连续、有序、二分类、多分类、计数、时间—事件。
3. 分组：几组；组间独立还是配对、重复测量、区组、聚类。
4. 样本量与各组人数。
5. 是否需要控制协变量。
6. 是否有事先的分析计划（检验应在看结果前确定）。

## 步骤

1. **先定分析单位与独立性**。确认统计单位是什么（受试者、动物、细胞培养皿、学校）；同一单位的多次测量不是独立样本。数据有嵌套或重复测量时，直接考虑 `mixed-effects-model`，不要先做独立样本检验。
2. **按决策路径选方法**：

   | 目的 | 结局 | 设计 | 参数方法 | 非参数或替代 |
   | --- | --- | --- | --- | --- |
   | 两组比较 | 连续 | 独立 | Welch t 检验（默认，不假定方差齐） | Mann–Whitney U |
   | 两组比较 | 连续 | 配对 | 配对 t 检验 | Wilcoxon 符号秩 |
   | 多组比较 | 连续 | 独立 | 单因素 ANOVA；方差不齐用 Welch ANOVA | Kruskal–Wallis |
   | 多组比较 | 连续 | 重复测量 | 重复测量 ANOVA 或线性混合模型 | Friedman |
   | 多因素 | 连续 | 析因 | 多因素 ANOVA（含交互） | 对齐秩变换 ART |
   | 控制协变量 | 连续 | 独立 | ANCOVA 或线性回归 | 秩回归、分位数回归 |
   | 两组比较 | 二分类 | 独立 | Pearson χ²；期望频数 < 5 的格子超过 20% 时用 Fisher 精确检验 | — |
   | 两组比较 | 二分类 | 配对 | McNemar | — |
   | 多次配对 | 二分类 | 重复 | Cochran's Q 或 GEE、混合 logistic | — |
   | 有序结局 | 有序 | 独立 | 有序 logistic 回归 | Mann–Whitney、Kruskal–Wallis |
   | 关联 | 连续—连续 | — | Pearson r | Spearman ρ、Kendall τ |
   | 预测或控制混杂 | 二分类 | — | logistic 回归 | — |
   | 计数结局 | 计数 | — | Poisson；过度离散用负二项 | — |
   | 一致性 | 连续 | 两方法 | ICC、Bland–Altman | — |
   | 等效或非劣效 | 任意 | — | TOST 双单侧检验 | — |

3. **核对前提**（在笔记本中运行，edit_notebook、run_notebook_cells）：
   - 正态性：以 QQ 图与残差图为主，Shapiro–Wilk 检验为辅；大样本时轻微偏离不影响 t 检验，小样本强偏态才改用非参数方法或变换；正态性指的是残差或各组内分布，而不是合并数据。
   - 方差齐性：Levene 或 Brown–Forsythe 检验；默认使用 Welch 方法，可以不做「先检验再选择」的两步法。
   - 球形性（重复测量 ANOVA）：Mauchly 检验，违背时用 Greenhouse–Geisser 校正。
   - 期望频数（χ²）：查看 `chisq.test()$expected`。
4. **写出命令**：
   - R：`t.test(y ~ g, data=d)`（默认 Welch）、`t.test(x, y, paired=TRUE)`、`wilcox.test()`、`oneway.test(y ~ g)`、`aov()`、`kruskal.test()`、`friedman.test()`、`chisq.test()`、`fisher.test()`、`mcnemar.test()`、`cor.test(method="spearman")`；`rstatix` 与 `afex::aov_ez()` 便于输出整洁结果；`TOSTER` 做等效检验。
   - Python：`scipy.stats.ttest_ind(a, b, equal_var=False)`、`ttest_rel`、`mannwhitneyu`、`wilcoxon`、`kruskal`、`friedmanchisquare`、`chi2_contingency`、`fisher_exact`；`pingouin` 的 `ttest`、`welch_anova`、`rm_anova` 同时给出效应量；`statsmodels` 做回归与 McNemar。
   - Stata：`ttest y, by(g) unequal`、`ranksum`、`signrank`、`oneway`、`kwallis`、`tabulate a b, chi2 exact`、`mcc`。
   - SPSS：分析 → 比较平均值 / 非参数检验 / 描述统计 → 交叉表。
5. **考虑更合适的替代**：
   - 前后测设计：比较两组的变化值不如以基线为协变量的 ANCOVA（功效更高，且不受基线不平衡影响），随机对照试验的主分析常用此法；
   - 分布未知、样本小：置换检验（R `coin::oneway_test()`，Python `scipy.stats.permutation_test`）或 bootstrap 置信区间，前提比 t 检验更少；
   - 有序量表单题（如 5 点李克特）：有序 logistic 或 Mann–Whitney，多题合成的量表分可按连续变量处理；
   - 比例或率的比较需要调整混杂时，直接用 logistic 或 Poisson 回归，不必先做卡方检验；
   - 组数多、条件多的复杂设计，统一用回归或混合模型表达，比拼接多个简单检验更一致。
6. **单侧与双侧**。默认双侧；单侧必须在看数据前有方向性假设并写入分析计划。
7. **拍板与记录**。把每个假设对应的检验列成表，用 ask_decision 请成员确认，确认后用 memory_write 记录，避免后续换检验。
8. **报告格式**（APA 第 7 版风格）：检验名称、统计量、自由度、精确 p 值、效应量及 95% CI，例如「Welch t(【df】) = 【t】，p = 【p】，d = 【d】，95% CI【下限，上限】」。p < 0.001 时写 p < .001，不写 p = 0.000。效应量计算见 `effect-size-ci`。

## 产出物

- 课题文档「统计分析计划」（create_document）：| 假设 | 结局 | 设计 | 主检验 | 前提核对 | 替代方法 | 效应量 | 校正 |
- 笔记本：前提检验与正式检验代码，结果按报告格式输出。

## 检查清单

- [ ] 分析单位明确，重复测量和嵌套未被当作独立样本
- [ ] 检验与结局类型、组数、配对结构匹配
- [ ] 前提核对以图形为主，未机械依赖正态性检验 p 值
- [ ] 两组连续结局默认用 Welch 方法
- [ ] 单侧检验有事先依据
- [ ] 检验方法在看结果前确定并记录
- [ ] 报告包含统计量、自由度、精确 p 值和效应量

## 常见坑

- 多组比较直接做多次 t 检验，不做整体检验也不校正。
- 配对数据用独立样本检验，功效大幅下降。
- 对每只动物的多个细胞做 t 检验，把细胞数当作 n。
- 正态性检验不显著就认为数据正态，或大样本中轻微偏离就放弃参数方法。
- 先跑参数检验不显著，再换非参数检验直到显著。
- 把非参数检验说成「比较中位数」（Mann–Whitney 检验的是分布位置差异，只有在形状相同时才等价于中位数比较）。

## 使用案例

### 为分析计划指定检验
**你说**：/test-selection 我的课题是【研究问题】，假设有【H1、H2……】，结局是【变量及类型】，分组是【组数，独立/配对/重复测量】，每组约【n】，请为每个假设选检验并写出前提核对和替代方法。
**产出**：
- 统计分析计划表：| 假设 | 结局 | 设计 | 主检验 | 前提核对 | 替代方法 | 效应量 |
- 前提核对结果：【QQ 图、方差齐性、期望频数】
- 命令：【R/Python/Stata 代码】
- 报告模板：【检验名】(【df】) = 【统计量】，p = 【p】，【效应量】 = 【值】，95% CI【……】
