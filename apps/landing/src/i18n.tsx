import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/**
 * 落地页的中英双语：一个轻量字典 + React context，不引第三方库。
 * 语言优先级：URL ?lang= > localStorage('srh-lang'，与平台应用共用) > 默认中文。
 * index.html 的内联脚本在首帧前用同样的规则设置 <html lang>、标题与描述，避免闪烁。
 */
export type Lang = 'zh' | 'en';
export const LANG_KEY = 'srh-lang';

const zh = {
  meta: {
    htmlLang: 'zh-CN',
    title: '研协 · 把整个课题组和 AI 放进同一张桌子',
    description:
      '研协是面向科研团队的多人协同 AI Agent 平台：协调者拆解课题、线程并行推进、文档实时协同、审阅 LGTM、组会汇报一键起草，部署在你们自己的服务器上。',
  },
  brand: '研协',
  openApp: '打开研协',
  docs: '使用说明',
  nav: {
    aria: '主导航',
    homeAria: '研协 首页',
    links: ['工作方式', '功能', '算力调度', '外部 Agent', '手机端', '定价'],
    themeAria: '切换亮暗主题',
    toLight: '切换到亮色',
    toDark: '切换到暗色',
    langAria: 'Switch to English',
  },
  people: {
    lin: '林老师',
    linInitial: '林',
    chen: '陈同学',
    chenInitial: '陈',
    zhou: '周同学',
    zhouInitial: '周',
  },
  hero: {
    eyebrow: '为科研团队而生的多人 AI Agent 平台',
    h1a: '把整个课题组，',
    h1b: '和 AI 放进同一张桌子',
    desc: '导师、学生和 Agent 在同一个课题里协作：协调者把需求拆成任务，线程并行推进，文档实时协同，审阅一键 LGTM，组会汇报自动起草——每一步都有依据，每一份进展都看得见。成员的 Intel AI PC、学校服务器和按需租用的云主机连成一张算力网，任务自动派到最合适的机器上。',
    secondary: '看它怎么工作',
  },
  frame: {
    nav: [
      '协作台',
      '我的工作区',
      '文档',
      '方案与依据',
      '研究空间',
      '文献库',
      '任务',
      '组会汇报',
      '待我处理',
    ],
    threads: [
      '文献调研：轻量 Transformer 故障诊断',
      '实验设计与消融：CWRU 轴承数据',
      '对比实验报告初稿',
    ],
    agents: ['调研', '实验', '写作'],
    running: '{a} Agent 正在推进',
    doneReview: '已完成 · 请求审阅',
    queued: '排队中',
    topbar: '轴承故障诊断 · 协作台',
    linRole: '林老师 · 负责人',
    ask: '下周组会前，把轻量 CNN 和 Transformer 在轴承数据上的对比做完，要有消融。',
    coordMeta: '协调者 · 已读取方案 v3 与团队依据',
    coordReply: '拆成 3 个线程并行推进：调研 → 实验与消融 → 报告。报告完成后自动请林老师审阅。',
    decision: '决策卡 · 等你拍板',
    decisionQ: '消融实验要不要包含数据增强？',
    include: '包含',
    exclude: '不包含',
    input: '给协调者发消息，或输入 / 调出指令',
    effort: '强度 · 高',
    threadsPanel: '线程 · 并行中',
  },
  marquee: {
    aria: '能力一览',
    rowA: [
      '协调者拆解',
      '线程并行',
      '文档/表格/幻灯片/LaTeX 实时协同',
      '认领与冲突预警',
      '审阅 LGTM',
      '组会汇报',
      '方案与依据',
      '团队记忆',
      '研究空间',
      '文献库页码出处',
      'PDF 保版式翻译',
      'Notebook',
      '子 agent 并行',
    ],
    rowB: [
      '斜杠指令',
      'Skill',
      'MCP',
      '多模型与推理强度',
      '端云算力调度',
      '科研 profile',
      '联网学术检索',
      '定时任务',
      '读图',
      '外部 Agent 接入',
      '手机端 LGTM',
      '自托管',
      '期刊与会议',
    ],
  },
  compare: {
    eyebrow: '传统科研 vs 研协',
    titleA: '以前一个人扛，',
    titleB: '现在整组一起推进',
    desc: '研协不是把几个现成工具拼在一起。它的核心是协调者：每个课题一个，负责拆解需求、派发给多个线程并行推进，再把结果汇总回来。导师和同学面对的是同一个协调者、同一份上下文，可以同时参与决策。',
    before: {
      tag: '传统科研',
      title: '一个人，一步一步串行',
      aria: '传统科研示意：一个人依次切换 Zotero、Word、AI 对话、Excel、邮件和微信，工具之间靠复制粘贴，导师要等到组会才看到结果。',
      you: '你',
      tools: ['Zotero', 'Word', 'AI 对话', 'Excel', '邮件', '微信'],
      copy: '复制粘贴',
      version: 'final_v3_改.docx',
      wait: '等组会',
      advisor: '导师',
      late: '组会上才看到',
      statusIdle: '一次只做一件事',
      status: '串行 · 第 {n} / 6 步',
      statusLate: '一周后才收到反馈',
      caption: '工具之间没有共享上下文，几个 AI 对话窗口互不相通，只能来回复制粘贴。',
    },
    after: {
      tag: '研协',
      title: '一个协调者，多个线程并行',
      aria: '研协示意：协调者把课题拆成文献调研、实验与消融、数据与图表、报告初稿四个线程同时推进，再汇总回来；导师、同学 A、同学 B 连接同一个协调者，导师审阅后 LGTM。',
      coordinator: '协调者',
      shared: '同一份方案与记忆',
      people: ['导师', '同学 A', '同学 B'],
      threads: ['文献调研', '实验与消融', '数据与图表', '报告初稿'],
      phases: [
        '协调者读取课题背景',
        '拆解需求，派发 4 个线程',
        '4 个线程同时推进',
        '4 个线程同时推进',
        '4 个线程同时推进',
        '结果汇总回协调者',
        '导师审阅 · LGTM',
        '已汇总 · 已通过审阅',
      ],
      caption:
        '导师和同学实时看到协调者的思路与每个线程的进度；个人会话里的想法，也能转发给协调者。',
      chips: ['协调者编排', '线程并行', '多人共控', '审阅 LGTM', '导师实时可见'],
    },
    head: ['', '传统科研', '研协'],
    rows: [
      {
        k: '分工',
        before: '一个人从头写到尾，一次只能做一件事',
        after: '协调者拆解课题，派给多个线程并行推进，再汇总结果',
      },
      {
        k: '上下文',
        before: '在 AI 对话、Word、Zotero、微信之间来回复制粘贴',
        after: '协调者、线程和全组共享同一份方案、依据与团队记忆',
      },
      {
        k: '导师',
        before: '组会上才看到结果，反馈来得太晚',
        after: '随时看到协调者的思路和每个线程做到哪一步',
      },
      {
        k: '决策',
        before: '拍板散落在聊天记录里，过几天就找不到',
        after: '决策卡与审阅留痕，多人一起看改动，满意了一键 LGTM',
      },
      {
        k: '版本',
        before: 'final_v3_改.docx 散落在各人电脑和邮件里',
        after: '文档多人实时协同，Agent 的改动先进审阅，有迹可循',
      },
    ],
  },
  story: {
    eyebrow: '工作方式',
    titleA: '一个需求，',
    titleB: '怎么变成整组的进展',
    desc: '从一句话的需求到组会上的汇报，研协把中间每一步都摆在桌面上：谁在做、做到哪、依据是什么。',
    steps: [
      {
        title: '协调者拆解',
        desc: '你只说一句需求，协调者读懂课题背景，把它拆成带负责人、依赖和验收标准的任务。方案和依据一并写清楚，组里每个人都能看懂为什么这样做。',
      },
      {
        title: '线程并行',
        desc: '每个任务开一个线程，成员和 Agent 在线程里并行推进。认领、进度、冲突预警实时同步，不再有人重复劳动或互相踩脚。',
      },
      {
        title: '文档协同',
        desc: '文档、表格、幻灯片、LaTeX 多人实时编辑，Agent 和你写在同一份稿子里。引用直接落到文献库的页码出处，改动有迹可循。',
      },
      {
        title: '审阅 LGTM',
        desc: 'Agent 的产出先进审阅，导师逐条看改动、留评论，满意了一键 LGTM。没有人点头的内容，不会悄悄进入课题。',
      },
      {
        title: '组会汇报',
        desc: '一周的线程、文档和审阅记录，自动汇总成组会汇报草稿：进展、问题、下一步。你只需要再改两句，就能直接上会。',
      },
    ],
  },
  stages: {
    plan: {
      title: '协作台',
      meta: '协调者规划',
      coordinator: '协调者',
      coordDesc: '读取课题记忆，拆成可以并行的线程。',
      memory: ['正式方案 v3', '团队依据 · 12 条', '个人记忆'],
    },
    thread: {
      title: '线程',
      checklist: '进度清单',
      checks: [
        '检索 OpenAlex 与 arXiv',
        '筛出 14 篇轻量模型论文',
        '整理对比表',
        '写综述段落',
        '请求审阅',
      ],
      outputs: '产出',
      files: ['对比表.xlsx', '综述 §2.md', 'refs.bib'],
      alsoRunning: '同时在跑',
    },
    doc: {
      title: '文档',
      meta: '对比实验报告.docx · 3 人在线',
      heading: '2.3 消融实验设计',
      p1a: '我们在 CWRU 数据集上比较轻量 CNN 与轻量 Transformer，',
      p1hl: '输入统一为 2048 点振动片段',
      p1b: '，并逐项移除注意力、数据增强与位置编码。',
      claimed: '写作 Agent 已认领本段',
      typed: '结果表明，移除位置编码后 Transformer 的准确率下降 3.1%',
      typeStep: 4,
      p2a: '表 2 给出各配置在四种故障类型上的',
      p2term: '宏平均 F1',
      p2b: '。',
      conflict: '冲突预警',
      conflictDesc: '陈同学正在改同一段，写作 Agent 会先提交改动提案，等你们 LGTM。',
      mention: '@周同学',
      mentionMsg: '表 2 的数据请对一下最新 run',
    },
    review: {
      title: '审阅',
      meta: '对比实验报告 v3 → 林老师、周同学',
      proposed: '写作 Agent 提交了 4 处改动',
      del: '准确率提升明显。',
      add1: '宏平均 F1 提升 2.4%（5 次随机种子）。',
      ctx: '表 2 · 各配置对比',
      add2: '附：消融的完整运行记录见研究空间。',
      comment: '评论第 2 行：种子数写进表注里吧。',
      verdict: '你的结论',
      linRole: '林老师 · 导师',
      requestChanges: '要求修改',
      allPassed: '已全部通过',
    },
    report: {
      title: '组会汇报',
      meta: '协调者起草',
      range: '10月27日 … 11月2日',
      stats: ['线程 6', '审阅 4', '文档改动 23'],
      heading: '第 9 周组会汇报 · 草稿',
      lines: [
        '本周完成：轻量 CNN / Transformer 对比与 3 组消融。',
        '关键结论：位置编码贡献最大，移除后 F1 下降 3.1%。',
        '已通过审阅：对比实验报告 v3（林老师 LGTM）。',
        '下周计划：在变工况数据上复现，并准备投稿前模拟审稿。',
      ],
    },
  },
  bento: {
    eyebrow: '一个课题需要的，都在这里',
    titleA: '不只是聊天框，',
    titleB: '是整个课题组的工作台',
    desc: '文献、方案、实验、文档、审阅、任务——成员和 Agent 用同一套上下文工作，每一步都有出处，每一次改动都能回滚。',
    library: {
      title: '文献库',
      desc: '导入 arXiv、DOI 或 PDF，解析出结构、公式和图表；提问时答案带页码出处，一键生成 BibTeX、插入 LaTeX 引用；整篇 PDF 还能保版式译成中文。',
      authors: 'Dosovitskiy 等 · 2020 · arXiv:2010.11929',
      question: 'ViT 在小数据集上表现如何？',
      answer: '在 ImageNet 预训练后，ViT-B/16 在中等规模数据上与 ResNet 持平，数据越多优势越明显。',
      answerStep: 14,
      cite: 'p.8 · 表 2',
      chips: ['arXiv', 'DOI', 'PDF', '公式', '图表', '插入 LaTeX 引用'],
    },
    slash: {
      title: '斜杠指令 · Skill · MCP',
      desc: '/goal /plan /skill /model /effort /profile /compact /stop，像用 Claude Code 一样指挥 Agent。',
      items: [
        '设定目标，持续推进到完成',
        '先出计划，再动手',
        '调用团队沉淀的 Skill',
        '切换模型与推理强度',
        '切到科研 profile',
        '压缩上下文',
      ],
    },
    plans: {
      title: '方案与依据',
      desc: '正式方案与探索副本分开；团队依据走提议，全部喂进 Agent 上下文。',
      tabs: ['正式方案', '探索副本'],
      evidenceK: '团队依据',
      evidenceV: '采用 5 折交叉验证',
      proposalK: '提议',
      proposalA: '固定随机种子 3 个',
      proposalB: '改用留一工况验证',
      memoryK: '个人记忆',
      memoryV: '我偏好 PyTorch Lightning',
    },
    inbox: {
      title: '待我处理',
      desc: '要你审阅、等你拍板、@ 你的，都汇到这一页。',
      items: [
        ['审阅', '对比实验报告 v3'],
        ['拍板', '消融是否含数据增强'],
        ['@你', '表 2 的数据请对一下'],
      ],
    },
    research: {
      title: '研究空间',
      desc: '把材料、证据、结论和真实运行摆在一张画布上，结论能追到依据。',
      nodes: ['材料 · CWRU 数据', '证据 · 表 2', '运行 · ablation-07', '结论 · 位置编码最关键'],
    },
    notebook: { title: 'Notebook', desc: '类 Jupyter，多人实时一起跑。' },
    tasks: {
      title: '任务',
      desc: '看板与待办，人和 Agent 都在上面。',
      cols: ['待办', '进行中', '完成'],
      todo: '复现基线',
      moving: '消融 · 位置编码',
      done: '数据清洗',
    },
    profile: {
      title: '科研 profile · 联网与学术检索',
      desc: '文献调研与综述、实验设计与消融、投稿前模拟审稿；检索 OpenAlex、Crossref、arXiv、Europe PMC，还能读图、跑定时任务。',
      profiles: ['文献调研与综述', '实验设计与消融', '投稿前模拟审稿'],
      scheduled: '定时任务',
      models: '多家模型 · 推理强度',
    },
    share: {
      title: '个人空间 · 团队空间',
      desc: '链接分享可阅读、可评论、可编辑；负责人、导师、成员、访客各有权限。',
      levels: ['可阅读', '可评论', '可编辑'],
      roles: ['负责人', '导师', '成员', '访客'],
    },
    version: {
      title: '版本历史',
      desc: '每次改动可对比、可回滚；Agent 的改动走提案，LGTM 后才落地。',
      items: ['v12 · 写作 Agent 改动提案', 'v11 · 周同学', 'v10 · 林老师', 'v9 · 导入 docx'],
      restore: '回滚',
    },
  },
  caps: {
    eyebrow: '围绕协调者的配套能力',
    titleA: '主线不变，',
    titleB: '手边的工具更全了',
    desc: '协调者编排多个线程、全组一起把关拍板，这条主线不变。围绕它，研协最近补齐了下面这些：查文献更有据，执行更并行，上手更快。',
    docs: '说明',
    collab: {
      tag: '协作台',
      title: '多人一起盯进度、一起拍板',
      desc: '线程跑起来以后，组里每个人都看得到目标、上下文和谁在等谁；想插话、定规矩、拍板，都在原地完成。',
      items: [
        {
          title: 'Goal 常驻可见',
          desc: '目标挂在输入框上方，可暂停、恢复；课题统一设默认模型，也能对单个线程禁言协调者。',
        },
        {
          title: '等你拍板 · 审阅 · 回复',
          desc: '线程按状态分组，顶部写明几个在等你拍板、几个等你审阅；久无进展会提醒。',
        },
        {
          title: '常驻规则',
          desc: '成员定下的禁令每轮都写进上下文，压缩也不丢；违规的工具调用直接拦下。',
        },
        {
          title: '插话、排队与 /btw',
          desc: 'agent 忙时，消息可以插进这一轮，也可以排到下一轮；/btw 旁支提问不打断它。',
        },
        {
          title: '项目待办',
          desc: '跨线程的待办台账，人和 agent 都能记；完成要写依据，压缩上下文也不丢。',
        },
        {
          title: '分支出新线程',
          desc: '带着原线程的摘要、模型和强度另开一条，原线程不动；/export 导出整段对话。',
        },
        {
          title: '上下文占用环',
          desc: '输入框旁一眼看到上下文用了多少、离自动压缩还有多远，需要时立即压缩。',
        },
        {
          title: '课题用量',
          desc: '按线程、模型、成员统计 tokens、缓存命中和积分；成员明细只有负责人和导师能看。',
        },
      ],
    },
    groups: [
      {
        name: '研究',
        line: '有出处，能沉淀',
        items: [
          {
            title: '学术检索与引用',
            meta: 'OpenAlex · Crossref · arXiv · Europe PMC',
            desc: '直连四个可商用学术源，检索漏斗卡列出检索到、去重后、纳入和文献库已有的篇数；agent 回复里的引用按 [n] 编号，点开看来源摘要并跳到原处。',
          },
          {
            title: '期刊与会议',
            meta: '课题内嵌页',
            desc: '研协内置的模拟刊会（四本期刊、一个会议、一个论坛），直接在课题里打开：挑刊会、按刊规投稿、读审稿意见、修回到发表。这是模拟，不算正式发表。',
          },
          {
            title: '成果卡',
            meta: '文件按 SHA-256 固定',
            desc: '把课题里真实跑出来的结果发成成果卡：原始指令、主图、图注、运行信息和附件放在一起，文件按发布时的内容固定；「已核对」由成员手动勾选。',
          },
        ],
      },
      {
        name: '执行',
        line: '分头做，并行跑',
        items: [
          {
            title: '子 agent',
            meta: '每个会话最多 4 个并行',
            desc: '协调者、线程和个人会话里的 agent，能把互不相干的小任务派给后台子 agent 并行做，只收回结论；卡片和关系图里看进度，可以单独停下。',
          },
          {
            title: '220 个科研 Skill',
            meta: '10 类 · 每个有专属图标',
            desc: '从选题到答辩的做事流程，每个带能套进你课题的使用案例。侧栏「技能库」浏览，用 / 点名；常用的存为组内方法，版本和使用次数都看得到。',
          },
          {
            title: '预装计算环境',
            meta: '7 个 · 版本锁定 · 构建后自检',
            desc: 'Notebook 按学科选环境：通用数据科学、社科定量、文本与社会网络、生命医学、化学与材料、机器学习、R 统计，常用软件包已经装好。',
          },
          {
            title: '树状动态',
            meta: '按对象归并 · 重复折叠为 ×N',
            desc: '右栏「动态」按线程、文档、成员归成树：开线程、认领等关键节点在前，重复的跟进折叠起来，按天分组，更早的历史分页加载。',
          },
        ],
      },
      {
        name: '上手',
        line: '少走弯路',
        items: [
          {
            title: '新手指导',
            meta: '四步 · 随时重开',
            desc: '第一次打开「期刊与会议」，四步讲清模拟投稿是什么、怎么挑刊会、怎么按刊规投稿、怎么读意见修回；标题旁「使用指南」随时再看。',
          },
          {
            title: '使用说明站',
            meta: 'co.thinkloft.io/docs',
            desc: '功能帮助、配动画示意图的工程细节、常见问题和实时更新日志，中英双语，Ctrl K 全文搜索。',
          },
          {
            title: '问答、对比与教程',
            meta: '4 篇对比 · 8 篇教程',
            desc: '研协和 ChatGPT / DeepSeek、Codex / Claude Code、NotebookLM / Elicit、飞书 / Notion 逐项对比；八篇实操教程，从文献综述到组会汇报一步步跟着做。',
          },
        ],
      },
    ],
  },
  agents: {
    eyebrow: '外部 Agent',
    titleA: '你自己的 Agent，',
    titleB: '也能进课题',
    desc: 'Claude Code、Codex 这些你每天在用的个人 Agent，用一枚 API 令牌、通过入站 MCP 接进研协，和组里的成员、Agent 坐在同一张桌子上。',
    termAria: '外部 Agent 接入配置示例',
    termComment1: '# 在研协「设置 → API 令牌」新建一个令牌，然后：',
    termComment2: '# 或写进任意 MCP 客户端的配置（Codex 等）',
    termDone: '✓ 已连接研协 · 可用工具：课题、线程、文档、审阅…',
    points: [
      {
        title: '权限跟随你的角色',
        desc: '令牌代表你本人：你在课题里能看、能改什么，你的 Agent 就只能看、只能改什么。',
      },
      {
        title: '令牌可随时吊销',
        desc: '每个令牌单独命名、单独吊销。换电脑、离组、用完即弃，一键收回。',
      },
      {
        title: '读写课题内容、文档、线程',
        desc: '你的 Agent 能读课题背景、在线程里汇报进展、编辑文档、发起审阅，和组里的 Agent 一起干活。',
      },
    ],
  },
  hybrid: {
    eyebrow: '算力分布与本地化调度',
    titleA: '现有电脑就是算力，',
    titleB: '不够再按需补云端',
    desc: '中小科技团队和课题组不用先买集群：成员手上的英特尔酷睿 Ultra 电脑就是算力，Arc 核显跑 Qwen3-4B（约 25 tok/s），NPU 转写组会录音，CPU 跑小规模仿真；算不完的再交给学校服务器或按需租用的云主机。调度器给每个任务挑最合适的机器，每次决策都留日志。',
    dispatch: {
      title: '算力分布与本地化调度：本机算力 → 调度器 → 云端算力',
      meta: 'Intel Core Ultra · OpenVINO · 每次决策写日志',
      local: '本机算力',
      sched: '调度器',
      cloud: '云端算力',
      localTag: 'Intel AI PC',
      cloudTag: '按需',
      localUnits: [
        { name: 'Arc 核显', note: 'Qwen3-4B · 约 25 tok/s' },
        { name: 'NPU', note: 'Whisper 转写 · 嵌入' },
        { name: 'CPU', note: '小规模仿真 · 参数扫描' },
      ],
      cloudUnits: [
        { name: 'DeepSeek', note: '复杂推理与长文' },
        { name: '学校服务器', note: '算力节点 · 主动外连接入' },
        { name: '按需云主机', note: '按预算开机，用完销毁' },
      ],
      pickLabel: '派给',
      reasonLabel: '理由',
      logTitle: '调度决策日志',
      cases: [
        {
          task: '文档润色 / 翻译',
          to: 'local',
          unit: 0,
          pick: '本机 · Arc 核显',
          reason: '高频小任务，本机评分最高，不花云端额度',
        },
        {
          task: '组会录音转写',
          to: 'local',
          unit: 1,
          pick: '本机 · NPU',
          reason: '录音只在本机处理，不回退云端',
        },
        {
          task: '小规模仿真',
          to: 'local',
          unit: 2,
          pick: '本机 · CPU',
          reason: '本机预计 10 分钟内算完，留在本机',
        },
        {
          task: '大网格参数扫描',
          to: 'cloud',
          unit: 1,
          pick: '学校服务器 + 云端节点',
          reason: '本机算太久，按吞吐切片分给在线节点',
        },
        {
          task: '没有在线节点的大任务',
          to: 'cloud',
          unit: 2,
          pick: '按需云主机',
          reason: '预计费用在今日预算内，临时开一台，算完销毁',
        },
        {
          task: '协调者拆解课题',
          to: 'cloud',
          unit: 0,
          pick: '云端 · DeepSeek',
          reason: '规则为云端任务，直接走云端',
        },
      ],
    },
    routes: [
      {
        title: '本机算力',
        meta: 'Qwen3-4B · OpenVINO · Arc 核显 / NPU / CPU',
        desc: '成员手上的电脑就近处理高频小任务和小规模计算，不花云端额度；标为「仅本地」的内容不离开本机。',
        items: ['上下文压缩', '润色', '翻译', '总结', 'PDF 翻译', '组会录音转写（NPU）', '嵌入'],
      },
      {
        title: '云端算力',
        meta: 'DeepSeek · 学校服务器 · 按需云主机',
        desc: '强推理交给云端 DeepSeek；大计算切片到学校服务器或云端节点，没有在线节点时按预算临时开一台 Intel 云主机。',
        items: ['协调者拆解', '续写与长文', '组会汇报', '多步工具调用', '大规模参数扫描'],
      },
      {
        title: '调度与回退',
        meta: '按速度、排队、负载打分',
        desc: '首选机器失败就换下一台，再不行回退云端；「仅本地」任务和当日云端预算用完时不回退。每次调用都标明走了哪台机器。',
        items: ['本机', '算力节点', '云端', '自动'],
      },
    ],
    science: {
      title: '科研计算 · 小任务留本机，大任务切片上云',
      tag: 'CPU',
      desc: '仿真、参数扫描、批处理这类 CPU 科研计算，写成 Python 脚本和参数网格交给研协（线程里的 Agent 也能直接提交）。本机预计 10 分钟内算完就留在本机；更大的按各节点吞吐切片，发给学校服务器或云端节点；没有在线节点时按今日预算临时开一台 Intel 云主机，算完即销毁。标为仅本机的数据只在成员自己的电脑上算。',
      meta: '参数网格 ≤ 5000 组 · 最多切 8 片 · 云主机实测约 2 分钟接入 · 决策记录理由、预计耗时与费用',
    },
    dash: {
      title: '调度看板',
      desc: '每次调用记一条：选了哪台机器、为什么、耗时、是否回退；汇总本地处理占比、省下的云端费用和回退次数。',
      stats: [
        { label: '本地处理占比', value: '82%', sub: '11 次调用' },
        { label: '本地速度', value: '24.4 tok/s', sub: 'Qwen3-4B · Arc 核显' },
        { label: '回退云端', value: '0 次', sub: '同一批 11 次调用' },
        { label: '省下的云端费用', value: '$0.0072', sub: '本地 1875 tokens' },
      ],
      benchTitle: '本机 vs 云端 · CPU 基准分（参考机 = 1）',
      benchCols: ['多线程', '单核'],
      bench: [
        { name: '本机 Core Ultra 9（限 4 核）', multi: 1.1, single: 1.0 },
        { name: '云主机 4 vCPU', multi: 1.22, single: 0.39 },
      ],
      caption: '数字取自实测记录；基准为矩阵乘、FFT、线性方程组与单核蒙特卡洛。',
    },
    pdf: {
      title: '整篇 PDF 保版式翻译',
      desc: '在文献库里点「翻译 PDF」，整篇译成中文并保留原版式——公式、图表、排版不变，双语对照或仅译文都能下载。本地模型优先，本地失败时整篇交给云端。',
      alt: '研协翻译 PDF：Attention Is All You Need 的双语对照，由本地模型完成',
      caption: '基于 PDFMathTranslate-next（pdf2zh-next），同一份 PDF 不重复翻译。',
    },
    transcribe: {
      title: '组会录音 · 本机 NPU 转写',
      tag: '仅本机',
      desc: '在英特尔酷睿 Ultra 电脑上，组会录音由浏览器直接交给本机网关，用 NPU 上的 Whisper 转成文字，录音不经过研协服务器；本机服务没开时不会改走云端。转写稿还能用本机模型整理成纪要，追加进组会汇报。',
      meta: 'whisper-large-v3-turbo · OpenVINO · Intel NPU · 实测 66.6 秒录音 2.9 秒转完',
    },
    note: '部署灵活：不配本机模型也能纯云端使用，线上体验 co.thinkloft.io 默认就是这样；把装好本机模型的英特尔酷睿 Ultra 电脑或学校服务器接入「算力」页后，任务才会按上面的规则派到本机和节点上。',
  },
  mobile: {
    eyebrow: '手机端',
    titleA: '导师在手机上，',
    titleB: '也能一键 LGTM',
    desc: '课题不会只在工位上推进。研协的手机端把需要你的事集中起来，看一眼、点一下，进展就不会卡在你这里。',
    points: [
      {
        title: '不用装 App',
        desc: '手机浏览器打开就是适配好的移动界面，添加到主屏幕即可像 App 一样使用。',
      },
      {
        title: '待我处理集中提醒',
        desc: '要你审阅的改动、等你拍板的决策卡、@你的消息，都汇总在一处，不会漏掉。',
      },
      {
        title: '回复、审阅、拍板都能在手机上完成',
        desc: '看完改动直接 LGTM，或者留一句评论让 Agent 再改一版，组会路上就把事办完。',
      },
    ],
    phoneMeta: '审阅 · 对比实验报告 v3',
    phoneTitle: '写作 Agent 提交了 4 处改动',
    phoneSeen: '周同学 已看过 · 等你确认',
    diff: [
      '## 3. 实验结果',
      '准确率提升明显。',
      '宏平均 F1 提升 2.4%（5 次随机种子）。',
      '附：消融运行记录见研究空间。',
      '表 2 · 各配置对比',
    ],
    comment: '：种子数写进表注里，其他没问题。',
    approved: '已 LGTM',
    tabs: ['协作台', '线程', '待我处理', '审阅', '更多'],
  },
  selfhost: {
    eyebrow: '自托管',
    titleA: '部署在',
    titleB: '你们自己的服务器上',
    desc: '研协是给课题组自己掌控的工具：数据、模型、权限都由你们决定。',
    cards: [
      {
        title: '数据留在课题组',
        desc: '消息、文档、研究记录存在你们自己的数据库里，不经过任何第三方平台。',
      },
      {
        title: 'Docker Compose 一键部署',
        desc: '一台服务器、一条命令就能跑起来，升级同样只需拉取新镜像重启。',
      },
      {
        title: '接入你选的模型',
        desc: '任何 OpenAI 兼容接口、DeepSeek 等都能接，按任务选择模型与推理强度。',
      },
      {
        title: '角色与权限',
        desc: '负责人、导师、成员、访客各有边界，谁能看、谁能改、谁能拍板，一清二楚。',
      },
    ],
    rolesCode: '负责人 · 导师 · 成员 · 访客',
    shots: [
      { caption: '文档协同', path: '文档 / 对比实验报告' },
      { caption: '线程进度', path: '线程 / 文献调研' },
      { caption: '审阅', path: '审阅 / 报告 v3' },
      { caption: '文献库', path: '文献库' },
    ],
    shotAlt: '研协真实界面：{c}',
    realTitle: '真实界面',
    realDesc: '以下都是研协的实际截图，不是概念稿。',
  },
  results: {
    eyebrow: '真实成果',
    titleA: '一句指令，',
    titleB: '跑出来的真实结果',
    desc: '下面是课题组在研协里发布的成果卡：原始指令、主图、图注和运行信息都来自课题本身，文件按发布时的内容固定并记下校验值。',
    figure: '图 {n}｜',
    open: '查看成果',
    checked: '成员已核对',
    from: '课题 · {name}',
    alt: '{title} 的主图',
  },
  pricing: {
    eyebrow: '定价',
    titleA: '免费起步，',
    titleB: '再按需选择',
    desc: '在线注册即送积分，不用付费就能试；想完全自己掌控，就自部署开源版；积分不够时按量充值，没有订阅。',
    free: {
      name: '免费',
      tag: '在线版',
      amount: '14000',
      unit: '积分',
      note: '新用户注册即送，约 ¥100（1 积分 = US$0.001），不用付费就能试。',
      points: [
        '默认模型：DeepSeek 直连',
        '另有 6 个 OpenRouter 模型可选',
        '按调用计费，从积分扣除',
      ],
      modelsLabel: 'OpenRouter 模型',
      cta: '免费注册',
    },
    selfhost: {
      name: '自部署',
      tag: '开源',
      amount: '免费',
      note: '开源，Apache-2.0 协议，部署在你自己的服务器上。',
      points: [
        '自带模型 API Key，不扣积分',
        '课题自己配置的模型服务商，同样不扣',
        '数据留在你自己的服务器',
      ],
      cta: '在 GitHub 查看',
    },
    credits: {
      name: '积分充值',
      tag: '无订阅',
      amount: '按量付费',
      note: '用多少充多少，没有订阅。',
      packsLabel: '充值档位',
      packs: [
        ['$5', '5000'],
        ['$10', '10500'],
        ['$30', '33000'],
      ],
      unitShort: '积分',
      points: [
        '每个课题有团队钱包，成员都能充值',
        '负责人、导师可给每位成员设月度上限',
        '调用先扣团队钱包，再扣个人积分',
      ],
      cta: '打开研协',
    },
  },
  faq: {
    eyebrow: '常见问题',
    titleA: '先回答',
    titleB: '你最想问的',
    desc: '研协和你已经在用的 AI 工具有什么不同，适合谁，数据放在哪，怎么收费。',
    more: '完整问答与逐项对比',
    items: [
      {
        q: '和 ChatGPT、DeepSeek 网页版有什么区别？',
        a: '它们是一个人和一个助手对话；研协是一个课题组共用的工作台。你提一句需求，协调者拆成几个线程，多个 agent 并行做；产出直接写进全组共用的文档、表格、LaTeX 和文献库，不用再复制粘贴。agent 改正文先交改动提案，组员逐条接受后才合入，每次改动都能回滚。',
      },
      {
        q: '和 Codex、Claude Code 有什么区别？',
        a: '编程 agent 擅长改代码仓库，一个开发者用一个会话。研协面向科研全流程：检索论文、带页码出处地读、在 Notebook 里跑分析、写论文和组会汇报，全组在同一个课题里看进展。两者可以一起用：用 API 令牌或 MCP，把你自己的 Claude Code、Codex 接进课题。',
      },
      {
        q: '和 NotebookLM、Elicit 这类文献工具有什么区别？',
        a: '文献工具停在「读懂论文」。研协的文献库全组共用，问答引用精确到页码和段落，整篇 PDF 可以保版式翻译；读完一键插入引用到组里的 LaTeX 论文，再让 agent 接着做对比、设计实验、写综述。',
      },
      {
        q: '和飞书、Notion AI 有什么区别？',
        a: '它们是通用的团队文档套件，AI 是编辑器里的写作助手。研协为科研而做：agent 像组员一样分工推进课题，有 LaTeX 编译、带出处的文献库、Notebook 和组会汇报。已经用飞书的组可以继续用，研协能把课题动态推送到飞书、企业微信、钉钉群。',
      },
      {
        q: '适合哪些学科？',
        a: '需要读文献、做分析、写论文的方向都能用。技能库有 220 个科研 Skill、分 10 类，其中 7 个按研究方法分的总流程覆盖计算、实验、调查、质性、文献史料和理论推导；Notebook 有 7 个按学科预装的计算环境。几条边界先说清：额外的包只能从 PyPI 装、没有 GPU；线上 agent 看图只做文字识别。',
      },
      {
        q: '数据存在哪？能部署在自己的服务器上吗？',
        a: '在线版的数据存在研协的服务器上。想完全自己掌控，就用 Docker Compose 把开源版（Apache-2.0）部署到课题组或学校的服务器，数据库在你们手里，接任何 OpenAI 兼容的模型。个人会话只有自己能看，团队讨论不进任何 agent 的上下文。',
      },
      {
        q: '怎么收费？',
        a: '按用量扣积分，没有订阅。注册送 14000 积分（约 ¥100），充值 $5 / $10 / $30 三档。每个课题有团队钱包，负责人和导师可以给成员设月上限，先扣团队积分再扣个人积分。Notebook 里运行代码不扣积分；自部署不经过研协计费。',
      },
    ],
  },
  cta: {
    aria: '开始使用',
    secondary: '先看看它怎么工作',
    note: 'co.thinkloft.io · 可自托管 · 数据留在课题组',
    titleA: '今天就把课题',
    titleB: '搬进研协',
    desc: '建一个课题，邀请导师和同学，把第一句需求交给协调者。剩下的，你会在线程里看到。',
  },
  footer: {
    topAria: '回到顶部',
    navAria: '页脚导航',
    links: [
      '工作方式',
      '功能',
      '更多能力',
      '算力调度',
      '外部 Agent',
      '手机端',
      '自托管',
      '定价',
      '常见问题',
    ],
    copyright: '© {y} 研协 · thinkloft',
  },
};

