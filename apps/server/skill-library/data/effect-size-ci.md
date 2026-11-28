---
slug: effect-size-ci
name: 效应量与置信区间报告
nameEn: Effect sizes and confidence intervals
summary: 为每个检验选对效应量，算出置信区间，并按原始单位和标准化两种方式报告
summaryEn: Choose the right effect size for each test, compute its CI, and report in raw and standardized units
description: 当结果只有 p 值、需要补效应量和置信区间，或不确定该报 Cohen's d、Hedges' g、η²、ω²、OR、RR、Cramér's V、Cliff's delta 中哪一个、区间怎么算、大小怎么解释时加载：给出效应量选择表、非中心分布与 bootstrap 区间、R/Python/Stata 命令和报告写法。
category: data
group: 统计推断
disciplines: [general, life, social, eng, econ]
stages: [analyze, write]
version: 1
---

## 什么时候用

- 论文结果只报告了 p 值，期刊或审稿人要求补充效应量和置信区间（APA 第 7 版、CONSORT 2010 第 17a 条都要求）。
- 需要为元分析或后续研究的样本量计算提供效应量。
- 显著结果效应很小或不显著结果效应不小，需要讨论实际意义。
- 不确定配对设计、方差分析、列联表、非参数检验该用哪种效应量。

## 你需要准备

缺哪项就问成员：

1. 每个检验的设计：两组独立、配对、多组、析因、相关、回归、列联表。
2. 原始数据，或至少各组均值、标准差、样本量、检验统计量。
3. 结局的原始单位及其实际意义（多大的差别在本领域有意义，是否有最小重要差异 MCID）。
4. 报告用途：论文正文、元分析数据提取、样本量计算。

## 步骤

1. **优先报告原始单位的效应**。均值差、中位数差、比率差、风险差加 95% CI，单位有实际意义时它比标准化效应量更好解释。标准化效应量用于跨研究比较和元分析。
2. **按设计选效应量**：

   | 设计 | 效应量 | 说明 |
   | --- | --- | --- |
   | 两组独立均值 | Cohen's d；小样本用 Hedges' g | g 对 d 做小样本偏差校正 |
   | 方差差异大 | Glass's Δ | 用对照组 SD 标准化 |
   | 配对或前后测 | d_z（差值均值/差值 SD）或 d_av | Lakens（2013），需写明是哪一种 |
   | 单因素或多因素 ANOVA | η²、偏 η²、ω²、偏 ω² | ω² 偏差更小；偏 η² 不能跨设计比较 |
   | 回归 | 未标准化系数、标准化 β、R²、Cohen's f² | f² = ΔR² / (1 − R²) |
   | 相关 | r 或 ρ | 本身就是效应量 |
   | 二分类结局 | 风险差 RD、风险比 RR、比值比 OR、需治疗人数 NNT（风险差绝对值的倒数） | 结局常见时 OR 会夸大 RR |
   | 列联表 | φ（2×2）、Cramér's V | 依赖表的维度 |
   | Mann–Whitney、Wilcoxon | 秩二列相关 r_rb、Cliff's delta、概率优势 | 与 AUC 可以互相换算 |
   | Kruskal–Wallis | ε²（秩 epsilon 平方） | |
   | 诊断与分类 | AUC、灵敏度、特异度 | 附 CI |

3. **计算置信区间**（edit_notebook、run_notebook_cells）：
   - d、g、η²、ω² 的精确 CI 基于非中心 t 或非中心 F 分布；
   - 分布未知或效应量复杂时用 bootstrap，推荐 BCa 区间，重复 ≥ 2000 次（R `boot::boot.ci(type="bca")`），固定种子；
   - OR、RR 在对数尺度上计算 CI 再取指数。
   命令：
   - R：`effectsize` 包（`cohens_d()`、`hedges_g()`、`eta_squared()`、`omega_squared()`、`cramers_v()`、`rank_biserial()`，均返回 CI），`effsize::cliff.delta()`，`MBESS::ci.smd()`，`epitools::riskratio()`、`oddsratio()`；
   - Python：`pingouin.compute_effsize()` 与 `compute_esci()`，`pingouin.ttest()` 输出包含 d 与 CI；`scipy.stats.bootstrap()`；
   - Stata：`esize twosample y, by(g)`、`estat esize`（ANOVA 后）、`cs`/`cc` 命令给出 RR、OR；
   - JASP、jamovi 图形界面也可直接输出。
