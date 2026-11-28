# 第三方声明 / Third-party notices

## tsingyuai/scientify（MIT）

内置科研 Skill 库（`apps/server/skill-library/`）中以下流程参考 scientify（npm `scientify@3.4.0`）的开源 skill 改写，相应文件的 frontmatter 带 `credit`，正文末尾有「出处」一节：

idea-generation、literature-tracking、paper-fetch-source、method-detail-extraction、literature-review-writing、dataset-validate、figure-style、baseline-runner、algorithm-selection、evidence-contract-writing、manuscript-self-audit。

研究成果卡（`apps/server/src/modules/results`、`apps/web/src/features/results`、`apps/landing/src/sections/Results.tsx`）的卡片版式——任务名、引号里的原始指令、带文件名的窗口框主图、「图 N｜」论文式图注、一行等宽运行信息——参考了 [tsingyuai/scientify](https://github.com/tsingyuai/scientify) 官网的「一句指令，跑出来的真实结果」板块。只借鉴版式，没有复制它的代码、图片或文字；成果卡里的内容全部来自研协用户自己发布的结果。

The result card layout (task name, quoted original instruction, main figure in a window frame with its filename, a "Fig. N |" paper-style caption and a single monospace line of run details) is modelled on the "real results" section of [tsingyuai/scientify](https://github.com/tsingyuai/scientify), which is released under the MIT License (`"license": "MIT"`, author `tsingyuai`). Only the layout was borrowed; no code, images or text were copied.

The Notebook compute environments (`deploy/kernel/envs/`, `apps/server/src/modules/notebooks/envs/`,
the environment brief given to agents in `apps/server/src/agents/tools/notebooks.ts`) follow the approach of
[tsingyuai/scientify](https://github.com/tsingyuai/scientify): preinstall domain software, pin versions,
self-check after each build, and tell the agent which packages are available. No code was copied.

```text
MIT License

Copyright (c) tsingyuai

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
