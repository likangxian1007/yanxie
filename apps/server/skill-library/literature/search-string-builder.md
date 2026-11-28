---
slug: search-string-builder
name: 数据库检索式构造
nameEn: Database search string builder
summary: 把概念词表写成 WoS、Scopus、PubMed、CNKI 等可运行检索式
summaryEn: Turn a concept table into runnable search strings for WoS, Scopus, PubMed, IEEE, CNKI and more
description: 当已经有研究问题或概念词表、需要在 Web of Science、Scopus、PubMed、Embase、IEEE Xplore、CNKI 等数据库写出可直接运行的检索式，或要把一个库的检索式翻译到另一个库时加载：给出字段代码、截词、邻近算符、受控词写法与 PRESS 自查。
category: literature
group: 检索与获取
disciplines: [general]
stages: [literature]
version: 1
---

## 什么时候用

- 检索协议里的概念和词表已定，需要落成各数据库的具体检索式。
- 在一个库里调好的检索式要翻译到其他库，保持语义一致。
- 检索结果太多或太少，需要逐行诊断检索式。

整体检索流程（拆概念、选库、筛选、日志）见 `literature-search-protocol`；中文库检索与筛选的完整做法见 `cnki-chinese-literature`。

## 你需要准备

1. 概念表：2–3 个概念组，每组的中英文自由词与受控词（没有就先走 `literature-search-protocol` 第 1–2 步）。
2. 目标数据库清单，以及成员是在网页界面还是通过 API 检索。
3. 限制条件：年份、语言、文献类型、研究设计（如只要随机对照试验）。
4. 已知必中文献 3–10 篇，用来验证检索式。

## 步骤

1. **写通用逻辑式**。先写与数据库无关的逻辑：(概念 A 词 1 OR 词 2 ……) AND (概念 B ……)。每个概念组单独一行编号（#1、#2、#3），最后一行组合（#1 AND #2 AND #3），方便逐行查看命中数。
2. **处理词形**。截词：英文词干后加 `*`（如 `predict*` 覆盖 predict、prediction、predictive），词干过短会引入噪声（`cat*` 会命中 catalyst）；PubMed 截词前至少 4 个字母。拼写变体用通配符或并列（`behavio?r`、`colour OR color`）。词组加双引号。
3. **按库翻译**：
   - Web of Science 核心合集（高级检索）：`TS=("machine learning" OR "deep learning") AND TS=(diagnos*)`；TS 覆盖标题、摘要、作者关键词和 Keywords Plus，TI 为标题，AB 为摘要，AK 为作者关键词；邻近用 `NEAR/n`；`$` 表示零或一个字符；年份限制用出版年字段 `PY=2015-2025`。
   - Scopus：`TITLE-ABS-KEY("machine learning" W/3 diagnos*)`；`W/n` 为无序邻近，`PRE/n` 为有序邻近；双引号是宽松词组，花括号 `{…}` 是精确匹配；限制用 `PUBYEAR > 2014`、`DOCTYPE(ar)`、`LANGUAGE(english)`。
   - PubMed：自由词用 `[tiab]`，主题词用 `[mh]`（默认含下位词扩展），`[mh:noexp]` 不扩展，`[majr]` 为主要主题词，出版类型用 `[pt]`；邻近检索写作 `"term1 term2"[tiab:~3]`。在 Advanced 的检索历史里看「Details」，确认自动词语匹配（Automatic Term Mapping）没有把词映射歪。限定随机对照试验可用 Cochrane 高敏感检索过滤器。
   - Embase（Embase.com 平台）：主题词扩展 `'machine learning'/exp`，自由词 `'machine learning':ti,ab,kw`，邻近 `NEAR/n`（无序）、`NEXT/n`（有序）。Ovid 平台写法不同：`exp Machine Learning/`、`.ti,ab.`、`adj3`、截词 `$`。
   - IEEE Xplore（Command Search）：`("All Metadata":"machine learning" OR "All Metadata":"deep learning") AND "Document Title":diagnos*`，支持 `NEAR/n`、`ONEAR/n`；单个检索式的通配符数量有限制，以帮助页为准。ACM Digital Library 用高级检索界面按 Title、Abstract、Keywords 字段组配。
   - CNKI 专业检索：字段代码 `SU`（主题）、`TKA`（篇关摘）、`TI`（篇名）、`KY`（关键词）、`AB`（摘要）、`AU`（作者）、`AF`（机构）、`JN`（文献来源）；字段之间用 `AND`、`OR`、`NOT`，同一字段内用 `*`（并且）、`+`（或者）、`-`（不含），如 `SU=('机器学习'+'深度学习')*'诊断' AND YE BETWEEN ('2015','2025')`。万方、维普的字段代码不同，按各自专业检索帮助页改写。
   - Google Scholar：不支持截词，检索式长度有限制，结果不可复现，只作补充；可用 `allintitle:`、`author:`、`source:`。
   跨库翻译可借助 Polyglot Search Translator 等工具起草，但必须逐行人工核对。
