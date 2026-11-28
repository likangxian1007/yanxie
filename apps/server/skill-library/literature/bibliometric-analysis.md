---
slug: bibliometric-analysis
name: 文献计量与知识图谱
nameEn: Bibliometric analysis
summary: 用文献计量软件分析发文趋势、研究热点、知识基础与前沿演化
summaryEn: Publication trends, co-occurrence, co-citation and burst analysis with CiteSpace, VOSviewer and bibliometrix
description: 当课题要用文献计量方法描绘某领域的发展脉络、研究热点与知识结构（发文趋势、关键词共现、共被引聚类、突现词、合作网络、主题演化）时加载：给出数据库导出、数据清洗与同义词合并、CiteSpace、VOSviewer、bibliometrix 的参数设置、结果解读与报告要求。
category: literature
group: 综述与整合
disciplines: [general, social, econ, life, eng]
stages: [literature, analyze, write]
version: 1
---

## 什么时候用

- 写文献计量论文或综述中的「研究热点与演化」部分。
- 开题或申请书需要用数据说明领域发展态势和前沿。
- 领域文献量大（数百到数万篇），人工阅读无法把握整体结构。

文献计量描述的是文献的分布与关联，不能代替对内容的阅读；需要回答具体研究问题时用 `systematic-review-prisma` 或 `literature-review-writing`。学者与团队层面的图谱见 `scholar-lab-mapping`。

## 你需要准备

1. 研究问题：想回答什么（发展阶段、热点变化、知识基础、合作格局），据此选分析类型。
2. 数据库与检索式（按 `search-string-builder` 写好），时间范围，文献类型（通常限 Article 与 Review）。
3. 成员能使用的数据库导出权限：Web of Science 核心合集、Scopus、CNKI 等。
4. 使用的软件：CiteSpace、VOSviewer、R 包 bibliometrix（含 biblioshiny 界面）。

## 步骤

1. **定分析框架**。按研究问题选：发文量与引用趋势（年度分布、增长率）；来源分析（核心期刊，可检验 Bradford 定律）；作者、机构、国家合作网络；关键词共现与聚类（研究热点）；文献共被引与聚类（知识基础）；突现检测（研究前沿）；主题演化与战略坐标图。产出：分析计划（create_document），用 ask_decision 请成员确认范围。
2. **导出数据**。由成员在数据库中执行检索并导出：WoS 选「全记录与引用的参考文献」，纯文本格式（每次最多 500 或 1000 条，分批导出）；Scopus 导出 CSV 或 BibTeX 并勾选参考文献；CNKI 导出 Refworks 格式（CiteSpace 需先用其转换功能处理），注意 CNKI 数据不含被引参考文献，不能做共被引分析。记录检索式、检索日期、命中数和导出数。
3. **清洗**。去重（尤其是合并 WoS 与 Scopus 时，bibliometrix 的 `mergeDbSources` 可辅助）；剔除不相关文献（抽样阅读标题摘要）；关键词同义词合并：单复数、缩写与全称、英美拼写（如 machine learning 与 ML），在 VOSviewer 中用 thesaurus 文件，CiteSpace 用别名列表；作者与机构名称统一。清洗规则写进文档。
4. **bibliometrix 描述分析**。在笔记本中运行（edit_notebook、run_notebook_cells）：`M <- convert2df("savedrecs.txt", dbsource = "wos", format = "plaintext")`，`results <- biblioAnalysis(M)`，`summary(results, k = 10)` 得到年度发文、主要来源、高产作者与国家；`thematicMap(M)` 画战略坐标图（中心度 × 密度，分出主导、基础、新兴或衰退、小众主题）；`thematicEvolution()` 看分时段主题演化。
5. **VOSviewer**。关键词共现或合作网络：选计数方法（全计数或分数计数）、最低出现次数阈值（使节点在几十到几百个）、关联强度标准化；看网络视图（聚类）、叠加视图（平均年份）、密度视图。
6. **CiteSpace**。设定时间切片（常用 1 年）、节点类型（关键词、被引文献、作者等）、选择标准（g 指数的 k 值或 Top N）、剪枝（Pathfinder 或 MST）。聚类质量看模块度 Q（大于 0.3 表示结构显著）和平均轮廓值 S（大于 0.5 合理，大于 0.7 较可信）；聚类标签用 LLR 算法从施引文献提取；突现检测（Kleinberg 算法）给出突现词或突现文献的强度与起止年份；时间线视图展示各聚类的演化。
7. **解读**。每个聚类和突现词都要回到代表性文献阅读后再解释：聚类代表什么研究问题、为什么在那个时间出现。区分「被大量提及」与「重要」。结论写成对领域结构的描述，并指出数据库覆盖、语言偏倚等局限。
8. **报告**。写明数据库与检索式、检索日期、文献类型和时间限制、清洗规则、软件版本与全部参数，使他人能复现。图用 view_image 检查清晰度，标签不重叠。关键发现用 research_finding 记录，报告存为课题文档。

## 产出物

- 课题文档「文献计量分析报告」：数据来源与检索式、清洗规则、软件与参数表、年度趋势图、合作网络图、关键词共现图、共被引聚类表（聚类编号、规模、轮廓值、标签、代表文献）、突现词表、主题演化图、解读与局限；
- 笔记本：bibliometrix 分析代码，可重跑。

## 检查清单

- [ ] 检索式、检索日期、文献类型、时间范围已记录
- [ ] 去重与同义词合并规则写明
- [ ] 各软件的版本与参数完整报告
- [ ] 聚类报告了 Q 值与 S 值
- [ ] 聚类与突现词都结合代表文献的阅读进行解释
- [ ] 指出了数据库覆盖与语言等局限
- [ ] 图中数字与导出数据一致

## 常见坑

- 只罗列软件出的图，不读代表文献，解读停留在「某关键词出现频次高」。
- 同义词不合并，同一概念分裂成多个节点。
- 用 CNKI 数据做共被引分析（缺参考文献数据）。
- 阈值随意调，直到图「好看」，参数却不报告。
- 把突现词直接当作「未来趋势」预测。
- 合并多个数据库时重复记录未清除，引用计数失真。

## 使用案例

### 描绘一个领域的热点与演化
**你说**：/bibliometric-analysis 我的课题是【研究问题】，想用文献计量描绘【领域】在【起止年份】的发展，数据库是【WoS/Scopus/CNKI】，检索式是【……】，用【CiteSpace/VOSviewer/bibliometrix】，重点看【热点/知识基础/前沿/合作】。
**产出**：
- 数据说明：| 数据库 | 检索式 | 日期 | 命中 | 清洗后 |
- 年度趋势：【发文量与引用曲线】
- 关键词共现：【聚类与代表词】
- 共被引聚类：| 聚类 | 规模 | 轮廓值 | 标签 | 代表文献 |
- 突现词：| 词 | 强度 | 起始 | 结束 |
- 解读与局限：【……】
