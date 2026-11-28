---
slug: citation-verify
name: 引用核验
nameEn: Citation verification
summary: 逐条核验引用是否存在、元数据是否正确、是否撤稿、是否真的支撑论点
summaryEn: Check each citation for existence, correct metadata, retraction status and actual support of the claim
description: 当输出中包含参考文献、引用或 BibTeX，或成员要求检查引用是否真实准确时加载：逐条核验存在性、元数据一致性、撤稿与更正状态，以及引文是否真的支撑所在句子的论点，给出处理建议。
category: literature
group: 管理与引用
disciplines: [general]
stages: [literature, write, publish]
version: 2
---

## 什么时候用

- agent 自己写的综述、相关工作、开题报告、回复信里出现了引用，交付前自检。
- 成员给来一份参考文献表或 BibTeX，要求核对真伪和格式前的元数据。
- 投稿前最后一遍引用检查，或审稿人质疑某条引用。

编造参考文献和错引是大模型在科研写作中后果最严重的错误之一，任何要进入正式文本的引用都必须过这一关。格式统一转 `citation-style-convert`，文献库整理转 `reference-library-hygiene`。

## 你需要准备

1. 待核验文本：带引用的正文段落或参考文献表（课题文档用 read_document 读取，文件用 read_file）。
2. 引用对应的文献库条目（如有），用 library_search 查找。
3. 核验深度：只查存在性与元数据，还是连同「是否支撑论点」一起查（后者需要全文）。

## 步骤

1. **抽取引用清单**。逐条列出：引用标记、所在句子、题录信息（作者、年份、标题、载体、DOI 或 arXiv ID）。同一文献多处引用分别记录所在句子。
2. **存在性核验**。按顺序查找，找到唯一匹配才算存在：
   - 有 DOI：fetch_url 读 `https://api.crossref.org/works/【DOI】`，或 `https://doi.org/【DOI】` 跳转页；
   - 有 arXiv ID：读 `https://arxiv.org/abs/【编号】`；
   - 只有标题：Crossref `https://api.crossref.org/works?query.bibliographic=【标题】&rows=5`、OpenAlex `https://api.openalex.org/works?search=【标题】`、Semantic Scholar `https://api.semanticscholar.org/graph/v1/paper/search?query=【标题】&fields=title,year,authors,venue,externalIds`；
   - 计算机领域加查 dblp `https://dblp.org/search/publ/api?q=【标题】&format=json`；生物医学加查 PubMed E-utilities `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=【标题】[ti]`；
   - 中文文献用 web_search 查 CNKI、万方页面，必要时请成员在知网核对；
   - 书籍查出版社页面或 ISBN，档案、访谈、数据集按其真实载体核对。
   匹配规则：标题规范化（小写、去标点）后基本一致，第一作者姓氏一致，年份相差不超过 1 年（预印本与正式版的差异）。条目超过约 30 条时，在笔记本中用 Python 循环调用上述 API 批量查询（edit_notebook、run_notebook_cells），Crossref 请求加 `mailto=` 参数并控制频率，输出每条的最佳匹配、标题相似度和差异字段，再人工复核相似度不高的条目。
3. **元数据核验**。逐项比对作者（至少前三位及顺序）、年份、标题、期刊或会议、卷期页码、DOI。预印本已正式发表的，建议改引正式版并给出正式版信息。
4. **撤稿与更正**。查 Crossref 元数据中的更新关系（撤稿、更正、关注声明）、Retraction Watch 数据库、PubMed 的「Retracted Publication」标记、期刊页面的撤稿声明。被撤稿文献原则上不能作为支撑证据引用，除非是在讨论撤稿本身。
5. **支撑性核验**。回到原文定位与引用句对应的段落、表格或命题，判断：原文是否确有此结论；数字是否一致；结论强度是否被放大（原文「相关」写成「导致」，原文「在某数据集上」写成「普遍」）；是否把原文相关工作部分转述的他人结论当成原文结论（这种情况应改引原始出处）。拿不到全文的标「未核验支撑性」。
6. **定处理方式**。每条给出状态：核实、元数据有误（给出正确值）、预印本应改正式版、支撑不足（给出改写建议或换引）、已撤稿、未检索到、未核验。未检索到的条目不能自行补一个「看起来对」的替代，交成员确认来源或删除。
7. **交付**。核验表用 create_document 存档；成员确认后再改正文，正确条目可用 library_import 补入文献库，BibTeX 从 Crossref、dblp、出版社或 arXiv 导出，不手写。

## 产出物

课题文档「引用核验表」：

- 核验表：| # | 引用标记 | 所在句子（摘要） | 存在性（来源与标识） | 元数据 | 撤稿/更正 | 支撑性（原文定位） | 状态 | 处理建议 |；
- 汇总：核实 x 条、需修改 x 条、未检索到 x 条、未核验 x 条；
- 需要成员决定的条目清单。

## 检查清单

- [ ] 每条引用都有本次真实查到的标识或「未检索到」
- [ ] 元数据逐项比对，错误给出正确值和来源
- [ ] 撤稿与更正状态已查
- [ ] 支撑性核验有原文定位，拿不到全文的已标注
- [ ] 「核验不了」标为未核验，没有默认通过
- [ ] 没有为凑数生成任何新引用

## 常见坑

- 只验证了「有一篇标题相近的论文」，没核作者和年份，其实是另一篇。
- 引用预印本而正式版已发表且结论有改动。
- 二手引用：从综述里抄来的结论，引的却是原始文献，原始文献并没有这句话。
- 把「未检索到」悄悄替换成相近的真实文献，论点和文献对不上。
- 中文文献作者拼音、期刊译名不一致导致误判为不存在。
- 只核验参考文献表，没核对正文中的引用标记是否指向正确条目（编号错位、作者年份写错）。
- 引用的数字来自论文旧版本，正式版已更正，正文仍沿用旧数字。

## 使用案例

### 交付前核验一份参考文献表
**你说**：/citation-verify 请核验【课题文档名/段落】中的全部引用，重点检查【存在性/元数据/是否支撑论点】，这些引用将用于【论文/开题报告/回复信】。
**产出**：
- 核验表：| # | 引用 | 存在性 | 元数据 | 撤稿 | 支撑性 | 状态 | 建议 |
- 汇总：核实【x】条，需修改【x】条，未检索到【x】条，未核验【x】条
- 需成员确认：【条目编号与原因】
- 修改建议：【第 x 条改引正式版……】
