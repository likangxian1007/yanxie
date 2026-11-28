# 内置科研 Skill 库（源文件）

这里是研协内置 skill 的**唯一源文件**：一个 skill 一个 Markdown，按分类放在子目录里。
改完运行 `pnpm --filter @srh/server skills:build`，生成 `src/modules/harness/skill-library.generated.json`（服务端加载的就是它）；
`skill-library.test.ts` 会检查两者一致、字段齐全、slug 不重复。

## 分类（目录名 = category）

| 目录 | 中文 | 子类（group）示例 |
| --- | --- | --- |
| workflow | 研究流程 | 选题与构思 / 研究设计 / 推进与复盘 |
| literature | 文献 | 检索与获取 / 阅读与拆解 / 综述与整合 / 管理与引用 |
| data | 实验与数据分析 | 实验设计 / 数据处理 / 统计推断 / 可视化与报告 |
| compute | 理工计算 | 机器学习实验 / 算法与代码 / 数值仿真 / 计算资源 |
| life | 生命医学 | 临床与流行病学 / 实验室 / 组学与生信 / 伦理与规范 |
| social | 社会科学 | 定量 · 因果识别 / 定量 · 问卷与测量 / 定性 · 资料收集 / 定性 · 分析 |
| humanities | 人文 | 史料与文献 / 文本与阐释 / 论证与写作 |
| writing | 写作与投稿 | 论文写作 / 语言与规范 / 投稿与发表 / 申请书与学位论文 |
| presenting | 汇报与答辩 | 组会 / 学术报告 / 答辩 |
| lab | 课题组管理 | 组内规范 / 知识沉淀 / 人员与协作 |

## 文件格式

```markdown
---
slug: did-analysis                 # 小写字母数字和连字符，全库唯一，成员用 /slug 点名
name: 双重差分（DID）               # 中文名，≤ 16 字
nameEn: Difference-in-differences   # 英文名
summary: 用政策前后×处理/对照的差异估计因果效应，含平行趋势与交错处理检验   # 一句话用途，≤ 40 字
summaryEn: Estimate causal effects with DID, incl. parallel-trend and staggered-adoption checks
description: 当课题要评估某项政策/干预的效果、手里有处理组和对照组在干预前后的面板数据时加载：给出设定、平行趋势、交错 DID 估计量和稳健性检验流程。   # 触发描述（给 agent 看），≤ 160 字
category: social
group: 定量 · 因果识别
disciplines: [social, econ]         # general cs eng life social econ humanities，可多选
stages: [design, analyze]           # idea literature design execute analyze write publish present manage，可多选
version: 1
userOnly: false                     # 可选；true = 只在成员点名时用，agent 不自己加载（审阅、核对类）
credit: 参考 tsingyuai/scientify（MIT）   # 可选；借用了开源 skill 时填写
---

## 什么时候用
## 你需要准备
## 步骤
## 产出物
## 检查清单
## 常见坑
## 出处            # 仅借用时

## 使用案例

### 案例标题（一句话）
**你说**：/did-analysis 我的课题是【研究问题】，处理组是【……】，数据是【……】，请……
**产出**：
产出的结构示意（几行，用【】占位，不写别的具体课题）
```

- `## 使用案例` 之前的正文是 agent 执行时读到的流程；案例只在 skill 库里展示，用户把【】换成自己的课题即可。
- frontmatter 只用单行值，数组写成 `[a, b]`。
