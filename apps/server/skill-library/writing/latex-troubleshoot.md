---
slug: latex-troubleshoot
name: LaTeX 排版与报错处理
nameEn: LaTeX troubleshooting
summary: 定位并修复 LaTeX 编译报错与排版问题，含中文、参考文献、浮动体和字体
summaryEn: Locate and fix LaTeX compile errors and layout issues, incl. Chinese, bibliography, floats and fonts
description: 当 LaTeX 论文、学位论文或幻灯片编译失败、参考文献或交叉引用显示问号、中文乱码、图表位置不对、超页或投稿系统报字体错误时加载：读日志定位首个错误，按错误类型给出修复，二分法隔离问题，并用 compile_latex 验证。
category: writing
group: 语言与规范
disciplines: [cs, eng, general]
stages: [write, publish]
version: 1
---

## 什么时候用

- compile_latex 或本地编译报错、卡住、生成的 PDF 不完整。
- 参考文献显示 [?]，交叉引用显示 ??。
- 中文显示为空白或乱码，或字体报错。
- 图表位置跑到文末、超页、文字出界，或投稿系统报 Type 3 字体、字体未嵌入。

## 你需要准备

缺项先问成员：

1. LaTeX 项目位置（主文件名、目录结构，list_files 可列出）。
2. 使用的编译引擎和流程：pdfLaTeX、XeLaTeX、LuaLaTeX；BibTeX 还是 Biber；是否用 latexmk。
3. 模板来源和版本（期刊或会议模板、学校学位论文模板）。
4. 报错日志（.log 文件或编译输出），以及问题出现前最近改了什么。

## 步骤

1. **读日志，找第一个错误**。LaTeX 的后续报错常是第一个错误引起的连锁反应。在 .log 中搜索以「!」开头的行，记录错误信息和 `l.行号`。产出：首个错误、所在文件与行号、该行内容。
2. **按错误类型修复**。常见对照：
   - `Undefined control sequence`：命令拼写错误或缺少宏包，查该命令属于哪个宏包并加载；
   - `Missing $ inserted`：数学符号（下划线、上标、希腊字母）写在正文里，放入数学环境，或正文中的下划线写成 `\_`；
   - `File ... not found`：文件名大小写、路径、扩展名不对，或宏包未安装；
   - `Missing } inserted`、`Runaway argument`：括号不配对，常见于 \caption、\section 中含有脆弱命令，或忘记闭合；
   - `Option clash for package`：同一宏包被不同选项加载两次，合并选项或先用 `\PassOptionsToPackage`；
   - `Too many }'s`、`Extra alignment tab`：表格列数与 & 数量不符；
   - `Command already defined`：两个宏包定义了同名命令，调整加载顺序或改用其中一个；
   - `Emergency stop` 或卡在 `*` 提示：主文件缺少 `\end{document}` 或输入文件出错。
3. **引用和参考文献问题**。显示 [?] 或 ??：需要完整编译链（引擎 → BibTeX 或 Biber → 引擎 → 引擎），推荐 `latexmk -pdf` 或 `latexmk -xelatex` 自动处理；检查 .blg 日志中的警告（条目键拼写、缺少必填字段、重复键）；biblatex 用 Biber、natbib 用 BibTeX，二者不要混用；`\label` 必须放在 `\caption` 之后，否则引用指向章节编号。参考文献格式转换见 `citation-style-convert`。
4. **中文问题**。用 ctex 宏包或 ctexart 等文档类，引擎选 XeLaTeX 或 LuaLaTeX；源文件保存为 UTF-8；字体报错时确认系统中有指定字体，或用 ctex 的 `fontset` 选项（如 `fontset=fandol` 使用 TeX Live 自带字体）；学位论文模板按模板文档指定的引擎编译。
5. **浮动体与排版**。图表跑远：放宽位置参数（`[htbp]`），检查是否浮动体过多堆积（适当使用 `\clearpage`），不建议全部用 `[H]`；双栏中的通栏图用 `figure*`，只能出现在页顶或页底；`Overfull \hbox` 文字出界：长网址用 `url` 或 `xurl` 宏包，长公式拆行，表格用 `tabularx` 或调整列宽，不改模板边距；超页时先压缩图、精简文字，不改字号和行距（投稿会被格式检查发现）。
6. **字体嵌入与 Type 3**。用 `pdffonts 文件名.pdf` 检查：所有字体 emb 列为 yes，且没有 Type 3。Type 3 常来自 matplotlib 导出的 PDF 图（导出前设置 `pdf.fonttype = 42`）或旧版位图字体（加载 `\usepackage[T1]{fontenc}` 与 `lmodern` 等矢量字体）。IEEE 等出版方的 PDF 检查工具会对此报错。
7. **二分法隔离**。错误位置不明确时：注释掉一半正文（或 `\include` 的一半章节）重新编译，逐步缩小范围；或新建最小示例（只保留文档类、出问题的宏包和几行内容）复现问题。每次只改一处。
8. **验证与记录**。每次修复后用 compile_latex 重新编译，确认首个错误消失且没有引入新错误；最后从干净状态（删除 .aux、.bbl、.out 等辅助文件）完整编译一次。解决方案写入课题文档「LaTeX 问题记录」，项目通用的编译设置用 memory_write 记入项目记忆，避免组内重复踩坑。
9. **不确定时**。宏包冲突、模板内部问题无法定位的，记录最小示例和日志，查宏包文档（texdoc，或用 fetch_url 读取 CTAN 上的宏包文档）；涉及删改模板核心设置的，用 ask_decision 请成员确认，必要时联系模板维护者。

## 产出物

- 错误诊断：首个错误、原因、修复方法；
- 修改后的源文件（write_file 写回，改动处说明）；
- 编译验证结果（无错误、无未定义引用、字体检查通过）；
- 课题文档「LaTeX 问题记录」。

## 检查清单

- [ ] 从日志第一个错误开始处理
- [ ] 编译链完整（含参考文献步骤），无 [?] 和 ??
- [ ] 中文项目使用正确引擎和 UTF-8 编码
- [ ] 未修改模板的边距、字号、行距
- [ ] 无出界文字，长网址和表格已处理
- [ ] 字体全部嵌入，无 Type 3
- [ ] 从干净状态完整编译通过

## 常见坑

- 只看最后一条报错，修了半天是连锁错误。
- 只编译一次就以为参考文献坏了，其实缺了 BibTeX 或 Biber 步骤。
- 用 pdfLaTeX 编译中文模板。
- 为挤页数在导言区改 `\baselinestretch` 或页边距，投稿被退回。
- 所有图用 `[H]` 固定位置，导致大片空白。
- 辅助文件残留旧信息，修好了仍显示错误，没有清理后重编。

## 使用案例

### 编译报错定位
**你说**：/latex-troubleshoot 我的项目在【目录】，主文件是【文件名】，用【引擎与参考文献工具】编译，报错是【错误信息或日志位置】，最近改了【改动】，请定位并修复。
**产出**：
- 首个错误：【信息、文件、行号】
- 原因与修复：【……】
- 验证：【编译结果、警告数、未定义引用数】

### 投稿系统报字体问题
**你说**：/latex-troubleshoot 【投稿系统或 PDF 检查工具】报【字体错误原文】，请检查并修复。
**产出**：
- 字体检查表：| 字体 | 类型 | 是否嵌入 | 来源 |
- 修复方案：【图件重新导出或宏包调整】
