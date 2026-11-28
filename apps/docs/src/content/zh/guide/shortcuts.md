---
title: 快捷键与命令面板
description: 用 Ctrl/⌘ + K 打开命令面板，搜索页面、线程、文档、研究和成员并直接跳转；用 G 开头的两键组合在常用页面间切换；以及输入框、待我处理、文档编辑器里的快捷键。
group: 协作
order: 180
updated: 2026-11-24
---

研协的大部分操作都可以不碰鼠标完成。这一页先讲最常用的**命令面板**，再按场景列出所有快捷键。

:::note 关于 mod 键
下文的 <kbd>Ctrl</kbd> 在 Mac 上一律换成 <kbd>⌘</kbd>，<kbd>Alt</kbd> 在 Mac 上是 <kbd>⌥</kbd>。侧栏「搜索」按钮右侧会按你的系统显示 `Ctrl K` 或 `⌘ K`。
:::

## 命令面板

![按 Ctrl K 打开的命令面板](shots/command-palette.webp)

### 打开和关闭

- 按 <kbd>Ctrl</kbd> + <kbd>K</kbd>。**即使焦点在输入框里**也有效，正在打字时也能直接呼出。
- 或者点左侧栏顶部的「搜索」按钮。
- 再按一次 <kbd>Ctrl</kbd> + <kbd>K</kbd>，或按 <kbd>Esc</kbd>，关闭。

### 用法

:::steps
1. 按 <kbd>Ctrl</kbd> + <kbd>K</kbd>，面板弹出，光标在搜索框里，占位文字是「搜索页面、线程、文档、研究、成员…」。
2. 输入关键词。可以输入多个词，用空格隔开，每个词都要命中才会列出。
3. 用 <kbd>↑</kbd> / <kbd>↓</kbd> 选择，按 <kbd>Enter</kbd> 打开。
:::

面板底部一直显示这几个提示：<kbd>↑</kbd><kbd>↓</kbd> 选择、<kbd>Enter</kbd> 打开，以及「G 然后 T 回协作台」。

### 能找到什么

结果按分组显示，顺序如下：

| 分组 | 内容 | 什么时候出现 |
|---|---|---|
| 跳转 | 侧栏里的各个页面（协作台、我的工作区、待我处理、期刊与会议、线程、文档……）、设置、帮助中心 | 一直 |
| 操作 | 新建个人会话、邀请成员、切换到浅色 / 深色、新建课题、退出登录、重看新手引导 | 一直 |
| 设置 | 每个设置分区一条，如「设置 · 模型」「设置 · 通知」 | 输入关键词后 |
| 线程 | 项目线程，前面是状态点，后面是标签 | 不输入时只显示最近 6 个；输入后按标题匹配 |
| 文档 | 文档全文搜索结果，带一段摘要 | 输入关键词后 |
| 研究空间 / 研究资料 / 研究结论 | 研究空间里的记录、资料、结论 | 输入关键词后 |
| Skill、指令与 MCP | Skill、自定义指令、MCP 服务器和科研 Profile | 输入关键词后 |
| 成员 | 课题成员，显示角色和邮箱，最多 6 个 | 输入关键词后 |
| 我的会话 | 你在「我的工作区」里的个人会话 | 一直 |
| 切换课题 | 你参加的其他课题 | 一直 |

几点说明：

- **设置项支持别名**。比如输入「斜杠」或「自定义指令」会找到「设置 · 快捷指令」，输入「api key」「推理强度」会找到「设置 · 模型」，输入「飞书」「webhook」会找到「设置 · 通知」。
- **Skill 可以按点名名字搜**。输入 `/paper` 能找到 `/paper-deep-read`。每条结果的提示里标明来源，比如「内置 Skill · ……」「项目 Skill · ……」。选中后打开设置里对应的分区。内置的斜杠指令（如 `/stop`）不在这里列出，它们在输入框的 `/` 菜单里，见[斜杠指令、Skill 与 Profile](/guide/slash-commands)。
- **选中成员**会打开 **设置 → 成员**，在那里看角色、改权限。
- **文档搜索**有约 0.2 秒的延迟，输入停下来后才发请求，期间显示「正在搜索文档…」。搜索词最多取前 200 个字。
- 什么都没找到时显示「没有找到和「……」相关的内容」。