export type Dict = typeof zh;

const en: Dict = {
  meta: {
    htmlLang: 'en',
    title: 'Thinkloft · Your whole lab and AI, at one table',
    description:
      'Thinkloft is the multiplayer AI agent platform for research teams: the Coordinator breaks down projects, Threads run in parallel, docs sync live, Reviews close with an LGTM, and group meeting reports draft themselves — all on your own servers.',
  },
  brand: 'Thinkloft',
  openApp: 'Open Thinkloft',
  docs: 'Docs',
  nav: {
    aria: 'Main navigation',
    homeAria: 'Thinkloft home',
    links: ['How it works', 'Features', 'Compute', 'Agents', 'Mobile', 'Pricing'],
    themeAria: 'Toggle light and dark theme',
    toLight: 'Switch to light',
    toDark: 'Switch to dark',
    langAria: 'Switch to Chinese',
  },
  people: {
    lin: 'Prof. Lin',
    linInitial: 'L',
    chen: 'Chen',
    chenInitial: 'C',
    zhou: 'Zhou',
    zhouInitial: 'Z',
  },
  hero: {
    eyebrow: 'The multiplayer AI agent platform for research teams',
    h1a: 'Your whole lab, ',
    h1b: 'and AI, at one table',
    desc: 'Advisors, students, and agents in one shared project. The Coordinator turns requests into tasks, Threads run in parallel, docs sync live, Reviews close with one LGTM, and group meeting reports draft themselves — every step grounded in evidence, every bit of progress in plain sight. Members’ Intel AI PCs, university servers, and on-demand cloud hosts join into one compute network, and each task is dispatched to the machine that fits it best.',
    secondary: 'See how it works',
  },
  frame: {
    nav: [
      'Hub',
      'My workspace',
      'Docs',
      'Plans & Evidence',
      'Research Space',
      'Library',
      'Tasks',
      'Meeting reports',
      'Inbox',
    ],
    threads: [
      'Literature review: lightweight Transformers for fault diagnosis',
      'Experiment design & ablation: CWRU bearing data',
      'Comparison report, first draft',
    ],
    agents: ['Research', 'Experiment', 'Writing'],
    running: '{a} agent at work',
    doneReview: 'Done · Review requested',
    queued: 'Queued',
    topbar: 'Bearing fault diagnosis · Hub',
    linRole: 'Prof. Lin · Owner',
    ask: 'Before next week’s group meeting, finish the lightweight CNN vs. Transformer comparison on the bearing data — with ablations.',
    coordMeta: 'Coordinator · read plan v3 and team evidence',
    coordReply:
      'Splitting this into 3 parallel Threads: research → experiments & ablation → report. Prof. Lin gets a Review request once the report is ready.',
    decision: 'Decision · needs your call',
    decisionQ: 'Include data augmentation in the ablation?',
    include: 'Include',
    exclude: 'Exclude',
    input: 'Message the Coordinator, or type / for commands',
    effort: 'Effort · High',
    threadsPanel: 'Threads · in parallel',
  },
  marquee: {
    aria: 'Capabilities at a glance',
    rowA: [
      'Coordinator planning',
      'Parallel Threads',
      'Live docs, sheets, slides & LaTeX',
      'Claims & conflict alerts',
      'Review & LGTM',
      'Group meeting reports',
      'Plans & Evidence',
      'Team memory',
      'Research Space',
      'Page-level Library citations',
      'Layout-preserving PDF translation',
      'Notebook',
      'Parallel subagents',
    ],
    rowB: [
      'Slash commands',
      'Skills',
      'MCP',
      'Multi-model & reasoning effort',
      'Local + cloud compute scheduling',
      'Research profiles',
      'Web & scholarly search',
      'Scheduled tasks',
      'Image understanding',
      'External agents',
      'LGTM on mobile',
      'Self-hosted',
      'Journals & conferences',
    ],
  },
  compare: {
    eyebrow: 'Before vs. Thinkloft',
    titleA: 'One person used to carry it. ',
    titleB: 'Now the whole lab moves it.',
    desc: 'Thinkloft isn’t a bundle of existing tools stitched together. At its core is the Coordinator — one per project — that splits the request, dispatches it to parallel Threads, and gathers the results back. Advisors and students work with the same Coordinator and the same context, and make decisions together.',
    before: {
      tag: 'The old way',
      title: 'One person, one step at a time',
      aria: 'The old way: one person switches between Zotero, Word, AI chat, Excel, email and WeChat in turn, copy-pasting between tools, and the advisor only sees results at the group meeting.',
      you: 'You',
      tools: ['Zotero', 'Word', 'AI chat', 'Excel', 'Email', 'WeChat'],
      copy: 'copy-paste',
      version: 'final_v3_edit.docx',
      wait: 'wait for meeting',
      advisor: 'Advisor',
      late: 'sees it at meeting',
      statusIdle: 'One thing at a time',
      status: 'Serial · step {n} / 6',
      statusLate: 'Feedback a week later',
      caption:
        'No shared context between tools. AI chat windows can’t see each other, so everything is copy-pasted back and forth.',
    },
    after: {
      tag: 'Thinkloft',
      title: 'One Coordinator, parallel Threads',
      aria: 'Thinkloft: the Coordinator splits the project into four Threads — literature, ablation, figures and report draft — that run at the same time and merge back; the advisor and two students connect to the same Coordinator, and the advisor reviews and gives an LGTM.',
      coordinator: 'Coordinator',
      shared: 'shared plan & memory',
      people: ['Advisor', 'Student A', 'Student B'],
      threads: ['Literature', 'Ablation', 'Figures', 'Report draft'],
      phases: [
        'Coordinator reads the project',
        'Splits the request into 4 Threads',
        '4 Threads running at once',
        '4 Threads running at once',
        '4 Threads running at once',
        'Results merge back',
        'Advisor reviews · LGTM',
        'Merged · review passed',
      ],
      caption:
        'Advisors and students see the Coordinator’s reasoning and every Thread’s progress live; ideas from a personal session can be forwarded to the Coordinator.',
      chips: [
        'Coordinator orchestration',
        'Parallel Threads',
        'Shared control',
        'Review & LGTM',
        'Live advisor view',
      ],
    },
    head: ['', 'The old way', 'Thinkloft'],
    rows: [
      {
        k: 'Work',
        before: 'One person writes it all, one thing at a time',
        after: 'The Coordinator splits the project into parallel Threads, then merges the results',
      },
      {
        k: 'Context',
        before: 'Copy-pasting between AI chat, Word, Zotero and WeChat',
        after: 'Coordinator, Threads and the whole lab share one plan, evidence and team memory',
      },
      {
        k: 'Advisor',
        before: 'Sees results at the group meeting — feedback comes too late',
        after: 'Sees the Coordinator’s reasoning and every Thread’s progress anytime',
      },
      {
        k: 'Decisions',
        before: 'Buried in chat logs, gone in a few days',
        after:
          'Decision cards and Reviews leave a trail; review changes together, LGTM in one click',
      },
      {
        k: 'Versions',
        before: 'final_v3_edit.docx scattered across laptops and inboxes',
        after: 'Docs edited live together; agent changes go through Review first',
      },
    ],
  },
  story: {
    eyebrow: 'How it works',
    titleA: 'One request, ',
    titleB: 'the whole lab moving',
    desc: 'From a one-line request to the group meeting report, Thinkloft puts every step in between on the table: who’s on it, how far it’s come, and why.',
    steps: [
      {
        title: 'The Coordinator plans',
        desc: 'Say it in one sentence. The Coordinator reads the project context and breaks it into tasks with owners, dependencies, and acceptance criteria — plans and evidence spelled out, so everyone sees the why.',
      },
      {
        title: 'Threads run in parallel',
        desc: 'Every task gets its own Thread, where members and agents push forward side by side. Claims, progress, and conflict alerts sync live — no duplicated work, no stepped-on toes.',
      },
      {
        title: 'Docs, written together',
        desc: 'Docs, sheets, slides, and LaTeX, edited live by the whole team — agents write in the same draft you do. Citations point to exact pages in the Library, and every change leaves a trail.',
      },
      {
        title: 'Review & LGTM',
        desc: 'Agent output lands in Review first. Advisors walk through each change, comment inline, and LGTM in one click. Nothing slips into the project without a nod.',
      },
      {
        title: 'Group meeting report',
        desc: 'A week of Threads, docs, and Reviews, rolled into a group meeting report draft: progress, blockers, next steps. Tweak a line or two and you’re ready to present.',
      },
    ],
  },
  stages: {
    plan: {
      title: 'Hub',
      meta: 'Coordinator planning',
      coordinator: 'Coordinator',
      coordDesc: 'Reads project memory and splits the work into parallel Threads.',
      memory: ['Official plan v3', 'Team evidence · 12', 'Personal memory'],
    },
    thread: {
      title: 'Thread',
      checklist: 'Checklist',
      checks: [
        'Search OpenAlex and arXiv',
        'Shortlist 14 lightweight-model papers',
        'Build the comparison table',
        'Draft the review section',
        'Request Review',
      ],
      outputs: 'Outputs',
      files: ['comparison.xlsx', 'review-s2.md', 'refs.bib'],
      alsoRunning: 'Also running',
    },
    doc: {
      title: 'Doc',
      meta: 'comparison-report.docx · 3 online',
      heading: '2.3 Ablation design',
      p1a: 'We compare a lightweight CNN and a lightweight Transformer on CWRU, ',
      p1hl: 'with inputs fixed to 2,048-point vibration segments',
      p1b: ', removing attention, augmentation, and positional encoding one at a time.',
      claimed: 'Writing agent claimed this paragraph',
      typed: 'Removing positional encoding cuts Transformer accuracy by 3.1%',
      typeStep: 8,
      p2a: 'Table 2 reports ',
      p2term: 'macro F1',
      p2b: ' for each configuration across four fault types.',
      conflict: 'Conflict alert',
      conflictDesc:
        'Chen is editing the same paragraph. The Writing agent will submit a proposal and wait for your LGTM.',
      mention: '@Zhou',
      mentionMsg: 'can you check Table 2 against the latest run?',
    },
    review: {
      title: 'Review',
      meta: 'Comparison report v3 → Prof. Lin, Zhou',
      proposed: 'Writing agent proposed 4 changes',
      del: 'Accuracy improved significantly.',
      add1: 'Macro F1 up 2.4% (5 random seeds).',
      ctx: 'Table 2 · Configuration comparison',
      add2: 'Full ablation run logs are in the Research Space.',
      comment: 'on line 2: add the seed count to the table note.',
      verdict: 'Your verdict',
      linRole: 'Prof. Lin · Advisor',
      requestChanges: 'Request changes',
      allPassed: 'ALL APPROVED',
    },
    report: {
      title: 'Group meeting report',
      meta: 'Drafted by the Coordinator',
      range: 'Oct 27 – Nov 2',
      stats: ['6 Threads', '4 Reviews', '23 doc edits'],
      heading: 'Week 9 group meeting report · Draft',
      lines: [
        'Shipped this week: lightweight CNN vs. Transformer comparison, plus 3 ablations.',
        'Key finding: positional encoding matters most — removing it drops F1 by 3.1%.',
        'Passed Review: comparison report v3 (LGTM from Prof. Lin).',
        'Next week: reproduce under varying conditions and run a pre-submission mock review.',
      ],
    },
  },
  bento: {
    eyebrow: 'Everything a project needs',
    titleA: 'Not just a chat box — ',
    titleB: 'your whole lab’s workbench',
    desc: 'Literature, plans, experiments, docs, reviews, tasks — members and agents share one context. Every step is sourced; every change can be rolled back.',
    library: {
      title: 'Library',
      desc: 'Import from arXiv, DOI, or PDF and get structure, equations, and figures parsed. Answers cite the exact page, with one-click BibTeX and LaTeX citations — and whole PDFs can be translated with the layout intact.',
      authors: 'Dosovitskiy et al. · 2020 · arXiv:2010.11929',
      question: 'How does ViT do on small datasets?',
      answer:
        'Pretrained on ImageNet, ViT-B/16 matches ResNet on mid-sized data — and pulls further ahead as data grows.',
      answerStep: 24,
      cite: 'p.8 · Table 2',
      chips: ['arXiv', 'DOI', 'PDF', 'Equations', 'Figures', 'Insert LaTeX cite'],
    },
    slash: {
      title: 'Slash commands · Skills · MCP',
      desc: '/goal /plan /skill /model /effort /profile /compact /stop — direct your agents the way you would in Claude Code.',
      items: [
        'Set a goal, keep going until done',
        'Plan first, then act',
        'Run a Skill your team built',
        'Switch model and reasoning effort',
        'Switch to a research profile',
        'Compact the context',
      ],
    },
    plans: {
      title: 'Plans & Evidence',
      desc: 'Official plans stay apart from exploratory copies. Team evidence changes by proposal — and all of it feeds the agents’ context.',
      tabs: ['Official plan', 'Exploration'],
      evidenceK: 'Team evidence',
      evidenceV: '5-fold cross-validation',
      proposalK: 'Proposal',
      proposalA: 'Fix 3 random seeds',
      proposalB: 'Leave-one-condition-out instead',
      memoryK: 'Personal memory',
      memoryV: 'I prefer PyTorch Lightning',
    },
    inbox: {
      title: 'Inbox',
      desc: 'Reviews waiting on you, calls only you can make, and every @mention — on one page.',
      items: [
        ['Review', 'Comparison report v3'],
        ['Decide', 'Augmentation in the ablation?'],
        ['@you', 'Please double-check Table 2'],
      ],
    },
    research: {
      title: 'Research Space',
      desc: 'Lay out materials, evidence, conclusions, and real runs on one canvas — every conclusion traces back to its evidence.',
      nodes: [
        'Material · CWRU data',
        'Evidence · Table 2',
        'Run · ablation-07',
        'Finding · PE is key',
      ],
    },
    notebook: { title: 'Notebook', desc: 'Jupyter-style, run live with your team.' },
    tasks: {
      title: 'Tasks',
      desc: 'Board and To-dos, shared by people and agents.',
      cols: ['To-do', 'Doing', 'Done'],
      todo: 'Reproduce baseline',
      moving: 'Ablation · pos. encoding',
      done: 'Data cleaning',
    },
    profile: {
      title: 'Research profiles · Web & scholarly search',
      desc: 'Literature reviews, experiment design and ablation, pre-submission mock review. Search OpenAlex, Crossref, arXiv, and Europe PMC — plus image understanding and scheduled tasks.',
      profiles: ['Literature review', 'Experiments & ablation', 'Mock peer review'],
      scheduled: 'Scheduled tasks',
      models: 'Multi-model · effort',
    },
    share: {
      title: 'Personal & team spaces',
      desc: 'Share links as view, comment, or edit. Owner, Advisor, Member, and Guest each get the right access.',
      levels: ['View', 'Comment', 'Edit'],
      roles: ['Owner', 'Advisor', 'Member', 'Guest'],
    },
    version: {
      title: 'Version history',
      desc: 'Diff and roll back any change. Agent edits arrive as proposals and land only after an LGTM.',
      items: [
        'v12 · Writing agent proposal',
        'v11 · Zhou',
        'v10 · Prof. Lin',
        'v9 · Imported .docx',
      ],
      restore: 'Restore',
    },
  },
  caps: {
    eyebrow: 'Built around the Coordinator',
    titleA: 'Same core loop, ',
    titleB: 'more tools at hand',
    desc: 'The Coordinator orchestrates parallel Threads while the whole lab steers and makes the calls — that stays the core. Around it, Thinkloft recently added these: better-sourced research, more parallel execution, and a faster start.',
    docs: 'Docs',
    collab: {
      tag: 'Hub',
      title: 'Steer together, decide together',
      desc: 'Once Threads are running, everyone in the lab sees the goal, the context, and who is waiting on whom — and can chime in, set ground rules, or make the call right where the work is.',
      items: [
        {
          title: 'Goals stay visible',
          desc: 'Pinned above the input, pausable and resumable. Set project-wide default models, or mute the Coordinator on a single Thread.',
        },
        {
          title: 'Waiting on you, by kind',
          desc: 'Threads grouped by status, with counts of calls, Reviews and replies waiting on you — plus a nudge when one stalls.',
        },
        {
          title: 'Standing rules',
          desc: 'Rules members set go into every turn and survive compaction; tool calls that break them are blocked.',
        },
        {
          title: 'Steer, queue, /btw',
          desc: 'While an agent works, slip a message into the current turn or queue it for the next; /btw asks a side question without interrupting.',
        },
        {
          title: 'Project to-dos',
          desc: 'A cross-Thread ledger that people and agents both add to; closing one needs evidence, and it survives compaction.',
        },
        {
          title: 'Fork a Thread',
          desc: 'Branch off with the summary, model and effort carried over, leaving the original untouched; /export saves the chat.',
        },
        {
          title: 'Context meter',
          desc: 'See how full the context is and how far it is from auto-compaction, right by the input — compact now when needed.',
        },
        {
          title: 'Project usage',
          desc: 'Tokens, cache hits and credits by Thread, model and member; per-member detail is visible to Owners and Advisors only.',
        },
      ],
    },
    groups: [
      {
        name: 'Research',
        line: 'Sourced and kept',
        items: [
          {
            title: 'Scholarly search & citations',
            meta: 'OpenAlex · Crossref · arXiv · Europe PMC',
            desc: 'Searches four commercially usable scholarly sources directly. A funnel card shows how many papers were found, kept after dedup, shortlisted and already in your Library; citations in agent replies are numbered [n] — open one to see the source and jump to it.',
          },
          {
            title: 'Journals & conferences',
            meta: 'Inside the project',
            desc: 'Built-in mock venues (four journals, one conference, one forum), opened right inside the project: pick a venue, submit by its rules, read the reviews, and revise until accepted. Practice only — not real publication.',
          },
          {
            title: 'Result cards',
            meta: 'Files pinned with SHA-256',
            desc: 'Publish real results from the project as a card: the original instruction, main figure, caption, run details and attachments together, with files pinned at publish time. “Checked” is ticked by members by hand.',
          },
        ],
      },
      {
        name: 'Execution',
        line: 'Split up, run in parallel',
        items: [
          {
            title: 'Subagents',
            meta: 'Up to 4 in parallel per session',
            desc: 'Agents in the Hub, Threads and personal sessions can hand independent sub-tasks to background subagents that run in parallel and return only their conclusions. Follow them on a card and a relationship graph, and stop any one.',
          },
          {
            title: '220 research Skills',
            meta: '10 categories · an icon for each',
            desc: 'Research workflows from choosing a topic to the final defense, each with an example you can adapt to your project. Browse the Skills library in the sidebar or call one with /; save favorites as lab methods, with versions and usage counts.',
          },
          {
            title: 'Preinstalled compute environments',
            meta: '7 · pinned versions · self-tested',
            desc: 'Pick a Notebook environment by field: general data science, quantitative social science, text & networks, life sciences, chemistry & materials, machine learning, or R statistics — common packages already installed.',
          },
          {
            title: 'Activity tree',
            meta: 'Grouped by object · repeats fold into ×N',
            desc: 'The Activity panel groups events into a tree by Thread, doc and member: key moments like new Threads and claims come first, repeated follow-ups fold away, days are grouped, and older history loads in pages.',
          },
        ],
      },
      {
        name: 'Getting started',
        line: 'Less guesswork',
        items: [
          {
            title: 'First-run guide',
            meta: 'Four steps · reopen anytime',
            desc: 'The first time you open Journals & conferences, a four-step guide explains mock submission, choosing a venue, submitting by its rules, and revising from reviews. Reopen it from the Guide button by the title.',
          },
          {
            title: 'Docs site',
            meta: 'co.thinkloft.io/docs',
            desc: 'Feature guides, engineering deep-dives with animated diagrams, FAQs and a live changelog — in Chinese and English, with full-text search (Ctrl K).',
          },
          {
            title: 'FAQ, comparisons & tutorials',
            meta: '4 comparisons · 8 tutorials',
            desc: 'Side-by-side comparisons with ChatGPT / DeepSeek, Codex / Claude Code, NotebookLM / Elicit and Lark / Notion, plus eight hands-on tutorials from literature reviews to group meeting reports.',
          },
        ],
      },
    ],
  },
  agents: {
    eyebrow: 'External agents',
    titleA: 'Your own agents, ',
    titleB: 'in the project too',
    desc: 'Claude Code, Codex — the personal agents you already use every day — connect to Thinkloft over inbound MCP with a single API token, and take a seat at the same table as your lab.',
    termAria: 'External agent setup example',
    termComment1: '# Create a token in Thinkloft under Settings → API tokens, then:',
    termComment2: '# Or add it to any MCP client config (Codex, etc.)',
    termDone: '✓ Connected to Thinkloft · tools: projects, threads, docs, reviews…',
    points: [
      {
        title: 'Permissions follow your role',
        desc: 'A token acts as you: your agent can see and change exactly what you can in the project — nothing more.',
      },
      {
        title: 'Revoke tokens anytime',
        desc: 'Name and revoke each token on its own. New laptop, leaving the lab, or a one-off job — pull it back in one click.',
      },
      {
        title: 'Read and write projects, docs, and Threads',
        desc: 'Your agent can read project context, report progress in Threads, edit docs, and open Reviews — working right alongside your lab’s agents.',
      },
    ],
  },
  hybrid: {
    eyebrow: 'Distributed compute, scheduled locally',
    titleA: 'The PCs you have are your compute, ',
    titleB: 'add cloud only when you need it',
    desc: 'Small tech teams and research groups don’t need to buy a cluster first. Members’ Intel Core Ultra PCs already are compute: the Arc GPU runs Qwen3-4B (about 25 tok/s), the NPU transcribes meetings, and the CPU handles small simulations. What doesn’t fit goes to a university server or an on-demand cloud host. The scheduler picks the best machine for each task and logs every decision.',
    dispatch: {
      title: 'Distributed compute, scheduled locally: local compute → scheduler → cloud compute',
      meta: 'Intel Core Ultra · OpenVINO · every decision logged',
      local: 'Local compute',
      sched: 'Scheduler',
      cloud: 'Cloud compute',
      localTag: 'Intel AI PC',
      cloudTag: 'On demand',
      localUnits: [
        { name: 'Arc GPU', note: 'Qwen3-4B · about 25 tok/s' },
        { name: 'NPU', note: 'Whisper transcription · embeddings' },
        { name: 'CPU', note: 'Small simulations · parameter sweeps' },
      ],
      cloudUnits: [
        { name: 'DeepSeek', note: 'Hard reasoning and long-form writing' },
        { name: 'University server', note: 'Compute node · dials out to connect' },
        { name: 'On-demand cloud host', note: 'Started within budget, destroyed after use' },
      ],
      pickLabel: 'Sent to',
      reasonLabel: 'Why',
      logTitle: 'Scheduling decision log',
      cases: [
        {
          task: 'Polish / translate a doc',
          to: 'local',
          unit: 0,
          pick: 'Local · Arc GPU',
          reason: 'Small, frequent job; the local PC scores highest and costs no cloud credits',
        },
        {
          task: 'Transcribe a meeting',
          to: 'local',
          unit: 1,
          pick: 'Local · NPU',
          reason: 'Recordings stay on the PC; no cloud fallback',
        },
        {
          task: 'Small simulation',
          to: 'local',
          unit: 2,
          pick: 'Local · CPU',
          reason: 'Estimated under 10 minutes locally, so it stays here',
        },
        {
          task: 'Large parameter sweep',
          to: 'cloud',
          unit: 1,
          pick: 'University server + cloud nodes',
          reason: 'Too slow locally; sliced by throughput across online nodes',
        },
        {
          task: 'Large job, no node online',
          to: 'cloud',
          unit: 2,
          pick: 'On-demand cloud host',
          reason: 'Estimated cost fits today’s budget; start one, destroy it when done',
        },
        {
          task: 'Coordinator planning',
          to: 'cloud',
          unit: 0,
          pick: 'Cloud · DeepSeek',
          reason: 'Routed to the cloud by rule',
        },
      ],
    },
    routes: [
      {
        title: 'Local compute',
        meta: 'Qwen3-4B · OpenVINO · Arc GPU / NPU / CPU',
        desc: 'Members’ own PCs handle frequent small jobs and small computations, with no cloud spend. Anything marked local-only never leaves the machine.',
        items: [
          'Context compression',
          'Polish',
          'Translate',
          'Summarize',
          'PDF translation',
          'Meeting transcription (NPU)',
          'Embeddings',
        ],
      },
      {
        title: 'Cloud compute',
        meta: 'DeepSeek · University servers · On-demand hosts',
        desc: 'Hard reasoning goes to DeepSeek. Big computations are sliced across university servers or cloud nodes; with none online, an Intel cloud host is started within budget.',
        items: [
          'Coordinator planning',
          'Long-form writing',
          'Meeting reports',
          'Multi-step tool calls',
          'Large parameter sweeps',
        ],
      },
      {
        title: 'Scheduling & fallback',
        meta: 'Scored by speed, queue, and load',
        desc: 'If the first pick fails, the next machine takes over, then the cloud. Local-only tasks and an exhausted daily cloud budget never fall back. Every call shows which machine ran it.',
        items: ['Local', 'Compute nodes', 'Cloud', 'Auto'],
      },
    ],
    science: {
      title: 'Science computing · small jobs stay local, big ones are sliced to the cloud',
      tag: 'CPU',
      desc: 'Simulations, parameter sweeps, and batch processing go in as a Python script plus a parameter grid — agents in a Thread can submit them too. If the local PC can finish within about 10 minutes, the job stays there. Bigger jobs are sliced by each node’s throughput across university servers or cloud nodes; with no node online, an Intel cloud host is started within today’s budget and destroyed when done. Data marked local-only is only ever computed on the member’s own PC.',
      meta: 'Grids up to 5,000 points · up to 8 slices · cloud host ready in about 2 min (measured) · decisions log reason, estimated time and cost',
    },
    dash: {
      title: 'Scheduling dashboard',
      desc: 'Every call is logged: which machine, why, how long, and whether it fell back — rolled up into the local share, the cloud cost saved, and the fallback count.',
      stats: [
        { label: 'Handled locally', value: '82%', sub: '11 calls' },
        { label: 'Local speed', value: '24.4 tok/s', sub: 'Qwen3-4B · Arc GPU' },
        { label: 'Cloud fallbacks', value: '0', sub: 'Same 11 calls' },
        { label: 'Cloud cost saved', value: '$0.0072', sub: '1,875 local tokens' },
      ],
      benchTitle: 'Local vs cloud · CPU benchmark (reference machine = 1)',
      benchCols: ['Multi-thread', 'Single-core'],
      bench: [
        { name: 'Local Core Ultra 9 (4 cores)', multi: 1.1, single: 1.0 },
        { name: 'Cloud host, 4 vCPU', multi: 1.22, single: 0.39 },
      ],
      caption:
        'Figures come from recorded test runs. The benchmark covers matmul, FFT, a linear solve, and single-core Monte Carlo.',
    },
    pdf: {
      title: 'Layout-preserving PDF translation',
      desc: 'Click Translate PDF in the Library to translate a whole paper while keeping its layout — equations, figures, and typesetting intact. Download bilingual or translation-only. The local model goes first; if it fails, the cloud redoes the whole paper.',
      alt: 'Thinkloft PDF translation: a bilingual Attention Is All You Need, translated by the local model',
      caption:
        'Built on PDFMathTranslate-next (pdf2zh-next). The same PDF is never translated twice.',
    },
    transcribe: {
      title: 'Meeting recordings · on-device NPU transcription',
      tag: 'Local only',
      desc: 'On an Intel Core Ultra PC, the browser hands group meeting recordings straight to the local gateway, and Whisper on the NPU turns them into text. The audio never touches Thinkloft’s servers, and there is no cloud fallback. The local model can then tidy the transcript into minutes and append it to the meeting report.',
      meta: 'whisper-large-v3-turbo · OpenVINO · Intel NPU · 66.6 s of audio in 2.9 s (measured)',
    },
    note: 'Flexible deployment: without a local model, Thinkloft runs fully cloud-only — that’s how the online demo at co.thinkloft.io works by default. Connect an Intel Core Ultra PC with the local model, or a university server, on the Compute page, and tasks start going to your own machines by the rules above.',
  },
  mobile: {
    eyebrow: 'Mobile',
    titleA: 'Advisors on the go, ',
    titleB: 'LGTM in one tap',
    desc: 'Research doesn’t only move at the desk. On mobile, Thinkloft gathers everything that needs you — one glance, one tap, and progress never stalls on your end.',
    points: [
      {
        title: 'No app to install',
        desc: 'Open it in your phone’s browser for a mobile-tuned interface. Add it to your home screen and it feels just like an app.',
      },
      {
        title: 'One Inbox for everything',
        desc: 'Changes awaiting your Review, decision cards awaiting your call, and @mentions all land in one place. Nothing slips through.',
      },
      {
        title: 'Reply, review, and decide on your phone',
        desc: 'LGTM right after reading the changes, or leave a comment for the agent to revise — handled before you reach the meeting.',
      },
    ],
    phoneMeta: 'Review · Comparison report v3',
    phoneTitle: 'Writing agent proposed 4 changes',
    phoneSeen: 'Zhou reviewed · waiting on you',
    diff: [
      '## 3. Results',
      'Accuracy improved significantly.',
      'Macro F1 up 2.4% (5 random seeds).',
      'Ablation run logs: see Research Space.',
      'Table 2 · Configuration comparison',
    ],
    comment: ': Put the seed count in the table note. Everything else looks good.',
    approved: 'Approved',
    tabs: ['Hub', 'Threads', 'Inbox', 'Review', 'More'],
  },
  selfhost: {
    eyebrow: 'Self-hosted',
    titleA: 'Runs on ',
    titleB: 'your own servers',
    desc: 'Thinkloft is a tool your lab controls: data, models, and permissions are all your call.',
    cards: [
      {
        title: 'Your data stays in the lab',
        desc: 'Messages, docs, and research records live in your own database — never routed through a third party.',
      },
      {
        title: 'One-command Docker Compose',
        desc: 'One server, one command, and you’re running. Upgrades are just a pull and a restart.',
      },
      {
        title: 'Bring your own models',
        desc: 'Any OpenAI-compatible API, DeepSeek, and more. Choose the model and reasoning effort per task.',
      },
      {
        title: 'Roles & permissions',
        desc: 'Owner, Advisor, Member, Guest — clear lines on who can view, who can edit, and who makes the call.',
      },
    ],
    rolesCode: 'Owner · Advisor · Member · Guest',
    shots: [
      { caption: 'Live docs', path: 'Docs / Comparison report' },
      { caption: 'Thread progress', path: 'Threads / Literature review' },
      { caption: 'Review', path: 'Review / Report v3' },
      { caption: 'Library', path: 'Library' },
    ],
    shotAlt: 'Thinkloft product screenshot: {c}',
    realTitle: 'The real product',
    realDesc: 'Every screenshot below is the shipping product — no concept art.',
  },
  results: {
    eyebrow: 'Real results',
    titleA: 'One instruction, ',
    titleB: 'a real result',
    desc: 'Result cards research groups published in Thinkloft. The instruction, figure, caption and run details all come from the project itself, with files pinned at publish time and checksummed.',
    figure: 'Fig. {n} | ',
    open: 'View result',
    checked: 'Checked by members',
    from: 'Project · {name}',
    alt: 'Main figure for {title}',
  },
  pricing: {
    eyebrow: 'Pricing',
    titleA: 'Start free, ',
    titleB: 'then choose your way',
    desc: 'Sign up online and get free credits to try it. Want full control? Self-host the open-source version. Need more credits? Top up as you go — no subscription.',
    free: {
      name: 'Free',
      tag: 'Online',
      amount: '14,000',
      unit: 'credits',
      note: 'For every new user on sign-up — about ¥100 (1 credit = US$0.001). Try it without paying.',
      points: [
        'Default model: DeepSeek, direct',
        'Plus 6 models via OpenRouter',
        'Billed per call, in credits',
      ],
      modelsLabel: 'OpenRouter models',
      cta: 'Sign up free',
    },
    selfhost: {
      name: 'Self-host',
      tag: 'Open source',
      amount: 'Free',
      note: 'Open source under Apache-2.0, running on your own server.',
      points: [
        'Bring your own model API key — no credits deducted',
        'A project’s own configured provider isn’t charged either',
        'Your data stays on your own server',
      ],
      cta: 'View on GitHub',
    },
    credits: {
      name: 'Credits',
      tag: 'No subscription',
      amount: 'Pay as you go',
      note: 'Top up only what you need. No subscription.',
      packsLabel: 'Packs',
      packs: [
        ['$5', '5,000'],
        ['$10', '10,500'],
        ['$30', '33,000'],
      ],
      unitShort: 'credits',
      points: [
        'Each project has a team wallet any member can top up',
        'Owners and Advisors can set monthly limits per member',
        'Calls charge the team wallet first, then personal credits',
      ],
      cta: 'Open Thinkloft',
    },
  },
  faq: {
    eyebrow: 'FAQ',
    titleA: 'What people ',
    titleB: 'ask first',
    desc: 'How Thinkloft differs from the AI tools you already use, who it suits, where data lives, and how pricing works.',
    more: 'Full answers and comparisons',
    items: [
      {
        q: 'How is it different from ChatGPT or the DeepSeek web app?',
        a: "Those are one person talking to one assistant; Thinkloft is a workbench shared by a lab. Post one request and the Coordinator splits it into threads that several agents run in parallel. Results land in the lab's shared docs, sheets, LaTeX and library, no copy-paste. Agent edits arrive as change proposals that teammates accept one by one, and every change can be rolled back.",
      },
      {
        q: 'How is it different from Codex or Claude Code?',
        a: 'Coding agents change code repositories, one developer per session. Thinkloft covers the research workflow: search papers, read them with page citations, analyze in a Notebook, write papers and meeting reports, with the whole lab following progress in one project. Use both: plug your own Claude Code or Codex into a project with an API token or MCP.',
      },
      {
        q: 'How is it different from NotebookLM or Elicit?',
        a: "Literature tools stop at understanding papers. Thinkloft's library is shared by the lab, answers cite the exact page and paragraph, and whole PDFs translate with the layout kept. Insert citations straight into the lab's LaTeX paper, then let agents compare work, design experiments and draft the review.",
      },
      {
        q: 'How is it different from Lark (Feishu) or Notion AI?',
        a: 'Those are general team suites with AI as a writing assistant in the editor. Thinkloft is built for research: agents push the project forward like teammates, with LaTeX compilation, a cited paper library, Notebooks and group meeting reports. Keep Lark if you use it; Thinkloft can post project activity to Lark, WeCom and DingTalk groups.',
      },
      {
        q: 'Which fields does it suit?',
        a: 'Any field that reads papers, analyzes data and writes. The Skills library holds 220 research Skills in 10 categories, including seven research-method workflows covering computation, experiments, surveys, qualitative work, archival research and theory; Notebooks come with seven field-specific compute environments. Limits up front: extra packages install from PyPI only and there is no GPU, and hosted agents only OCR images.',
      },
      {
        q: 'Where is data stored? Can we run it on our own server?',
        a: "The hosted version stores data on Thinkloft's servers. For full control, deploy the open-source edition (Apache-2.0) to your lab's or university's server with Docker Compose: the database is yours and any OpenAI-compatible model works. Personal sessions are visible only to you, and team discussion never enters an agent's context.",
      },
      {
        q: 'How does pricing work?',
        a: 'Credits by usage, no subscription. 14000 credits on sign-up, top-ups of $5 / $10 / $30. Each project has a team wallet; owners and advisors can set monthly caps per member, and team credits are used before personal ones. Running code in a Notebook is free; self-hosting bypasses Thinkloft billing entirely.',
      },
    ],
  },
  cta: {
    aria: 'Get started',
    secondary: 'See how it works first',
    note: 'co.thinkloft.io · Self-hostable · Your data stays with your lab',
    titleA: 'Bring your project ',
    titleB: 'into Thinkloft today',
    desc: 'Create a project, invite your advisor and labmates, and hand your first request to the Coordinator. You’ll watch the rest unfold in Threads.',
  },
  footer: {
    topAria: 'Back to top',
    navAria: 'Footer navigation',
    links: [
      'How it works',
      'Features',
      'More capabilities',
      'Compute',
      'Agents',
      'Mobile',
      'Self-hosting',
      'Pricing',
      'FAQ',
    ],
    copyright: '© {y} Thinkloft',
  },
};

