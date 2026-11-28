---
slug: reproducible-plotting
name: 可复现作图脚本
nameEn: Reproducible plotting scripts
summary: 每张图由脚本从固定版本的数据生成，可一键重绘，图与数据、代码、环境可追溯
summaryEn: Generate every figure from versioned data via scripts, rebuild in one go, and trace figure to data, code and environment
description: 当论文或报告中的图需要反复修改重画、多人协作作图、投稿要求提供源数据（Source Data）或代码、或发现不知道某张图是用哪版数据画的时加载：给出图件脚本组织方式、数据快照与哈希、共享样式、环境记录、一键重建与图件溯源表的做法。
category: data
group: 可视化与报告
disciplines: [general, cs, eng, life, social, econ]
stages: [analyze, write, publish]
version: 1
---

## 什么时候用

- 论文中的图要随数据更新或审稿意见反复重画。
- 作图过程中有手工步骤（在绘图软件里调整、复制粘贴数据），无法复现。
- 期刊要求提交图的源数据（如 Nature 系列的 Source Data 文件）或作图代码。
- 多人共同维护一组图，版本混乱。

图的视觉规范转 `figure-style`；图型选择转 `chart-type-choice`；整个分析代码仓库的结构转 `research-code-structure`；数据与代码公开声明转 `data-availability-statement`。

## 你需要准备

缺哪项就问成员：

1. 论文或报告的图件清单（若有 `figure-style` 的图件说明表更好）。
2. 每张图的数据来源文件与当前作图方式（脚本、笔记本、绘图软件手工绘制）。
3. 使用的语言与环境（Python、R、MATLAB），是否已有环境管理（conda、renv、requirements.txt）。
4. 课题文件存放位置与命名规范（用 list_files 查看现状）。

## 步骤

1. **建立目录约定**。分清四类文件：`data/`（作图用的数据，只读）、`scripts/` 或笔记本（作图代码）、`style/`（共享样式）、`figures/`（输出，可随时删除重建）。输出文件名与图号对应，如 `fig02_main_result.pdf`、`figS3_sensitivity.pdf`。
2. **一图一个入口**。每张图一个独立函数、脚本或笔记本单元（edit_notebook），输入是数据文件路径，输出是图文件；函数开头读取数据，不依赖笔记本中前面单元留下的变量状态。多面板图在代码中拼接（R `patchwork`、`cowplot`，Python `matplotlib` 的 `subplot_mosaic`），不在绘图软件中手工拼。
3. **固定作图数据**。作图所用的汇总数据单独保存为数据快照（CSV 或 Parquet），由分析代码生成，作图代码只读快照；记录快照的 MD5 或 SHA-256（Python `hashlib`，R `digest::digest(file = )`）。这样改样式时不必重跑耗时的分析，且图与数据版本一一对应。快照同时可作为期刊要求的源数据文件。
4. **共享样式**。字体、字号、颜色映射、尺寸集中在一个样式文件中（matplotlib `.mplstyle` 或 `style.py` 中的颜色字典，ggplot2 自定义 `theme_paper()` 与 `scale_color_manual(values = pal)`），所有图调用它；样式规范内容见 `figure-style`。
5. **确定性**。涉及随机性的步骤（抖动点、bootstrap 置信带、t-SNE、UMAP、抽样）固定随机种子；导出参数写死在代码里：R `ggsave("fig.pdf", width = 89, height = 60, units = "mm")`，Python `fig.set_size_inches()` 与 `savefig(dpi=600)`；PDF 中的元数据时间戳可用 `metadata={"CreationDate": None}` 去除，便于比较版本差异。
6. **记录环境**。R 用 `renv::snapshot()` 或保存 `sessionInfo()`；Python 用 `pip freeze > requirements.txt` 或 `conda env export`；记录关键包版本（matplotlib、ggplot2 版本变化可能改变默认样式）。
7. **一键重建**。提供一个总入口重绘全部图：Python 写 `make_figures.py` 依次调用各图函数；R 用 `targets` 流水线管理数据到图的依赖；也可用 Make 或 Snakemake。运行后检查所有图均已更新（比较修改时间）。在笔记本中运行（run_notebook_cells），用 view_image 抽查成图。
8. **自动检查**。在总入口末尾加入简单断言：每张图的输出文件存在且非空；作图数据快照的行数、关键汇总值（如各组均值）与分析结果表一致；图中出现的组别与颜色映射表一致。数据快照哈希与溯源表登记值不一致时报错，提醒先更新溯源表。这样换数据后不会出现「图已更新、正文数字没更新」或相反的情况。
9. **禁止手工改图的数据内容**。绘图软件只可用于最终排版（对齐、加箭头标注），不得移动、删除、重绘数据元素；图像类数据（显微图、凝胶图）的亮度对比度调整必须作用于整幅图，并保留原始图像（参照期刊图像完整性要求）。
10. **图件溯源表**。为每张图登记：图号、输出文件、作图脚本或单元、数据快照文件及哈希、生成该快照的分析代码、生成日期、环境文件。用 create_document 存为课题文档，图更新时用 edit_document 同步。
11. **版本管理与交接**。脚本、样式、数据快照纳入版本管理（如组内已用 Git），输出图可不纳入；重大改动（换数据版本、换样式）用 memory_write 写入项目记忆；是否公开作图代码与源数据用 ask_decision 请成员决定。

## 产出物

- 作图脚本或笔记本（每图一个入口）与总入口；
- 共享样式文件；
- 数据快照与哈希清单；
- 环境文件（requirements.txt、environment.yml 或 renv.lock）；
- 课题文档「图件溯源表」：| 图号 | 输出文件 | 脚本/单元 | 数据快照 | 哈希 | 上游分析代码 | 生成日期 |

## 检查清单

- [ ] 每张图都能由脚本从数据快照重新生成
- [ ] 作图代码不依赖笔记本隐藏状态
- [ ] 多面板在代码中拼接
- [ ] 随机步骤固定种子，导出尺寸与分辨率写在代码中
- [ ] 样式集中在共享文件
- [ ] 环境与包版本已记录
- [ ] 有一键重建入口并实际运行过
- [ ] 图件溯源表与当前图一致

## 常见坑

- 在笔记本中按不同顺序运行单元，图依赖了被覆盖的变量。
- 在 Excel 中算好数据再粘贴到作图软件，数据与图无法追溯。
- 绘图软件中拼面板时缩放了某个面板，字号不一致。
- 升级绘图库后默认样式变化，旧图与新图风格不一。
- 改了分析数据但只重画了部分图，论文中不同图基于不同版本数据。

## 使用案例

### 把论文图改造成一键可重绘
**你说**：/reproducible-plotting 我的课题是【研究问题】，论文有【N】张图，现在的作图方式是【脚本/笔记本/绘图软件手工】，数据在【位置】，用【Python 或 R】，请把作图流程整理成可复现的结构。
**产出**：
- 目录结构：【data/、scripts/、style/、figures/ 的内容】
- 每图入口：| 图号 | 函数或单元 | 输入快照 | 输出文件 |
- 共享样式文件：【位置与主要设置】
- 一键重建命令：【命令】
- 图件溯源表：| 图号 | 数据快照 | 哈希 | 生成日期 |
