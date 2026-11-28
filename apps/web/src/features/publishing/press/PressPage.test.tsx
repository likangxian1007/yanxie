import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmbeddedPressPage, PressPage } from '../PressPage';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

function open(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/press/:venue?/:article?', element: <PressPage /> },
      { path: '/p/:projectId/press/:venue?/:article?', element: <EmbeddedPressPage /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('公开刊会', () => {
  it('课题里打开时从顶部看起，不沿用上一页的滚动位置', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([])),
    );
    const scroller = document.createElement('div');
    scroller.id = 'app-scroll';
    document.body.append(scroller);
    scroller.scrollTop = 500;
    expect(scroller.scrollTop).toBe(500);
    open('/p/prj_a/press?lang=zh');
    expect(scroller.scrollTop).toBe(0);
    scroller.remove();
  });

  it('课题里打开时不带独立站点的品牌条，站内链接留在课题里', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([])),
    );
    open('/p/prj_a/press?lang=zh');
    expect(screen.queryByRole('link', { name: '跳到正文' })).toBeNull();
    expect(screen.queryByRole('link', { name: '全部刊会' })).toBeNull();
    expect(screen.getByRole('link', { name: '我的稿件' })).toHaveAttribute(
      'href',
      '/p/prj_a/publishing/all',
    );
    fireEvent.click(screen.getByRole('link', { name: '隔墙有声' }));
    expect(screen.getByRole('link', { name: '全部刊会' })).toHaveAttribute(
      'href',
      '/p/prj_a/press?lang=zh',
    );
    for (const link of screen.getAllByRole('link')) {
      const href = link.getAttribute('href') ?? '';
      if (/^\/(press|submit|publishing)\b/u.test(href)) throw new Error('跳出课题：' + href);
    }
  });

  it('目录展示专题、稿型和开放窗口，并能按双语专题检索', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T15:00:00Z'));
    open('/press?lang=zh');
    expect(screen.getByRole('heading', { name: '期刊与会议' })).toBeVisible();
    expect(screen.getByRole('link', { name: '我的稿件' })).toHaveAttribute('href', '/publishing');
    const row = (title: string) => within(screen.getByRole('link', { name: title }).closest('li')!);
    expect(row('隔墙有声').getByText(/楼板另一侧/)).toBeVisible();
    expect(row('隔墙有声').getByText('现场实测')).toBeVisible();
    expect(row('有卷为凭').getByText(/档案辑录.*文本考订/)).toBeVisible();
    expect(row('Token Gesture').getByText('开放轮次 · TG-2026-11')).toBeVisible();
    expect(row('街谈巷史').getByText('开放届次 · SH-2026-11')).toBeVisible();
    expect(row('街谈巷史').getByText(/2026年11月26日/)).toHaveAttribute(
      'datetime',
      '2026-11-25T16:00:00.000Z',
    );
    const search = screen.getByRole('searchbox', { name: '检索期刊与会议' });
    fireEvent.change(search, { target: { value: 'what survived the delay' } });
    expect(screen.getByRole('link', { name: 'Subject to Recall' })).toBeVisible();
    expect(screen.queryByRole('link', { name: '隔墙有声' })).toBeNull();
    fireEvent.change(search, { target: { value: '账簿边角' } });
    expect(screen.getByRole('link', { name: '有卷为凭' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Subject to Recall' })).toBeNull();
  });

  it('投稿窗口关闭后显示两会的下轮开放日期', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    open('/press?lang=en');
    expect(screen.getByRole('heading', { name: 'Journals and Conferences' })).toBeVisible();
    expect(screen.getByText('Next review round · TG-2026-12')).toBeVisible();
    expect(screen.getByText('Next meeting cycle · SH-2026-12')).toBeVisible();
    expect(screen.getAllByText('Dec 1, 2026')).toHaveLength(2);
  });

  it('目录列出六家刊会，并只向选中的官网和作者入口传递来源意向', async () => {
    const fetcher = vi.fn(async () => json([]));
    vi.stubGlobal('fetch', fetcher);
    open('/press?projectId=prj_source&docId=doc_source');
    for (const name of [
      '隔墙有声',
      '有卷为凭',
      'Subject to Recall',
      'The Spare Comma',
      'Token Gesture',
      '街谈巷史',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeVisible();
    }
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: 'Subject to Recall' }));
    expect(await screen.findByRole('heading', { name: 'What Survived the Delay?' })).toBeVisible();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Publication navigation' })).getByRole('link', {
        name: 'Author guidelines',
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Registered Report' })).toBeVisible();
    const direct = screen.getAllByRole('link', { name: 'Submit manuscript' });
    const assigned = direct.find((link) =>
      link.getAttribute('href')?.includes('registered-report'),
    );
    expect(assigned).toBeDefined();
    const target = new URL(assigned!.getAttribute('href')!, 'https://example.test');
    expect(target.pathname).toBe('/submit/subject-to-recall/new');
    expect(target.searchParams.get('projectId')).toBe('prj_source');
    expect(target.searchParams.get('docId')).toBe('doc_source');
    const template = screen.getAllByRole('link', { name: 'Word template' });
    expect(template[1]).toHaveAttribute(
      'href',
      '/api/v1/publishing/venues/subject-to-recall/template?track=registered-report',
    );
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      expect.stringMatching(/\/press\/subject-to-recall$/),
    );
    expect(fetcher.mock.calls.every(([url]: unknown[]) => !String(url).includes('source'))).toBe(
      true,
    );
  });

  it('期刊按真实期次打开目录，检索结果可分享和清除', async () => {
    const base = {
      venue: 'wall-acoustics',
      methods: ['observational'],
      presentation: 'article',
      authors: [{ name: '林原' }],
    };
    const recent = {
      ...base,
      id: 'nov',
      title: '三处楼梯的夜间读数',
      abstract: '仅报告观测窗口内的三个读数。',
      issue: '2026 · 11',
      publishedAt: '2026-11-07',
    };
    const older = {
      ...base,
      id: 'oct',
      title: '十月巡测',
      abstract: '同一楼层的复测。',
      issue: '2026 · 10',
      publishedAt: '2026-10-08',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([recent, older])),
    );
    const router = open('/press/wall-acoustics');
    expect(await screen.findByRole('link', { name: recent.title })).toBeVisible();
    expect(screen.queryByRole('link', { name: older.title })).toBeNull();
    fireEvent.click(screen.getByText('摘要', { selector: 'summary' }));
    expect(screen.getByText(recent.abstract)).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: '2026 年第 10 期' }));
    expect(await screen.findByRole('link', { name: older.title })).toBeVisible();
    expect(new URLSearchParams(router.state.location.search).get('issue')).toBe('2026 · 10');
    const issue = screen.getByRole('combobox', { name: '期次或届次' });
    fireEvent.change(issue, { target: { value: '' } });
    const search = screen.getByRole('searchbox', { name: '检索作品' });
    fireEvent.change(search, { target: { value: '楼梯' } });
    expect(await screen.findByRole('link', { name: recent.title })).toBeVisible();
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('楼梯');
    expect(screen.queryByRole('link', { name: older.title })).toBeNull();
    fireEvent.change(search, { target: { value: '' } });
    expect(await screen.findByRole('link', { name: older.title })).toBeVisible();
  });

  it('Token Gesture 分别进入全文评审与已评审版本承诺，并展示实际批次日程', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T15:00:00Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([])),
    );
    open('/press/token-gesture');
    expect(screen.getByRole('link', { name: 'Submit a paper for review' })).toHaveAttribute(
      'href',
      '/submit/token-gesture?lang=en',
    );
    expect(screen.getByRole('link', { name: 'Commit a reviewed paper' })).toHaveAttribute(
      'href',
      '/submit/token-gesture/commit?lang=en',
    );
    expect(screen.getByText('Commitment deadline')).toBeVisible();
    expect(screen.getByText('Anywhere on Earth (UTC−12)')).toBeVisible();
    expect(await screen.findByText('Proceedings have not been published.')).toBeVisible();
  });

  it('街谈巷史的提案入口分开，公开议程与海报展仅使用实际刊出的条目', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T15:00:00Z'));
    const record = {
      issue: 'SH-2026-11',
      publishedAt: '2026-11-19',
      authors: [],
      abstract: '议程简介',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json([
          {
            ...record,
            id: 't1',
            title: '航线档案口述报告',
            presentation: 'talk',
            program: {
              batchId: 'SH-2026-11',
              sessionTitle: '航线档案口述报告',
              meetingAt: '2026-12-04T16:00:00.000Z',
              timeZone: 'Asia/Shanghai (UTC+08:00)',
              chair: '方静',
              presentations: [{ title: '从码头到街道', presenters: ['林原'] }],
            },
          },
          { ...record, id: 'p1', title: '边界图录海报', presentation: 'poster', hasPoster: true },
        ]),
      ),
    );
    open('/press/street-history');
    expect(screen.getByRole('link', { name: '提交专题' })).toHaveAttribute(
      'href',
      '/submit/street-history/new?lang=zh&type=session',
    );
    expect(screen.getByRole('link', { name: '提交个人海报' })).toHaveAttribute(
      'href',
      '/submit/street-history/new?lang=zh&type=poster',
    );
    const nav = within(screen.getByRole('navigation', { name: '刊会导航' }));
    fireEvent.click(nav.getByRole('link', { name: '会议日程' }));
    expect(await screen.findByText('从码头到街道')).toBeVisible();
    expect(screen.getByText('主持 · 方静')).toBeVisible();
    fireEvent.click(nav.getByRole('link', { name: '海报展' }));
    expect(await screen.findByRole('link', { name: '边界图录海报' })).toHaveAttribute(
      'href',
      '/press/street-history/p1?lang=zh#poster',
    );
    expect(screen.queryByRole('link', { name: '航线档案口述报告' })).toBeNull();
  });

  it('跨月后打开同一届链接，保留原日程、导航和来源；新稿入口只指向当前轮', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T15:00:00Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([])),
    );
    const router = open('/press?projectId=prj_source&docId=doc_source');
    const pinned = screen.getByRole('link', { name: 'Token Gesture' }).getAttribute('href')!;
    expect(pinned).toContain('edition=TG-2026-11');
    vi.setSystemTime(new Date('2026-12-20T15:00:00Z'));
    await act(async () => router.navigate(pinned));
    const deadline = screen.getByText('Paper deadline').parentElement?.querySelector('time');
    expect(deadline).toHaveAttribute('datetime', '2026-11-26T12:00:00.000Z');
    expect(screen.getByText('Submissions for this edition have closed.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Submit a paper for review' })).toBeNull();
    const permalink = screen.getByRole('link', { name: 'Edition permalink' }).getAttribute('href')!;
    expect(permalink).toContain('edition=TG-2026-11');
    expect(permalink).not.toContain('doc_source');
    const nav = within(screen.getByRole('navigation', { name: 'Publication navigation' }));
    expect(nav.getByRole('link', { name: 'Program' })).toHaveAttribute(
      'href',
      expect.stringContaining('edition=TG-2026-11'),
    );
    const openNow = screen.getByRole('link', { name: 'View the current submission edition' });
    expect(openNow).toHaveAttribute('href', expect.stringContaining('edition=TG-2026-12'));
    fireEvent.click(openNow);
    const submit = await screen.findByRole('link', { name: 'Submit a paper for review' });
    expect(submit).toHaveAttribute(
      'href',
      '/submit/token-gesture?projectId=prj_source&docId=doc_source&lang=en',
    );
  });

  it('不同届次的公开论文在当届论文集和议程中分别展示', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T15:00:00Z'));
    const records = [
      {
        id: 'published-oct',
        title: 'October paper',
        abstract: 'Published in October',
        venue: 'token-gesture',
        presentation: 'full-paper',
        issue: 'TG-2026-10',
        publishedAt: '2026-12-05T12:00:00Z',
        authors: [],
        methods: [],
        program: {
          batchId: 'TG-2026-10',
          meetingAt: '2026-12-05T12:00:00Z',
          timeZone: 'UTC−12 (AoE)',
        },
      },
      {
        id: 'published-nov',
        title: 'November paper',
        abstract: 'Published in November',
        venue: 'token-gesture',
        presentation: 'full-paper',
        issue: 'TG-2026-11',
        publishedAt: '2027-01-05T12:00:00Z',
        authors: [],
        methods: [],
        program: {
          batchId: 'TG-2026-11',
          meetingAt: '2027-01-05T12:00:00Z',
          timeZone: 'UTC−12 (AoE)',
        },
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(records)),
    );
    const router = open('/press/token-gesture?edition=TG-2026-10&view=contents');
    expect(await screen.findByRole('link', { name: 'October paper' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'November paper' })).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Edition' }), {
      target: { value: 'TG-2026-11' },
    });
    expect(await screen.findByRole('link', { name: 'November paper' })).toBeVisible();
    expect(new URLSearchParams(router.state.location.search).get('edition')).toBe('TG-2026-11');
    expect(screen.queryByRole('link', { name: 'October paper' })).toBeNull();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Publication navigation' })).getByRole('link', {
        name: 'Program',
      }),
    );
    expect(await screen.findByRole('link', { name: 'November paper' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'October paper' })).toBeNull();
  });

  it('旧作品保持原刊名、原地址与公开附件', async () => {
    const asset = { id: 'a'.repeat(64), name: 'article.pdf', bytes: 128 };
    const supplement = { ...asset, id: 'c'.repeat(64), name: 'appendix.pdf' };
    const a = {
      id: 'work',
      venue: 'field-and-folio',
      title: '档案阅读',
      abstract: '保存的摘要',
      body: '档案正文',
      methods: ['historical'],
      authors: [],
      references: [],
      poster: '',
      issue: '2026',
      presentation: 'article',
      publishedAt: '2026-11-19',
      mainFile: asset,
      supplements: [{ title: '公开附录', text: '供核对的材料', file: supplement }],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(a)),
    );
    open('/press/field-and-folio/work');
    const citation = await screen.findByRole('link', { name: '导出引文（RIS）' });
    const citationText = decodeURIComponent(citation.getAttribute('href')!);
    expect(citationText).toContain('T2  - 田野与故纸');
    expect(citationText).toContain('/press/field-and-folio/work');
    expect(citation).toHaveAttribute('download', 'FF.ris');
    expect(document.title).toBe('档案阅读 | 田野与故纸');
    expect(document.head.querySelector('meta[name="citation_pdf_url"]')).toHaveAttribute(
      'content',
      expect.stringContaining(asset.id),
    );
    for (const file of [asset, supplement]) {
      expect(screen.getByRole('link', { name: file.name })).toHaveAttribute(
        'href',
        '/api/v1/publishing/venues/field-and-folio/articles/work/assets/' + file.id,
      );
    }
  });
});