4. **逐行试跑**。成员在各库执行后回报每行命中数（agent 侧用 paper_search 做近似验证）。某一行命中异常大，查是否有过短截词或歧义词；组合后过少，查是否概念组过多或用了过窄的字段。
5. **验证召回**。必中文献逐篇检查是否被检出；漏检的看原因：用词不同、未被主题词标引、不在该库收录范围。补词后重跑，记录每版检索式与命中数。
6. **PRESS 自查**。按 PRESS 2015 清单逐项检查：研究问题是否被准确翻译、布尔与邻近算符是否正确、主题词是否恰当且扩展合理、自由词是否覆盖同义词与拼写变体、拼写与语法与行号组合是否无误、限制与过滤器是否合理。
7. **定稿与报告**。最终检索式按 PRISMA-S 的要求完整记录（数据库名称与平台、检索日期、完整检索式、限制条件、命中数），用 create_document 存档；检索结果题录用 library_import 导入。是否采用宽版或窄版由 ask_decision 交成员决定。

## 产出物

课题文档「检索式」：

- 通用逻辑式与概念组编号；
- 各数据库检索式（逐行编号，含每行命中数）；
- 召回验证表：| 必中文献 | WoS | Scopus | PubMed | CNKI | 漏检原因 |；
- 版本记录：每次修改的内容与命中数变化；
- PRESS 自查结果。

## 检查清单

- [ ] 每个库的字段代码、截词和邻近算符符合该库语法
- [ ] 主题词与自由词同时使用（有受控词表的库）
- [ ] 括号嵌套正确，OR 组合都包在括号内
- [ ] 必中文献召回已逐库验证
- [ ] 限制条件写明且与协议一致
- [ ] 完整检索式、平台和检索日期已记录

## 常见坑

- 把 Scopus 的 `W/n` 直接复制到 WoS，或把 PubMed 的 `[tiab]` 复制到其他库，语法不报错但含义变了。
- AND 与 OR 混用不加括号，运算优先级导致逻辑错误。
- 截词过短引入大量噪声，或对专有名词截词。
- 只用主题词，漏掉尚未标引的最新文献。
- 用 NOT 排除时连带排除了相关文献（如 NOT animal 排除了同时研究人和动物的文献）。
- 平台语法会更新，凭记忆写；拿不准时以数据库当前帮助页为准。

## 使用案例

### 把概念表写成多库检索式
**你说**：/search-string-builder 我的课题是【研究问题】，概念组是【概念 A：词…；概念 B：词…】，要在【WoS/Scopus/PubMed/CNKI 等】检索，限定【年份/语言/文献类型】，必中文献是【标题或 DOI 列表】。
**产出**：
- 通用逻辑式：#1【概念 A】 #2【概念 B】 #3 = #1 AND #2
- 各库检索式：| 数据库 | 行号 | 检索式 | 命中数 |
- 召回验证：| 必中文献 | 各库是否检出 | 漏检原因 |
- 修改记录与 PRESS 自查：【……】