4. **从汇总统计换算**（元分析或只有文献数字时）：由 t 和 n 求 d（独立组 d = t × √(1/n₁ + 1/n₂)），由 F 求偏 η²（偏 η² = F·df₁ / (F·df₁ + df₂)），用 R `esc` 或 `effectsize::t_to_d()`、`F_to_eta2()`。从文献取数字前用 library_read 读原文核对，不得编造。
5. **几类特殊情况**：
   - 偏态数据或非参数检验：报告中位数差的 Hodges–Lehmann 估计及其 CI（R `wilcox.test(conf.int = TRUE)`），比均值差更稳健；
   - 回归中的标准化系数 β 依赖样本中自变量的方差，不同样本间不宜直接比较，优先报告未标准化系数并说明自变量变化一个单位或一个标准差对应的结局变化；
   - logistic 回归的 OR 不能与其他模型的 OR 直接比较（不可折叠性），需要时报告平均边际效应（R `marginaleffects::avg_slopes()`，Stata `margins, dydx(*)`）；
   - 多层或重复测量设计的标准化效应量，分母应写明用了哪些方差成分（总方差、组内方差），否则不可比；
   - 为后续样本量计算或元分析提供效应量时，同时给出计算所需的原始统计量（各组均值、SD、n），便于他人重算。
6. **解释大小**。Cohen 的经验基准（d 为 0.2、0.5、0.8；r 为 0.1、0.3、0.5）只在缺乏领域参照时使用；优先与本领域已知效应、MCID、成本收益比较（Funder 与 Ozer 2019 建议结合情境解读）。置信区间很宽时说明估计不精确，而不是「有中等效应」。
7. **一致性核对**。效应量的方向与均值差方向一致；CI 与 p 值一致（95% CI 不含 0 或 1 对应 p < 0.05）；配对设计写明用了 d_z 还是 d_av。
8. **报告**。格式示例：「两组差值为【差值】【单位】，95% CI【下限，上限】；Hedges' g = 【值】，95% CI【下限，上限】」。表格中为效应量单独设列。效应量选择用 ask_decision 请成员确认；关键效应用 research_finding 记录。

## 产出物

- 笔记本：效应量与 CI 计算代码，bootstrap 设置与种子；
- 效应量表：| 比较 | 原始差值 (95% CI) | 标准化效应量 | 值 (95% CI) | 计算方法 |
- 课题文档段落「效应量报告说明」：选择理由、计算方法、解读依据。

## 检查清单

- [ ] 每个主要检验都有效应量和 95% CI
- [ ] 效应量类型与设计匹配，配对设计写明 d_z 或 d_av
- [ ] 小样本使用 Hedges' g 或 ω² 等偏差较小的指标
- [ ] 优先报告原始单位的差值
- [ ] 二分类结局区分 OR、RR、RD
- [ ] 解读结合领域基准，不机械套用 Cohen 标准
- [ ] 所有数字来自实际计算

## 常见坑

- 配对设计用独立组公式算 d，或用 d_z 与独立组研究直接比较。
- 报告偏 η² 却称为 η²，或跨不同设计比较偏 η²。
- 把 OR 当作 RR 解释为「风险增加了几倍」。
- 只报告点估计，不报告 CI。
- 不显著结果不报效应量，元分析无法使用。
- 机械地把 d = 0.3 称为「小效应」并据此否定实际意义。

## 使用案例

### 为结果表补效应量与置信区间
**你说**：/effect-size-ci 我的课题是【研究问题】，结果包括【检验类型及设计：独立 t/配对/ANOVA/卡方/非参数】，数据在【文件或汇总统计】，结局单位是【单位】，本领域有意义的差别约为【数值或未知】，请补齐效应量与置信区间。
**产出**：
- 效应量选择：| 检验 | 设计 | 效应量 | 理由 |
- 效应量表：| 比较 | 原始差值 (95% CI) | 标准化效应量 (95% CI) |
- 解读：【与领域基准或 MCID 比较】
- 报告句式：【差值、CI、效应量、CI】