:::tip 不输入也有用
打开命令面板后什么都不输，列表里就是常用的跳转、操作和最近的 6 个线程，适合当一个「快速切换」菜单用。
:::

## 全局快捷键

在任何页面都可以用：

| 按键 | 作用 |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | 打开命令面板 |
| <kbd>G</kbd> 然后 <kbd>T</kbd> | 回协作台 |
| <kbd>G</kbd> 然后 <kbd>I</kbd> | 打开待我处理 |
| <kbd>G</kbd> 然后 <kbd>W</kbd> | 打开我的工作区 |
| <kbd>?</kbd> | 打开帮助中心 |
| <kbd>Esc</kbd> | 关闭浮层、对话框和引导 |
| <kbd>Alt</kbd> + <kbd>B</kbd> | 打开「提交反馈」对话框，再按一次关闭 |

### G 开头的组合键怎么按

先按一下 <kbd>G</kbd> 松开，再在 **1.2 秒内**按第二个键。不是同时按住。

这类组合键（以及 <kbd>?</kbd>）在下面几种情况下**不起作用**，避免误触：

- 焦点在输入框、文本框、下拉框或可编辑区域里，也就是你正在打字时；
- 同时按着 <kbd>Ctrl</kbd>、<kbd>⌘</kbd> 或 <kbd>Alt</kbd>；
- 页面上开着一个对话框（包括命令面板本身）。

<kbd>?</kbd> 在用输入法打字时也不会触发。想在输入框里用快捷键，先按 <kbd>Esc</kbd> 或点一下页面空白处让焦点离开输入框。

## 聊天输入框

在协作台、线程、个人会话和右栏线程的输入框里：

| 按键 | 作用 |
|---|---|
| <kbd>Enter</kbd> | 发送 |
| <kbd>Shift</kbd> + <kbd>Enter</kbd> | 换行 |
| 行首输入 <kbd>/</kbd> | 打开斜杠指令菜单 |

斜杠菜单打开时：

| 按键 | 作用 |
|---|---|
| <kbd>↑</kbd> / <kbd>↓</kbd> | 上下选择 |
| <kbd>Enter</kbd> 或 <kbd>Tab</kbd> | 确认 |
| <kbd>Esc</kbd> | 关闭菜单；在你修改输入之前不会再弹出 |

用输入法打字、候选框还没上屏时，<kbd>Enter</kbd> 只用来确认候选词，不会发送消息，也不会选菜单项。

## 编辑目标和待办

| 位置 | 按键 | 作用 |
|---|---|---|
| 输入框上方的目标条，改写目标时 | <kbd>Ctrl</kbd> + <kbd>Enter</kbd> | 保存 |
| 同上 | <kbd>Esc</kbd> | 取消改写 |
| 待办的「标记完成」对话框 | <kbd>Ctrl</kbd> + <kbd>Enter</kbd> | 提交完成依据 |

