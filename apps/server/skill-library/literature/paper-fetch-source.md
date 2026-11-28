---
slug: paper-fetch-source
name: 论文原文获取
nameEn: Paper full-text retrieval
summary: 合法获取论文全文，arXiv 优先 LaTeX 源，DOI 走开放获取
summaryEn: Get full texts legally, preferring arXiv LaTeX source or HTML, and open-access copies for DOIs
description: 当需要拿到一篇或一批论文的全文（精读、提取方法参数、做综述、导入文献库）时加载：按 arXiv LaTeX 源与 HTML 版优先、DOI 查开放获取版本、学科仓储兜底的顺序获取，记录版本与来源，拿不到时请成员通过机构权限下载。
category: literature
group: 检索与获取
disciplines: [general]
stages: [literature]
version: 1
credit: 参考 tsingyuai/scientify（MIT）
---

## 什么时候用

- 精读、提取复现参数、读图表之前，需要完整、可解析的原文，而不是只有摘要。
- 检索后有一批纳入文献，要批量取全文导入课题文献库。
- 文献库里的 PDF 解析质量差（双栏错位、公式乱码），想换一个更好读的版本。

## 你需要准备

1. 文献标识：arXiv ID、DOI、PMID 或至少完整标题加第一作者和年份。
2. 用途：只要正文阅读，还是要公式、表格原始数据、补充材料。
3. 成员所在机构有哪些订阅权限；付费墙后的全文由成员登录机构账号下载后上传。

红线：只走合法渠道（出版社开放版、作者自存档、机构仓储、预印本平台、成员机构订阅），不使用盗版站点。

## 步骤

1. **规范标识**。用 paper_search 或 Crossref、OpenAlex 按标题补全 DOI、arXiv ID、PMID，确认是同一篇（标题、第一作者、年份一致）。产出：待获取清单。
2. **arXiv 论文优先取 LaTeX 源**。LaTeX 源能直接读到公式、表格和图注，可读性远好于 PDF。获取顺序：
   - LaTeX 源包：`https://arxiv.org/src/【编号】`（gzip 压缩的 tar 包，个别论文只有单个 .tex 或只有 PDF）。在笔记本中用 Python 下载并解压（edit_notebook、run_notebook_cells）：`requests.get(url)` 后用 `tarfile.open(fileobj=io.BytesIO(r.content), mode="r:gz")` 解压；解压失败说明作者只提交了 PDF，转下一步。找主文件：包含 `\documentclass` 的 .tex，再顺着 `\input`、`\include` 读各节。
   - HTML 版：fetch_url 读 `https://arxiv.org/html/【编号】`（arXiv 用 LaTeXML 自动生成，较新论文大多有）；没有时可试 ar5iv 的镜像页面。
   - PDF：`https://arxiv.org/pdf/【编号】`。
   注意版本号：不带版本号取最新版，精读和引用时记录实际读的是 v 几。批量下载每篇间隔约 3 秒，遵守 arXiv 访问频率要求。
3. **DOI 论文查开放获取版本**。fetch_url 读 Unpaywall `https://api.unpaywall.org/v2/【DOI】?email=【成员邮箱】`，取 `best_oa_location` 中的 `url_for_pdf` 或 `url`，并记录 `version`（publishedVersion、acceptedVersion、submittedVersion）和许可。也可查 OpenAlex `https://api.openalex.org/works/doi:【DOI】` 的 `open_access.oa_url`，Semantic Scholar 的 `openAccessPdf` 字段。
4. **学科仓储兜底**。生物医学查 PubMed Central 与 Europe PMC（`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:【DOI】&format=json`），PMC 全文有结构化 XML；社科经济查 SSRN、RePEc、NBER 工作论文；计算机查会议官网开放论文集（如 ACL Anthology、PMLR、CVF Open Access）；中文期刊查期刊官网开放全文，其余请成员从 CNKI 下载 PDF（不要用 CAJ 格式）。
5. **拿不到时**。明确告诉成员「未找到合法开放版本」，列出需要机构权限下载的清单；或建议通过作者主页、ResearchGate 请求全文。不得用摘要冒充全文。
6. **补充材料**。在出版社页面查 Supplementary Information、Source data、Extended Data，代码与数据查论文中的仓库链接（GitHub、Zenodo、OSF、Figshare）。
7. **读取前的整理**。拿到 LaTeX 源后，先看作者自定义的宏（`\newcommand`、`\def`），否则公式里的简写符号无法理解；参考文献在 `.bib` 或 `.bbl` 文件中，可直接得到被引文献的完整题录，供 `citation-snowball` 使用；图片文件在源包中，可用 view_image 查看原图。拿到的是 PDF 时，先抽查一页双栏排版和一个公式的解析效果，解析很差时优先换 HTML 版或出版社的 HTML 全文。同一工作有多个版本时，按用途选择：引用页码与最终结果以正式出版版为准；查看审稿后增加的实验看最新版；追溯作者最初主张看 v1。
8. **入库与记录**。用 library_import 把题录与全文导入课题文献库；每篇记录获取来源、版本、格式和日期。大批量获取用 todo_add 或 update_status 跟踪进度。

## 产出物

- 课题文献库中的全文条目；
- 获取记录表（较多时用 create_document 存为课题文档）：| 标识 | 标题 | 获取来源 | 版本 | 格式（LaTeX/HTML/PDF） | 补充材料 | 状态 |；
- 待成员通过机构权限下载的清单。

## 检查清单

- [ ] 每篇都确认了标识与标题、作者、年份一致
- [ ] arXiv 论文先试了 LaTeX 源和 HTML 版
- [ ] 记录了实际读取的版本（arXiv 版本号或开放获取版本类型）
- [ ] 只使用合法渠道
- [ ] 拿不到全文的明确列出，没有用摘要冒充
- [ ] 补充材料与代码、数据链接已一并检查

## 常见坑

- 把作者接收稿（acceptedVersion）当成正式版引用页码。
- arXiv 不同版本结果差异大，读的是 v1 却引用了 v3 的数字。
- 解压 LaTeX 源后只读了主文件，漏掉 `\input` 引入的方法和附录章节。
- 高频批量请求被 arXiv 或 API 限流，误判为没有全文。
- 题目相近的两篇论文混淆，下载了错误的全文。
- 忽视作者自定义宏，把宏名当成标准符号误读公式含义。
- 开放获取链接指向机构仓储的落地页而不是全文，误以为「已获取」，实际只有摘要。

## 出处

本流程参考 tsingyuai/scientify（MIT）的 paper-download 改写。

## 使用案例

### 批量获取纳入文献全文
**你说**：/paper-fetch-source 我的课题是【研究问题】，文献库里有【N 篇】纳入文献只有题录，请按 arXiv 源文件优先、开放获取其次的顺序取全文，我能用【机构订阅数据库】。
**产出**：
- 获取记录：| 标识 | 标题 | 来源 | 版本 | 格式 | 补充材料 | 状态 |
- 统计：LaTeX 源【x】篇，HTML【x】篇，开放 PDF【x】篇，未获取【x】篇
- 需机构权限下载：【标题与 DOI 清单】
- 已导入文献库：【条目列表】