export const DICTS: Record<Lang, Dict> = { zh, en };

/** 语言切换按钮上显示的目标语言（自称）。中文模式显示 EN；英文模式显示「中」，这是英文模式下唯一刻意保留的汉字。 */
export const LANG_SWITCH_LABEL: Record<Lang, string> = { zh: 'EN', en: '中' };

function isLang(v: unknown): v is Lang {
  return v === 'zh' || v === 'en';
}

export function detectLang(): Lang {
  if (typeof window === 'undefined') return 'zh';
  try {
    const q = new URLSearchParams(window.location.search).get('lang');
    if (isLang(q)) return q;
  } catch {
    // ignore
  }
  try {
    const s = localStorage.getItem(LANG_KEY);
    if (isLang(s)) return s;
  } catch {
    // 隐私模式等不可读
  }
  return 'zh';
}

function applyDocumentMeta(d: Dict) {
  document.documentElement.lang = d.meta.htmlLang;
  document.title = d.meta.title;
  const set = (sel: string, v: string) => document.querySelector(sel)?.setAttribute('content', v);
  set('meta[name="description"]', d.meta.description);
  set('meta[property="og:title"]', d.meta.title);
  set('meta[property="og:description"]', d.meta.description);
}

interface LangCtx {
  lang: Lang;
  t: Dict;
  setLang: (l: Lang) => void;
}

const Ctx = createContext<LangCtx>({ lang: 'zh', t: zh, setLang: () => {} });

export function LangProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? detectLang());

  useEffect(() => {
    applyDocumentMeta(DICTS[lang]);
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      // 不可写时只在本次会话生效
    }
    // 用户主动切换后去掉 ?lang=，避免刷新又被 URL 覆盖
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('lang')) {
        url.searchParams.delete('lang');
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo(() => ({ lang, t: DICTS[lang], setLang }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang() {
  return useContext(Ctx);
}

/** 简单占位替换：fmt('{a} agent', { a: 'Research' }) */
export function fmt(s: string, vars: Record<string, string>) {
  return s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}
