import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublishingSubmission } from '@srh/shared';
import { ManuscriptsPage } from './ManuscriptsPage';
import { PublishingShell } from './PublishingShell';
import { SubmissionPage } from './SubmissionPage';
import { InvitationPage } from './InvitationPage';
import {
  VenueAuthorHomePage,
  VenueSubmissionPage,
  VenueManuscriptPage,
  VenueCommitPage,
} from './VenueAuthorPages';

const draft = {
  title: '档案阅读',
  abstract: '保存的摘要',
  body: '档案正文',
  methods: ['historical'] as const,
  language: 'zh' as const,
  references: [],
  supplements: [],
  poster: '',
};
function manuscript(): PublishingSubmission {
  return {
    id: 'paper',
    venue: 'field-and-folio',
    projectId: null,
    revision: 3,
    stage: 'draft',
    draft: { ...draft, methods: [...draft.methods] },
    authors: [
      {
        userId: 'u1',
        email: 'a@example.test',
        name: '作者甲',
        affiliations: [],
        roles: [],
        equalFirst: false,
        corresponding: true,
        contact: true,
        approved: true,
        proofApproved: false,
      },
    ],
    pendingAuthors: null,
    rosterApprovals: [],
    versions: [],
    reviews: [],
    letters: [],
    references: [],
    response: '',
    responses: [],
    dueAt: null,
    mode: 'direct',
    presentation: 'article',
    abstractRegistered: false,
  };
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
function open(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/submit/:venue', element: <VenueAuthorHomePage /> },
      { path: '/submit/:venue/new', element: <VenueSubmissionPage /> },
      { path: '/submit/:venue/manuscripts/:submissionId', element: <VenueManuscriptPage /> },
      { path: '/submit/:venue/intake/:submissionId', element: <VenueManuscriptPage /> },
      { path: '/submit/:venue/commit', element: <VenueCommitPage /> },
      { path: '/p/:projectId/publishing', element: <ManuscriptsPage /> },
      {
        path: '/publishing',
        element: <PublishingShell />,
        children: [
          { index: true, element: <ManuscriptsPage /> },
          { path: 'submissions/:id', element: <SubmissionPage /> },
          { path: 'invitations/:token', element: <InvitationPage /> },
        ],
      },
      { path: '/login', element: <p>登录页</p> },
    ],
    { initialEntries: [path] },
  );
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('历史稿件与稿件汇总', () => {
  it.each([
    ['limited-observations', false],
    ['nonobvious-conference', true],
  ] as const)('独立报告对作者可见，仅全文会议稿显示评分 (%s)', async (venue, scored) => {
    const s = manuscript();
    s.venue = venue;
    s.stage = 'accepted';
    s.reviews = [
      {
        seat: 'evidence',
        claim: '需区分材料与推论',
        score: 4,
        confidence: 3,
        reason: '已讨论不同解释',
        recommendation: 'minor',
        version: 1,
        findings: [],
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me')
          ? json({ user: { id: 'u1', email: 'a@example.test', name: '作者甲' }, projects: [] })
          : json(s),
      ),
    );
    open('/publishing/submissions/paper');
    fireEvent.click(await screen.findByRole('button', { name: /评审意见/ }));
    expect(await screen.findByText('需区分材料与推论')).toBeVisible();
    expect(Boolean(screen.queryByText(/评分 4/))).toBe(scored);
    fireEvent.click(screen.getByRole('button', { name: '题名与摘要' }));
    expect(Boolean(screen.queryByLabelText('英文摘要（最终校样必填）'))).toBe(
      venue === 'limited-observations',
    );
  });
  it('以保存的版本上传稿件原件，作者可从私有入口下载', async () => {
    const s = manuscript();
    const asset = { id: 'a'.repeat(64), name: 'archive.pdf', bytes: 132 };
    const submitted: URL[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'https://example.test');
      if (url.pathname.endsWith('/auth/me'))
        return json({ user: { id: 'u1', name: '作者甲', email: 'a@example.test' }, projects: [] });
      if (url.pathname.endsWith('/assets') && init?.method === 'POST') {
        submitted.push(url);
        expect((init.body as FormData).get('file')).toBeTruthy();
        return json({ ...s, revision: 4, draft: { ...s.draft, mainFile: asset } });
      }
      return json(s);
    });
    vi.stubGlobal('fetch', fetcher);
    open('/publishing/submissions/paper');
    fireEvent.click(await screen.findByRole('button', { name: '稿件与附件' }));
    const upload = await screen.findByLabelText(/稿件原件 · 单个文件不超过/);
    fireEvent.change(upload, { target: { files: [new File(['sample'], asset.name)] } });
    fireEvent.click(screen.getByRole('button', { name: '上传原件' }));
    expect(await screen.findByRole('link', { name: /archive.pdf/ })).toHaveAttribute(
      'href',
      '/api/v1/publishing/submissions/paper/assets/' + asset.id,
    );
    expect(submitted[0]?.searchParams.get('baseVersion')).toBe('3');
    expect(submitted[0]?.searchParams.get('slot')).toBe('main');
  });
  it('作者通过队列和稿号检索稿件，并打开相应稿档', async () => {
    const rows = [
      { id: 'FF-001', title: '田野记录', venue: 'field-and-folio', stage: 'draft', dueAt: null },
      {
        id: 'NOQ-002',
        title: '边界实验',
        venue: 'nonobvious-conference',
        stage: 'response',
        dueAt: null,
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me')
          ? json({ user: { id: 'u1', name: '作者甲' }, projects: [] })
          : json(rows),
      ),
    );
    open('/publishing');
    expect(await screen.findByRole('link', { name: /田野记录/ })).toHaveAttribute(
      'href',
      '/publishing/submissions/FF-001',
    );
    fireEvent.click(screen.getByRole('button', { name: /等待作者操作/ }));
    expect(screen.queryByRole('link', { name: /田野记录/ })).toBeNull();
    expect(screen.getByRole('link', { name: /边界实验/ })).toBeVisible();
    fireEvent.change(screen.getByRole('searchbox', { name: '查找稿件' }), {
      target: { value: '001' },
    });
    expect(screen.getByText('没有匹配的稿件')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /全部稿件/ }));
    expect(screen.getByRole('link', { name: /田野记录/ })).toBeVisible();
  });
  it('切换编辑信件时保留每封对应的收件人、稿号、签署机构与投递状态', async () => {
    const s = manuscript();
    s.stage = 'reviewing';
    s.manuscriptNumber = 'FF-2026-0148';
    s.letters = [
      {
        id: 'first',
        version: 1,
        subject: '收到稿件',
        body: '已收到登记资料。',
        createdAt: '2026-11-18',
        delivery: 'sent',
      },
      {
        id: 'second',
        version: 1,
        subject: '送交外审',
        body: '稿件已交评审。',
        createdAt: '2026-11-19',
        delivery: 'pending',
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me')
          ? json({ user: { id: 'u1', name: '作者甲' }, projects: [] })
          : json(s),
      ),
    );
    open('/publishing/submissions/paper');
    expect(await screen.findByRole('heading', { name: '送交外审' })).toBeVisible();
    expect(screen.getByText('邮件待发送')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: '信件' }), {
      target: { value: 'first' },
    });
    expect(screen.getByRole('heading', { name: '收到稿件' })).toBeVisible();
    expect(screen.getByText('FF-2026-0148 · v1')).toBeVisible();
    expect(screen.getByText('邮件已发送')).toBeVisible();
    expect(screen.getByRole('button', { name: '译文' })).toBeVisible();
  });
  it.each([
    ['?stage=proof', false],
    ['?queue=author', true],
  ])('作者待办链接 %s 只展示对应稿件', async (query, includeResponse) => {
    const rows = [
      {
        id: 'raw-private',
        manuscriptNumber: 'FF-2026-0002',
        title: '待签校样',
        venue: 'field-and-folio',
        stage: 'proof',
        dueAt: null,
      },
      {
        id: 'raw-private-b',
        manuscriptNumber: 'NOQ-2026-0003',
        title: '待回复论文',
        venue: 'nonobvious-conference',
        stage: 'response',
        dueAt: null,
      },
      {
        id: 'raw-draft',
        title: '准备中的初稿',
        venue: 'field-and-folio',
        stage: 'draft',
        dueAt: null,
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me')
          ? json({ user: { id: 'u1', name: '作者甲' }, projects: [] })
          : json(rows),
      ),
    );
    open('/publishing' + query);
    expect(await screen.findByRole('link', { name: /FF-2026-0002/ })).toHaveAttribute(
      'href',
      '/publishing/submissions/raw-private',
    );
    expect(screen.queryByText('raw-private')).toBeNull();
    expect(Boolean(screen.queryByRole('link', { name: /待回复论文/ }))).toBe(includeResponse);
    expect(screen.queryByRole('link', { name: /准备中的初稿/ })).toBeNull();
  });
  it('未登录打开合著邀请时保留原邀请路径', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: { code: 'unauthorized', message: '请登录' } }, 401)),
    );
    const router = open('/publishing/invitations/abc');
    expect(await screen.findByText('登录页')).toBeVisible();
    expect(new URLSearchParams(router.state.location.search).get('next')).toBe(
      '/publishing/invitations/abc',
    );
  });
  it('预检定位命中字段，版本冲突保留未提交的文字', async () => {
    const s = manuscript();
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/me'))
        return json({ user: { id: 'u1', email: 'a@example.test', name: '作者甲' }, projects: [] });
      if (url.endsWith('/preflight'))
        return json({
          issues: [{ field: 'abstract', level: 'error', message: '请补充摘要。' }],
          references: [],
        });
      if (url.endsWith('/draft') && init?.method === 'PUT')
        return json(
          { error: { code: 'version_conflict', message: '稿件已更新，请重新载入。' } },
          409,
        );
      return json(s);
    });
    vi.stubGlobal('fetch', fetcher);
    open('/publishing/submissions/paper');
    fireEvent.click(await screen.findByRole('button', { name: '投稿前检查' }));
    fireEvent.click(await screen.findByRole('button', { name: '运行稿件预检' }));
    fireEvent.click(await screen.findByRole('button', { name: '定位问题' }));
    expect(screen.getByLabelText('摘要')).toHaveFocus();
    fireEvent.change(screen.getByLabelText('摘要'), { target: { value: '正在修改的文本' } });
    fireEvent.click(screen.getByRole('button', { name: '稿件操作' }));
    expect(screen.getByRole('button', { name: '提交匿名稿' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '题名与摘要' }));
    fireEvent.click(screen.getByRole('button', { name: '保存稿件' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('稿件已更新');
    expect(screen.getByLabelText('摘要')).toHaveValue('正在修改的文本');
    const put = fetcher.mock.calls.find((c) => c[1]?.method === 'PUT');
    expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({
      baseVersion: 3,
      draft: { abstract: '正在修改的文本' },
    });
  });
  it('合著者能确认同一版校样，只向联系人展示公开按钮', async () => {
    const s = manuscript();
    s.stage = 'proof';
    s.authors.push({
      ...s.authors[0]!,
      userId: 'u2',
      contact: false,
      email: 'b@example.test',
      name: '作者乙',
    });
    s.versions = [
      { number: 4, kind: 'proof', createdAt: '2026-11-19', draft: s.draft, authors: s.authors },
    ];
    const actions: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/me'))
          return json({
            user: { id: 'u2', email: 'b@example.test', name: '作者乙' },
            projects: [],
          });
        if (url.endsWith('/actions')) {
          actions.push(JSON.parse(String(init?.body)));
          return json({
            ...s,
            revision: 4,
            authors: s.authors.map((a) => (a.userId === 'u2' ? { ...a, proofApproved: true } : a)),
          });
        }
        return json(s);
      }),
    );
    open('/publishing/submissions/paper');
    expect(await screen.findByRole('heading', { name: '最终校样 · v4' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '确认公开出版' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '确认这版校样' }));
    await waitFor(() => expect(actions).toEqual([{ baseVersion: 3, action: 'approve-proof' }]));
  });
});

