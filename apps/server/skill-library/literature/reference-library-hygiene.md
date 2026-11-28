---
slug: reference-library-hygiene
name: 文献库与 BibTeX 整理
nameEn: Reference library hygiene
summary: 去重、补全字段、统一引用键与标签、修好 BibTeX，让文献库可协作、可直接编译
summaryEn: Deduplicate, complete fields, unify citation keys and tags, and fix BibTeX so the library compiles cleanly
description: 当课题文献库或 .bib 文件变得混乱（重复条目、预印本与正式版并存、字段缺失、引用键不统一、编译报错、标题大小写被吃掉）或多人协作前需要统一规范时加载：给出去重规则、按类型补全字段、引用键约定、BibTeX 细节修复、标签体系与撤稿检查。
category: literature
group: 管理与引用
disciplines: [general]
stages: [literature, write, manage]
version: 1
---

## 什么时候用

- 文献库积累了几百条，有重复、缺 DOI、作者名格式混乱。
- 写 LaTeX 论文时 .bib 编译报错，或参考文献表出现缺页码、标题大小写错误、特殊字符乱码。
- 多名成员共用一个文献库，需要统一引用键、标签和附件命名。
- 投稿前要把引用的条目整理成干净的 .bib。

格式转换（GB/T 7714、APA 等）转 `citation-style-convert`；逐条核对真伪转 `citation-verify`。

## 你需要准备

1. 文献来源：课题文献库，或 .bib、RIS、EndNote XML 文件（用 read_file 读取）。
2. 成员使用的管理工具：Zotero（及 Better BibTeX 插件）、EndNote、NoteExpress、JabRef。
3. 引用键与标签规范（组内已有的按已有执行；没有就提出方案由成员确认）。
4. 最终用途：LaTeX（BibTeX 还是 biblatex 加 biber）、Word 插件，还是只做文献库整理。

## 步骤

1. **盘点**。统计条目总数、按类型分布、缺 DOI 的条目数、缺年份或作者的条目数、无附件的条目数。用 library_search 列出课题文献库，或在笔记本中用 Python 的 `bibtexparser` 读入 .bib 统计（edit_notebook、run_notebook_cells）。产出：问题概况。
2. **去重**。规则依次为：DOI 相同；规范化标题（小写、去标点和空格）相同且第一作者相同；标题高度相似（相似度大于约 0.9）的人工确认。预印本与正式版合并为一条，保留正式版元数据，把 arXiv ID 记在备注或 eprint 字段。合并时保留各条目上的笔记与附件。Zotero 可用「重复条目」视图合并，JabRef 有重复检测功能。
3. **按类型补全字段**。期刊论文：作者、标题、期刊、年份、卷、期、页码或文章号、DOI；会议论文：作者、标题、会议论文集名称、年份、页码、出版者；书：作者或编者、书名、出版者、出版地、年份、版次；学位论文：作者、题名、学校、学位类型、年份；网页与数据集：作者或机构、标题、URL、访问日期、版本。缺失字段用 DOI 从 Crossref（`https://api.crossref.org/works/【DOI】`）或 dblp、PubMed 获取，不手填猜测值。
4. **统一引用键**。推荐「第一作者姓小写 + 年份 + 标题首个实词」，如 `zhang2023graph`，冲突时加 a、b 后缀。Zotero 用 Better BibTeX 设置统一的键公式并固定（pin）已在稿件中使用的键，避免改键后正文引用失效。中文作者用拼音姓。
5. **修 BibTeX 细节**：
   - 标题中需要保留大写的缩写和专有名词用花括号保护：`{DNA}`、`{BERT}`、`{Bayesian}`；
   - 作者统一写为「姓, 名 and 姓, 名」，机构作者整体加花括号；
   - 特殊字符：`&` 写成 `\&`，`%` 写成 `\%`，下划线在 URL 字段外要转义；使用 biber 时可直接用 UTF-8 字符；
   - 页码范围用 `--`；
   - 期刊名全称与缩写统一一种，缩写按 ISO 4（LTWA）；
   - 中文条目按所用样式要求加 `language` 或 `langid` 字段，以便 GB/T 7714 样式正确输出「等」与「et al.」。
   修完用 compile_latex 编译一个只含 `\nocite{*}` 的测试文档，检查警告。
6. **标签与分组**。约定少量稳定的标签维度：主题、用途（背景、方法、对比、数据）、阅读状态（未读、已筛、已精读）、所属稿件。避免一人一套、近义标签并存。
7. **附件规范**。PDF 命名为「第一作者_年份_短标题」，每条目只保留一个主版本 PDF，补充材料作为附加附件并注明。
8. **撤稿检查**。Zotero 内置撤稿提醒（基于 Retraction Watch 数据）；其他工具可对 DOI 批量查 Crossref 更新关系。被撤稿条目加标签并提醒成员。
9. **交付**。清理后的条目用 library_import 更新课题文献库；需要文件的，用 write_file 写出干净的 .bib；整理规范写成课题文档（create_document），引用键与标签规则用 memory_write 记入项目记忆。删除或合并条目前用 ask_decision 请成员确认。

## 产出物

- 整理报告（课题文档）：问题概况、去重数量与合并清单、补全字段数、仍缺失字段的条目、撤稿条目；
- 组内文献库规范：引用键公式、标签体系、附件命名；
- 清理后的文献库与 .bib 文件，以及编译测试结果。

## 检查清单

- [ ] 去重规则写明，预印本与正式版已合并
- [ ] 各类型必需字段已补全或列出缺失
- [ ] 补全的元数据来自 Crossref、dblp、PubMed 等真实来源
- [ ] 已在稿件中使用的引用键没有被改动
- [ ] 大小写保护、特殊字符、页码格式已处理
- [ ] 测试编译无错误
- [ ] 删除与合并经过成员确认

## 常见坑

- 自动去重把同一作者同年的两篇不同论文合并。
- 重新生成引用键后，正文中的 `\cite{}` 全部失效。
- 标题没加花括号保护，样式把「DNA」变成「dna」。
- 从谷歌学术复制的 BibTeX 缺 DOI、页码，会议名写法混乱。
- 中文条目没有语言字段，参考文献表中出现「et al.」与「等」混用。
- 多人同时在共享文献库里批量修改，互相覆盖；大规模整理前应先导出备份，约定由一人执行。

## 使用案例

### 投稿前整理 .bib 文件
**你说**：/reference-library-hygiene 我的课题文献库/【.bib 文件位置】有【N 条】文献，用【Zotero/EndNote/JabRef】管理，稿件用【BibTeX/biblatex】编译，请去重、补全字段、统一引用键并修好编译问题。
**产出**：
- 问题概况：重复【x】组，缺 DOI【x】条，缺页码【x】条，撤稿【x】条
- 合并清单：| 保留条目 | 被合并条目 | 依据 |
- 引用键规范：【公式与示例】
- 仍需人工补全：| 条目 | 缺失字段 |
- 编译测试：【警告与处理结果】
