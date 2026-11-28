import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type Lang = 'zh' | 'en';

/** 站点外壳文案（正文在 content/<lang>/ 里）。语言选择与平台、落地页共用 localStorage 'srh-lang'。 */
const STRINGS = {
  zh: {
    brand: '研协',
    backToSite: '回到研协首页',
    docs: '使用说明',
    sections: {
      guide: '功能帮助',
      learn: '教程',
      compare: '对比',
      engineering: '工程细节',
      faq: '常见问题',
      changelog: '更新日志',
    },
    sectionDesc: {
      guide: '每个功能在哪、怎么用、会看到什么，按步骤写清楚。',
      learn:
        '用研协完成一件具体的科研任务：文献综述、组会汇报、合写论文、统计分析，一步一步做到交付。',
      compare:
        '研协和 ChatGPT、NotebookLM、飞书 / Notion、Codex 这类工具各适合什么场景，价格和边界，附公开资料来源。',
      engineering: '协调者编排、上下文压缩、模型路由、实时一致性、混合 AI 的实现细节与取舍。',
      faq: '登录、积分、agent 停下、编译失败、断线……按现象查原因和办法。',
      changelog: '平台每次上线的改动，发布后这里实时出现。',
    },
    search: '搜索文档',
    searchHint: '搜索功能、按钮名、报错或工程概念',
    searchEmpty: '没有找到相关内容，换个说法试试（比如模块名、按钮上的字）。',
    searchResults: (n: number) => `${n} 条结果`,
    searchNav: '↑ ↓ 选择 · Enter 打开 · Esc 关闭',
    openApp: '打开研协',
    toLight: '切换到亮色',
    toDark: '切换到暗色',
    langSwitch: 'EN',
    langAria: 'Switch to English',
    menu: '目录',
    close: '关闭',
    onThisPage: '本页目录',
    updated: (d: string) => `最近按代码核对：${d}`,
    readTime: (m: number) => `约 ${m} 分钟读完`,
    prev: '上一篇',
    next: '下一篇',
    helpful: '这一页没解决你的问题？',
    feedbackCta: '在研协反馈中心提问',
    fallbackNotice: '这一页还没有英文版，下面显示的是中文原文。',
    notFound: '没有这一页',
    notFoundDesc: '链接可能已经变了。可以用搜索找一找，或回到首页。',
    backHome: '回到首页',
    copy: '复制',
    copied: '已复制',
    heroTitle: '研协使用说明',
    metaDescription:
      '研协（Thinkloft）使用说明：多人协同科研 AI 平台的功能帮助、实操教程、与 ChatGPT / NotebookLM / 飞书 / Codex 的对比、工程细节、常见问题与实时更新日志。',
    heroLead:
      '从第一次提需求，到协调者如何拆活、上下文如何压缩、模型如何选择，这里都写清楚了。遇到问题先搜一搜，大多数答案都在这里。',
    popular: '常用',
    popularLinks: [
      ['五分钟上手', '/guide/quickstart'],
      ['协调者怎么派活', '/guide/coordinator'],
      ['上下文压缩', '/engineering/compaction'],
      ['积分怎么扣', '/guide/billing'],
      ['和 ChatGPT 有什么区别', '/faq/positioning'],
      ['agent 停下了', '/faq/troubleshooting'],
    ] as [string, string][],
    pages: (n: number) => `${n} 篇`,
    browse: '浏览全部',
    readingPath: '工程设计导读',
    readingLead: '从整体架构读起，再到一轮 turn、协调者派活和上下文，每篇都对应到具体代码。',
    liveChangelog: '实时更新日志',
    live: '实时',
    polling: '定时刷新',
    connecting: '连接中',
    viewAll: '查看全部',
    changelogTitle: '更新日志',
    changelogLead:
      '这里直接读取平台反馈中心发布的更新日志，管理员一发布就会实时出现在这一页，不用刷新。只记录真实上线的改动。',
    tagAll: '全部',
    tags: { feature: '新功能', improve: '改进', fix: '修复' } as Record<string, string>,
    justNow: '刚刚发布',
    changelogEmpty: '还没有发布的更新。',
    changelogError: '暂时连不上平台，稍后会自动重试。',
    retry: '重试',
    liveHint: '已连上实时推送：新发布的更新会自动出现。',
    pollHint: '实时推送不可用，每分钟自动刷新一次。',
    subscribeHint: '登录研协后，反馈中心的「更新日志」也能看到，并会在你反馈的问题上线时通知你。',
    footer: '研协 · 面向科研团队的多人协同 AI Agent 平台',
    diagram: {
      play: '播放',
      pause: '暂停',
      prev: '上一步',
      next: '下一步',
      replay: '重新播放',
      step: (i: number, n: number) => `第 ${i} / ${n} 步`,
    },
    skip: '跳到正文',
    progress: '阅读进度',
  },
  en: {
    brand: 'Thinkloft',
    backToSite: 'Back to Thinkloft home',
    docs: 'Docs',
    sections: {
      guide: 'Guide',
      learn: 'Tutorials',
      compare: 'Compare',
      engineering: 'Engineering',
      faq: 'FAQ',
      changelog: 'Changelog',
    },
    sectionDesc: {
      guide: 'Where every feature lives, how to use it step by step, and what you will see.',
      learn:
        'Finish one concrete research task with Thinkloft — a cited literature review, a group meeting report, a co-written paper, a statistical analysis — step by step.',
      compare:
        'Where Thinkloft fits next to ChatGPT, NotebookLM, Lark / Notion and Codex: who should start with which, pricing and limits, with public sources.',
      engineering:
        'Coordinator orchestration, context compaction, model routing, realtime consistency and hybrid AI — mechanisms and trade-offs.',
      faq: 'Sign-in, credits, a stopped agent, failed builds, disconnects — look up causes and fixes by symptom.',
      changelog: 'Every release of the platform, appearing here the moment it is published.',
    },
    search: 'Search docs',
    searchHint: 'Search features, button labels, errors or engineering concepts',
    searchEmpty: 'Nothing found. Try other words, such as a module name or a button label.',
    searchResults: (n: number) => `${n} result${n === 1 ? '' : 's'}`,
    searchNav: '↑ ↓ select · Enter open · Esc close',
    openApp: 'Open Thinkloft',
    toLight: 'Switch to light',
    toDark: 'Switch to dark',
    langSwitch: '中文',
    langAria: '切换到中文',
    menu: 'Menu',
    close: 'Close',
    onThisPage: 'On this page',
    updated: (d: string) => `Last checked against the code: ${d}`,
    readTime: (m: number) => `${m} min read`,
    prev: 'Previous',
    next: 'Next',
    helpful: 'Still stuck?',
    feedbackCta: 'Ask in the Thinkloft feedback center',
    fallbackNotice: 'This page has no English version yet; the Chinese original is shown below.',
    notFound: 'Page not found',
    notFoundDesc: 'The link may have changed. Try searching, or go back home.',
    backHome: 'Back home',
    copy: 'Copy',
    copied: 'Copied',
    heroTitle: 'Thinkloft documentation',
    metaDescription:
      'Thinkloft docs: guides, hands-on tutorials, comparisons with ChatGPT, NotebookLM, Lark / Notion and Codex, engineering notes, FAQ and a live changelog for the multiplayer research AI platform.',
    heroLead:
      'From your first request to how the Coordinator splits work, how context is compacted and how models are chosen — it is all written down here. Search first; most answers are already on these pages.',
    popular: 'Popular',
    popularLinks: [
      ['Quickstart', '/guide/quickstart'],
      ['How the Coordinator dispatches', '/guide/coordinator'],
      ['Context compaction', '/engineering/compaction'],
      ['How credits are charged', '/guide/billing'],
      ['How is it different from ChatGPT', '/faq/positioning'],
      ['An agent stopped', '/faq/troubleshooting'],
    ] as [string, string][],
    pages: (n: number) => `${n} pages`,
    browse: 'Browse all',
    readingPath: 'Engineering walkthrough',
    readingLead:
      'Start with the overall architecture, then a turn, coordinator dispatch and context. Every page points to the actual code.',
    liveChangelog: 'Live changelog',
    live: 'Live',
    polling: 'Polling',
    connecting: 'Connecting',
    viewAll: 'View all',
    changelogTitle: 'Changelog',
    changelogLead:
      'This page reads the changelog published in the platform feedback center. Entries appear here in real time as soon as an admin publishes them. Only changes that actually shipped are listed.',
    tagAll: 'All',
    tags: { feature: 'New', improve: 'Improved', fix: 'Fixed' } as Record<string, string>,
    justNow: 'Just published',
    changelogEmpty: 'No published updates yet.',
    changelogError: 'Cannot reach the platform right now; retrying automatically.',
    retry: 'Retry',
    liveHint: 'Connected to live updates: new releases appear automatically.',
    pollHint: 'Live updates are unavailable; refreshing every minute.',
    subscribeHint:
      'Signed-in users also see this in Feedback → Changelog, and get notified when an issue they reported ships.',
    footer: 'Thinkloft · the multiplayer AI agent platform for research teams',
    diagram: {
      play: 'Play',
      pause: 'Pause',
      prev: 'Previous step',
      next: 'Next step',
      replay: 'Replay',
      step: (i: number, n: number) => `Step ${i} of ${n}`,
    },
    skip: 'Skip to content',
    progress: 'Reading progress',
  },
};

export type Strings = (typeof STRINGS)['zh'];

export function detectLang(): Lang {
  try {
    const q = new URLSearchParams(window.location.search).get('lang');
    if (q === 'zh' || q === 'en') return q;
    const s = window.localStorage.getItem('srh-lang');
    if (s === 'zh' || s === 'en') return s;
  } catch {
    // 隐私模式等读不到时用默认
  }
  return 'zh';
}

interface LangCtx {
  lang: Lang;
  t: Strings;
  setLang: (l: Lang) => void;
}

const Ctx = createContext<LangCtx>({ lang: 'zh', t: STRINGS.zh, setLang: () => {} });

export function LangProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? detectLang());
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    document.documentElement.lang = l === 'en' ? 'en' : 'zh-CN';
    try {
      window.localStorage.setItem('srh-lang', l);
    } catch {
      // 不可写时只在本次生效
    }
    // 地址栏里的 ?lang= 会覆盖选择，切换后去掉
    const url = new URL(window.location.href);
    if (url.searchParams.has('lang')) {
      url.searchParams.delete('lang');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);
  const value = useMemo(() => ({ lang, t: STRINGS[lang] as Strings, setLang }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang(): LangCtx {
  return useContext(Ctx);
}