function venueManuscript(venue: string, track: string): PublishingSubmission {
  const value = manuscript();
  value.venue = venue;
  value.draft.venueData = {
    track,
    fields: {},
    anonymity: venue === 'street-history' ? 'open' : 'double',
  };
  value.editorial = { contract: '2', comments: [], reviewUpdates: [], metaReviews: [] };
  return value;
}
const user = { id: 'u1', name: '作者甲', email: 'a@example.test' };

describe('个刊作者站', () => {
  it('登录返回同一刊会、稿型、私有来源和当前片段', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: { code: 'unauthorized', message: '请登录' } }, 401)),
    );
    const target = '/submit/archival-evidence/new?type=edition&projectId=p&docId=d#source';
    const router = open(target);
    expect(await screen.findByRole('link', { name: /有卷为凭/ })).toBeVisible();
    fireEvent.click(await screen.findByRole('link', { name: '登录后继续' }));
    expect(await screen.findByText('登录页')).toBeVisible();
    expect(new URLSearchParams(router.state.location.search).get('next')).toBe(target);
  });

  it('用课题文档作原稿前要明确确认，并随原稿一次提交卷宗资料', async () => {
    const saved = venueManuscript('archival-evidence', 'edition');
    saved.projectId = 'p';
    const writes: unknown[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'https://example.test');
      if (url.pathname.endsWith('/auth/me'))
        return json({ user, projects: [{ id: 'p', name: '城市课题', role: 'owner' }] });
      if (url.pathname.endsWith('/projects/p/docs'))
        return json([{ id: 'd', title: '馆藏抄录', archivedAt: null }]);
      if (url.pathname.endsWith('/venues/archival-evidence/intake') && init?.method === 'POST') {
        writes.push(JSON.parse(String(init.body)));
        return json(saved, 201);
      }
      return json(saved);
    });
    vi.stubGlobal('fetch', fetcher);
    const router = open('/submit/archival-evidence/new?type=edition&projectId=p&docId=d');
    expect(await screen.findByText(/城市课题 \/ 馆藏抄录/)).toBeVisible();
    expect(screen.getByRole('button', { name: '继续核对' })).toBeDisabled();
    expect(writes).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/馆藏、档号与卷页/), {
      target: { value: '南埠馆 NB-Q017，卷 2，17 正' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: '将此文档用作主稿原件' }));
    fireEvent.click(screen.getByRole('button', { name: '继续核对' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/submit/archival-evidence/intake/paper'),
    );
    expect(writes).toEqual([
      {
        track: 'edition',
        projectId: 'p',
        docId: 'd',
        starting: { fields: { archiveLocator: '南埠馆 NB-Q017，卷 2，17 正' } },
      },
    ]);
    fireEvent.click(await screen.findByRole('button', { name: '著录、调阅与异文' }));
    expect(screen.getByLabelText(/馆藏、档号与卷页/)).toBeVisible();
    expect(screen.getByLabelText(/辑录与转录原则/)).toBeVisible();
    expect(screen.queryByLabelText(/测点与现场条件/)).toBeNull();
  });

  it('隔墙带有原件及测点资料才继续核对，保存后打开记录能查到录入的测点', async () => {
    const saved = venueManuscript('wall-acoustics', 'measurement');
    let uploaded: string | undefined;
    let request: unknown;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/me')) return json({ user, projects: [] });
        if (url.endsWith('/venues/wall-acoustics/intake')) {
          const form = init?.body as FormData;
          uploaded = (form.get('file') as File).name;
          const received = JSON.parse(String(form.get('metadata')));
          request = received;
          saved.draft.venueData!.fields = received.starting.fields;
          saved.draft.title = received.title;
          return json(saved, 201);
        }
        return json(saved);
      }),
    );
    const router = open('/submit/wall-acoustics/new?type=measurement');
    const button = await screen.findByRole('button', { name: '继续核对' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: '实测稿题名' }), {
      target: { value: '晚间实测' },
    });
    fireEvent.change(screen.getByLabelText(/测点与现场条件/), {
      target: { value: 'W1 门厅，距墙 1.5 米' },
    });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/主稿原件/), {
      target: { files: [new File(['measurement'], 'original.docx')] },
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/submit/wall-acoustics/intake/paper'),
    );
    expect(uploaded).toBe('original.docx');
    expect(request).toEqual({
      title: '晚间实测',
      track: 'measurement',
      starting: { fields: { samplingLocations: 'W1 门厅，距墙 1.5 米' } },
    });
    fireEvent.click(await screen.findByRole('button', { name: '测量条件与校准' }));
    expect(screen.getByLabelText(/测点与现场条件/)).toHaveValue('W1 门厅，距墙 1.5 米');
    expect(screen.queryByRole('button', { name: '正文' })).toBeNull();
  });

  it('相同原稿的网络重试重用请求标识，编辑材料才更换', async () => {
    const attempts: string[] = [];
    const saved = venueManuscript('token-gesture', 'short');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/me')) return json({ user, projects: [] });
        if (url.endsWith('/venues/token-gesture/intake')) {
          attempts.push(new Headers(init?.headers).get('Idempotency-Key') ?? '');
          if (attempts.length < 3) throw new TypeError('temporarily offline');
        }
        return json(saved);
      }),
    );
    const router = open('/submit/token-gesture/new?type=short');
    const next = await screen.findByRole('button', { name: 'Continue to submission details' });
    fireEvent.change(screen.getByLabelText(/Original manuscript/), {
      target: { files: [new File(['original'], 'paper.pdf')] },
    });
    fireEvent.click(next);
    await waitFor(() => expect(attempts).toHaveLength(1));
    await waitFor(() => expect(next).toBeEnabled());
    fireEvent.click(next);
    await waitFor(() => expect(attempts).toHaveLength(2));
    await waitFor(() => expect(next).toBeEnabled());
    fireEvent.change(screen.getByRole('textbox', { name: 'Paper title' }), {
      target: { value: 'New title' },
    });
    fireEvent.click(next);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/submit/token-gesture/intake/paper'),
    );
    expect(attempts[0]).toMatch(/^[0-9a-f-]{36}$/u);
    expect(attempts[0]).toBe(attempts[1]);
    expect(attempts[2]).not.toBe(attempts[0]);
  });

  it('专题首投必须含提案材料，并在投稿详情保留拟议分报告', async () => {
    const saved = venueManuscript('street-history', 'session');
    let submitted: unknown;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/me')) return json({ user, projects: [] });
        if (url.endsWith('/venues/street-history/intake')) {
          const received = JSON.parse(String(init?.body));
          submitted = received;
          saved.draft.venueData!.program = received.starting.program;
          saved.draft.abstract = received.starting.abstract;
          return json(saved, 201);
        }
        return json(saved);
      }),
    );
    const router = open('/submit/street-history/new?type=session');
    const button = await screen.findByRole('button', { name: '继续核对' });
    const proposal =
      '对比旧街巷档案和访谈转写中两种渡口路线说明，邀请观众核对两份材料的时间与记述差异。';
    fireEvent.change(screen.getByRole('textbox', { name: /提案摘要（供委员会审阅/ }), {
      target: { value: proposal },
    });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: '报告题名' }), {
      target: { value: '档案里的渡口' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /报告摘要/ }), {
      target: { value: '报告讨论档号 09 两页对路线的不同记述。' },
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/submit/street-history/intake/paper'),
    );
    expect(submitted).toMatchObject({
      track: 'session',
      starting: {
        abstract: proposal,
        program: {
          presentations: [
            {
              title: '档案里的渡口',
              presenters: [],
              abstract: '报告讨论档号 09 两页对路线的不同记述。',
            },
          ],
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: '人员与分报告' }));
    expect(screen.getByRole('textbox', { name: '报告题名' })).toHaveValue('档案里的渡口');
  });

  it.each([
    ['session', '人员与分报告', '整场组织者', '个人海报展示者'],
    ['poster', '个人展示者', '个人海报展示者', '整场组织者'],
  ] as const)('街史 %s 使用对应的人员表', async (track, section, present, absent) => {
    const saved = venueManuscript('street-history', track);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me') ? json({ user, projects: [] }) : json(saved),
      ),
    );
    open('/submit/street-history/manuscripts/paper');
    fireEvent.click(await screen.findByRole('button', { name: section }));
    expect(screen.getByLabelText(present)).toBeVisible();
    expect(screen.queryByLabelText(absent)).toBeNull();
    expect(Boolean(screen.queryByRole('button', { name: '添加分报告' }))).toBe(track === 'session');
  });

  it('注册报告原则性录用后在同一稿号提交第二阶段材料', async () => {
    const saved = venueManuscript('subject-to-recall', 'registered-report');
    saved.stage = 'in_principle';
    saved.manuscriptNumber = 'STR-2026-0007';
    Object.assign(saved.editorial!, { rrStage: 1, acceptedProtocolVersion: 2 });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me') ? json({ user, projects: [] }) : json(saved),
      ),
    );
    open('/submit/subject-to-recall/manuscripts/paper');
    expect(await screen.findByText('STR-2026-0007')).toBeVisible();
    expect(screen.getByLabelText(/Protocol deviations/)).toBeVisible();
    expect(screen.getByLabelText(/Stage 2 results/)).toBeVisible();
    expect(screen.queryByLabelText(/Stage 1 data status/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Approve Submission' }));
    expect(screen.getByRole('button', { name: 'Submit Stage 2' })).toBeEnabled();
  });

  it('会议承诺只发送选定的评审版本与届次', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T14:00:00Z'));
    const saved = venueManuscript('token-gesture', 'long');
    saved.stage = 'rolling_ready';
    Object.assign(saved.editorial!, { batchId: 'TG-2026-11', reviewedVersion: 3 });
    const actions: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), 'https://example.test');
        if (url.pathname.endsWith('/auth/me')) return json({ user, projects: [] });
        if (url.pathname.endsWith('/actions')) {
          actions.push(JSON.parse(String(init?.body)));
          return json({
            ...saved,
            stage: 'reassessing',
            editorial: { ...saved.editorial, committedVersion: 3 },
          });
        }
        if (url.pathname.endsWith('/submissions'))
          return json([
            {
              id: saved.id,
              venue: saved.venue,
              stage: saved.stage,
              title: saved.draft.title,
              dueAt: null,
            },
          ]);
        return json(saved);
      }),
    );
    const router = open('/submit/token-gesture/commit?id=paper');
    const button = await screen.findByRole('button', { name: 'Commit reviewed version' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Reviewed version' }), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Conference edition' }), {
      target: { value: 'TG-2026-11' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Send this frozen version/ }));
    fireEvent.click(button);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/submit/token-gesture/manuscripts/paper'),
    );
    expect(actions).toEqual([
      { baseVersion: 3, action: 'commit', reviewedVersion: 3, batchId: 'TG-2026-11' },
    ]);
  });

  it('旧稿件地址可打开新作者站，而旧课题入口保留来源链接', async () => {
    const saved = venueManuscript('wall-acoustics', 'measurement');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/me')
          ? json({ user, projects: [] })
          : String(input).includes('/submissions?')
            ? json([])
            : json(saved),
      ),
    );
    const router = open('/publishing/submissions/paper');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/submit/wall-acoustics/intake/paper'),
    );
    await router.navigate('/p/p/publishing?docId=d');
    expect(await screen.findByRole('link', { name: '浏览刊会' })).toHaveAttribute(
      'href',
      // 课题稿件在课题外壳里，浏览刊会也留在课题里
      '/p/p/press?projectId=p&docId=d',
    );
    expect(screen.queryByRole('combobox', { name: '目标刊会' })).toBeNull();
  });
});
