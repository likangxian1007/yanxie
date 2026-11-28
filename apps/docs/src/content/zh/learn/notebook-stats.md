---
title: 用 Notebook 给实验结果做显著性检验
description: 在课题专属的 Python 内核里做配对 t 检验，全组实时看到输出；让 agent 写代码、跑单元格，用统计核查 Skill 检查结论，最后导出给导师。
group: 数据与分析
order: 40
updated: 2026-11-25
---

## 这页解决什么

「去掉这个模块后 F1 降了 3 个点」这句话写进论文前，要有显著性检验撑着。研协的 Notebook 是 Jupyter 式的笔记本，跑在课题专属的 Python 内核里，输出实时同步给所有打开它的人。你可以自己写，也可以让 agent 写好、跑完、再让你审。

## 适合谁

- 要给消融实验、对比实验补统计检验的同学
- 想让导师直接看到运行结果、不用来回发截图的课题组
- 不熟悉 Python 统计库、希望 agent 先写一版的人

## 步骤

:::steps
1. **准备数据**：把实验结果作为项目文件上传，或放进团队空间的表格。内核不能联网下载数据集。
2. **让 agent 新建 Notebook**：在协作台说「新建一个 Notebook，用 5 个种子的宏平均 F1 对完整模型和去掉位置编码的模型做配对 t 检验，写出 t、p 和平均差值」。agent 会新建 Notebook、写单元格并运行。
3. **打开 Notebook 一起看**：从 agent 回复里的链接打开。单元格旁会显示正在运行的是研协，输出实时出现在每个人的页面上。
4. **自己改和重跑**：<kbd>Shift</kbd> + <kbd>Enter</kbd> 运行并跳到下一格；「运行」菜单里有「运行全部」。缺包时在单元格里 `pip install`（只能访问 PyPI）。
5. **核查结论**：在协作台用 `/stats-check 核查这个 Notebook 的检验方法和结论`，让 agent 检查样本量、检验前提和多重比较。
6. **导出**：「文件 → 下载」可以导出 `.ipynb`、HTML、PDF 等，带运行结果；PDF 版适合直接发给导师。
:::

![Notebook：Markdown 说明加两个代码单元格，配对 t 检验的输出在单元格下方](shots/learn/notebook.webp)

## 做完应该看到

- Notebook 里有可以从头重跑的代码，输出写着检验统计量和 p 值。
- agent 后来改这个 Notebook 时，默认交改动提案，在 Notebook 里点「查看改动」逐条审。
- 版本历史里能看到每次修改。

## 常见问题

**状态显示「不可用」？**
服务器没有配置 Python 内核，只能编辑和导出，不能运行。截图里的演示服务器就是这样。请部署方开启 Notebook 内核。

**能用 GPU 训练模型吗？**
不能。内核没有 GPU。大规模训练在自己的服务器上跑，把日志或结果文件传进课题，再在 Notebook 里分析。

**`savefig` 存的图在哪？**
只在内核的工作目录里。要在输出里看到图，画完调用 `plt.show()`。

**运行代码花积分吗？**
在内核里运行不扣积分。让 agent 写或跑 Notebook 时，agent 自己的模型调用按线程规则计费。

相关页面：[Notebook](/guide/notebooks)、[斜杠指令、Skill 与 Profile](/guide/slash-commands)。