详见[Goal、默认模型与禁言协调者](/guide/goal-model-mute)和[右栏](/guide/side-panel#待办)。

## 待我处理

焦点在列表里时：

| 按键 | 作用 |
|---|---|
| <kbd>↑</kbd> / <kbd>↓</kbd> | 上一条 / 下一条 |
| <kbd>Home</kbd> / <kbd>End</kbd> | 第一条 / 最后一条 |
| <kbd>Enter</kbd> | 打开当前这条 |
| <kbd>E</kbd> | 归档当前这条（只在「待处理」标签下） |

详见[待我处理与通知](/guide/inbox)。

## 右栏

| 位置 | 按键 | 作用 |
|---|---|---|
| 标签栏（线程、待办、动态、用量） | <kbd>←</kbd> / <kbd>→</kbd> | 切换到相邻的标签，首尾循环 |
| 同上 | <kbd>Home</kbd> / <kbd>End</kbd> | 第一个 / 最后一个标签 |
| 「显示和排序标签」菜单 | <kbd>↑</kbd> / <kbd>↓</kbd> | 上下移动焦点 |
| 同上 | <kbd>Enter</kbd> 或 <kbd>Space</kbd> | 显示 / 隐藏这个标签 |
| 同上 | <kbd>Alt</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | 把这个标签上移 / 下移 |
| 窄屏下右栏盖在内容上时 | <kbd>Esc</kbd> | 关闭右栏 |

## 富文本文档

在文档编辑器里：

| 按键 | 作用 |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | 粗体 |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> | 斜体 |
| <kbd>Ctrl</kbd> + <kbd>U</kbd> | 下划线 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> | 删除线 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>H</kbd> | 高亮 |
| <kbd>Ctrl</kbd> + <kbd>E</kbd> | 行内代码 |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>1</kbd> | 一级标题（<kbd>2</kbd>、<kbd>3</kbd> 同理，<kbd>0</kbd> 为正文） |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>8</kbd> | 无序列表 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>7</kbd> | 有序列表 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>9</kbd> | 待办列表 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>B</kbd> | 引用 |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>C</kbd> | 代码块 |
| <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>M</kbd> | 对选中的文字发评论 |
| <kbd>Ctrl</kbd> + <kbd>J</kbd> | 打开写作工具 |
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> | 撤销 |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> | 重做 |

## 表格

| 按键 | 作用 |
|---|---|
| <kbd>F2</kbd> | 编辑当前单元格 |
| <kbd>Enter</kbd> | 确认并下移 |
| <kbd>Tab</kbd> | 确认并右移 |
| <kbd>Esc</kbd> | 取消编辑 |
| <kbd>Delete</kbd> | 清空选中的单元格 |
| <kbd>Ctrl</kbd> + 方向键 | 跳到这一行 / 列的尽头 |

## LaTeX 与幻灯片

| 按键 | 作用 |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | LaTeX：`\textbf{}` 加粗 |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> | LaTeX：`\textit{}` 斜体 |
| <kbd>Ctrl</kbd> + <kbd>S</kbd> | LaTeX：立即编译 |
| <kbd>F5</kbd> | 幻灯片：开始放映（也可以 <kbd>Alt</kbd> + <kbd>Enter</kbd>） |

## 研究空间

在研究空间的画布页里：

| 按键 | 作用 |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> | 撤销上一步操作 |
| <kbd>Enter</kbd> | 只选中一项时，打开它 |

## 反馈中心

在「提交反馈」里查看你的工单列表时：

| 按键 | 作用 |
|---|---|
| <kbd>/</kbd> | 聚焦到搜索框 |
| <kbd>N</kbd> | 新建一条反馈 |

## 在应用里查看

按 <kbd>?</kbd>，或在命令面板里选「帮助中心」，帮助中心里有一份快捷键速查表。想重新走一遍界面引导，在命令面板里选「重看新手引导」。

## 常见问题

**按 G 再按 T 没反应？**
多半是焦点还在输入框里。先按 <kbd>Esc</kbd> 或点一下页面空白处。另外两次按键间隔要在 1.2 秒以内。

**<kbd>Ctrl</kbd> + <kbd>K</kbd> 打开的是浏览器的搜索栏？**
有些浏览器或插件会抢这个组合键。点侧栏顶部的「搜索」按钮也能打开命令面板。

**命令面板里搜不到某个设置项？**
设置项、Skill 和成员只在你输入关键词后才出现。试试中文名或英文名，比如「通知」或「notify」。

**Mac 上没有 Ctrl？**
本页的 <kbd>Ctrl</kbd> 在 Mac 上都是 <kbd>⌘</kbd>，<kbd>Alt</kbd> 是 <kbd>⌥</kbd>。

## 相关页面

- [斜杠指令、Skill 与 Profile](/guide/slash-commands)
- [待我处理与通知](/guide/inbox)
- [右栏：线程面板、项目待办、动态与用量](/guide/side-panel)
