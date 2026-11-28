---
slug: rnaseq-pipeline
name: RNA-seq 分析流程
nameEn: Bulk RNA-seq analysis pipeline
summary: 从 FASTQ 到差异表达：质控、定量、DESeq2/edgeR 与批次处理
summaryEn: From FASTQ to differential expression with QC, quantification, DESeq2 or edgeR and batch handling
description: 当课题有 bulk RNA-seq 测序数据（FASTQ 或计数矩阵），需要做质控、比对定量、差异表达分析、处理批次效应、画 PCA 与火山图或准备数据上传 GEO 时加载：给出工具选择、设计公式、阈值和检查点。
category: life
group: 组学与生信
disciplines: [life]
stages: [analyze, write]
version: 1
---

## 什么时候用

- 拿到测序公司返回的 FASTQ 或计数矩阵，要做组间差异表达分析。
- 需要设计包含批次、配对或多因素的差异分析模型。
- 已有差异分析结果，需要核对设计公式、标准化方法与多重检验校正。
- 下游富集分析调 `enrichment-analysis`；单细胞数据调 `scrnaseq-pipeline`；从公共数据库获取数据调 `public-db-mining`。

## 你需要准备

缺哪项就问成员：

1. 样本信息表：样本 ID、分组、生物学重复、批次（建库日期、测序批次、流动槽）、配对信息（同一个体的处理前后）、性别等协变量。
2. 测序参数：物种与参考基因组版本、单端或双端、读长、链特异性建库方式、测序深度、是否 polyA 富集或去 rRNA。
3. 数据形式：FASTQ、BAM，还是计数矩阵；测序公司提供的质控报告。
4. 计算资源：是否有服务器或集群（大规模比对调 `hpc-slurm`），还是只在笔记本中做下游分析。
5. 研究关心的比较（对比组）与预期的阳性对照基因。

## 步骤

1. **原始数据质控**。FastQC 逐样本检查，MultiQC 汇总：碱基质量、接头污染、GC 分布、重复序列。需要时用 fastp 或 Trim Galore 去接头与低质量碱基。产出：MultiQC 报告与样本质控表。
2. **比对或定量**（二选一并记录版本）。
   - 比对路线：STAR 或 HISAT2 比对到参考基因组（如 GRCh38 / GRCm39，注释用 GENCODE 或 Ensembl 并记录版本），featureCounts 计数；检查比对率（通常期望 > 70%–80%）、rRNA 比例、基因体覆盖均匀性（RSeQC、Qualimap）。
   - 免比对路线：Salmon 或 kallisto 对转录组定量（建议使用含诱饵序列的索引），R `tximport` 汇总到基因水平。
   - 链特异性设置必须与建库一致：用 RSeQC `infer_experiment.py` 或 Salmon 自动推断的文库类型确认。
   - 需要标准化、可复现的整套流程时可用 nf-core/rnaseq。
3. **样本层面检查**。在笔记本中（edit_notebook、run_notebook_cells）读入计数，过滤低表达基因（如 edgeR `filterByExpr`）；DESeq2 `vst()` 后做 PCA 和样本距离热图，查看样本是否按分组还是按批次聚类、有无离群样本、性别基因（如 XIST 与 Y 染色体基因）是否与记录一致。离群样本是否剔除用 ask_decision 交成员决定，并记录理由。
4. **差异表达**。
   - DESeq2：`DESeqDataSetFromMatrix(counts, coldata, design = ~ batch + condition)`，`DESeq()`，`results(dds, contrast = c("condition", "treat", "ctrl"))`；用 `lfcShrink(type = "apeglm")` 收缩倍数用于排序与作图。
   - edgeR：`glmQLFit` 与 `glmQLFTest`；limma-voom 适合样本量较大或复杂设计。
   - 配对设计把个体放入公式（`~ individual + condition`）；多因素交互需明确对比。
   - 多重检验用 BH 法控制 FDR，常用 padj < 0.05；倍数阈值（如 |log2FC| > 1）属于生物学取舍，需与成员确认，不要只靠阈值挑基因。
   - 每组生物学重复建议至少 3 个；重复不足时结论应标为探索性。
5. **批次效应**。批次已知且与分组不完全混杂时，把批次放进设计公式，而不是先校正再检验；ComBat-seq 或 limma `removeBatchEffect` 校正后的数据只用于可视化。批次与分组完全混杂时无法区分，必须如实报告。未知变异来源可用 RUVSeq 或 sva 估计替代变量。
6. **结果呈现**。火山图、MA 图、差异基因热图（用 vst 值按行标准化）；结果表包含基因 ID 与符号、baseMean、log2FC、lfcSE、P 值、padj。基因 ID 转换用 `org.Hs.eg.db` 或 biomaRt，记录注释版本。作图规范调 `figure-style`。
7. **验证与解读**。挑选关键基因用 qPCR 验证（调 `qpcr-analysis`）；通路层面解读调 `enrichment-analysis`。解读时区分统计显著与生物学重要。
8. **数据共享与记录**。原始 FASTQ 与计数矩阵按期刊要求上传 GEO 或 SRA（国内也可用 GSA），准备样本元数据表。全部软件版本、参数、参考基因组与注释版本写入方法；用 research_finding 记录主要发现，附笔记本位置。

## 产出物

- MultiQC 报告、比对与定量质控表；
- 笔记本：计数导入、过滤、PCA、差异分析、作图，可重跑；
- 差异表达结果表（全部基因，不只显著基因）；
- 课题文档「RNA-seq 分析报告」（create_document）：样本信息、质控结果、设计公式、差异基因数量、主要图表、软件与版本清单。

## 检查清单

- [ ] 参考基因组与注释版本、软件版本均已记录
- [ ] 链特异性参数与建库方式一致
- [ ] PCA 检查了批次、离群与性别一致性
- [ ] 批次放入设计公式，校正后数据只用于作图
- [ ] 使用 FDR 校正，阈值选择已与成员确认
- [ ] 结果表包含全部基因与完整统计量
- [ ] 原始数据有上传计划与元数据表

## 常见坑

- 用 FPKM、TPM 直接做 t 检验来找差异基因。
- 先用 ComBat 校正再用 DESeq2 检验，导致自由度和方差估计失真。
- 实验设计中分组与批次完全重合（所有对照一批、处理另一批）。
- 链特异性设置错误，计数大量丢失或归到反义基因。
- 每组只有 1–2 个样本却给出确定性结论。
- 只上传显著基因列表，原始数据无法复现。
- 混用不同版本注释的基因 ID。
- 用未收缩的倍数排序，低表达基因的极端倍数占据火山图两端。
- 把同一样本的技术重复测序当作生物学重复放入模型，应先合并计数。
- 过滤低表达基因时按分组分别过滤，人为制造组间差异。

## 使用案例

### 完成一套差异表达分析
**你说**：/rnaseq-pipeline 我的课题是比较【分组】的转录组差异，数据是【物种，N 个样本，双端/单端，FASTQ/计数矩阵】，批次信息是【……】，请完成质控与差异表达分析。
**产出**：
- 样本质控表：| 样本 | 读数 | 比对率 | rRNA 比例 | 链类型 |
- PCA 与样本距离热图：【分组/批次着色】
- 设计公式：【~ batch + condition】；对比【treat vs ctrl】
- 差异基因汇总：【padj < 0.05 上调/下调数量】；火山图、热图
- 结果表：| gene_id | symbol | baseMean | log2FC | padj |
- 软件与版本清单：【……】
