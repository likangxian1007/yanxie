import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureOnboarding, introKey, readIntroRecord } from '@/features/onboarding/storage';
import { EmbeddedPressPage, PressPage } from '../PressPage';
import { PRESS_GUIDE_MODULE } from './press-guide';

const USER = { id: 'usr_guide', name: 'Guide', email: 'guide@example.com' };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

function stubApi({ signedIn = true } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/auth/me'))
        return signedIn ? json({ user: USER, projects: [] }) : json({ error: 'unauthorized' }, 401);
      return json([]);
    }),
  );
}

function open(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/press/:venue?/:article?', element: <PressPage /> },
      { path: '/p/:projectId/press/:venue?/:article?', element: <EmbeddedPressPage /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, ...view };
}

const guide = () => screen.queryByRole('dialog', { name: '期刊与会议使用指南' });

beforeEach(() => {
  window.localStorage.clear();
  configureOnboarding({ moduleIntro: true });
});

afterEach(() => {
  configureOnboarding(null);
  vi.unstubAllGlobals();
});

describe('期刊与会议的新手指导', () => {
  it('课题里第一次打开目录时弹出，分步讲完后「知道了」关闭并记住', async () => {
    stubApi();
    const { unmount } = open('/p/prj_a/press?lang=zh');
    const dialog = await screen.findByRole('dialog', { name: '期刊与会议使用指南' });
    const d = within(dialog);
    expect(d.getByText('期刊与会议 · 第 1 步，共 4 步')).toBeInTheDocument();
    expect(d.getByRole('heading', { name: '在这里模拟一次投稿和审稿' })).toBeInTheDocument();
    expect(d.queryByRole('button', { name: '上一步' })).toBeNull();

    fireEvent.click(d.getByRole('button', { name: '下一步' }));
    expect(d.getByRole('heading', { name: '先挑一个刊会' })).toBeInTheDocument();
    fireEvent.click(d.getByRole('button', { name: '上一步' }));
    expect(d.getByRole('heading', { name: '在这里模拟一次投稿和审稿' })).toBeInTheDocument();

    fireEvent.click(d.getByRole('button', { name: '下一步' }));
    fireEvent.click(d.getByRole('button', { name: '下一步' }));
    expect(d.getByRole('heading', { name: '按刊规准备材料，正式投稿' })).toBeInTheDocument();
    fireEvent.click(d.getByRole('button', { name: '下一步' }));
    expect(d.getByRole('heading', { name: '读审稿意见，修回直到发表' })).toBeInTheDocument();
    expect(d.queryByRole('button', { name: '跳过' })).toBeNull();
    fireEvent.click(d.getByRole('button', { name: '知道了' }));

    await waitFor(() => expect(guide()).toBeNull());
    expect(readIntroRecord(USER.id, PRESS_GUIDE_MODULE).dismissed).toBe(true);

    // 再次进入不再自动弹出
    unmount();
    open('/p/prj_a/press?lang=zh');
    await screen.findByRole('heading', { name: '期刊与会议', level: 1 });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(guide()).toBeNull();

    // 标题旁的「使用指南」可以再看一遍
    fireEvent.click(screen.getByRole('button', { name: '使用指南' }));
    expect(
      within(await screen.findByRole('dialog', { name: '期刊与会议使用指南' })).getByRole(
        'heading',
        { name: '在这里模拟一次投稿和审稿' },
      ),
    ).toBeInTheDocument();
  });

  it('跳过也算看过；记录按用户分开', async () => {
    stubApi();
    open('/press?lang=zh');
    const dialog = await screen.findByRole('dialog', { name: '期刊与会议使用指南' });
    fireEvent.click(within(dialog).getByRole('button', { name: '跳过' }));
    await waitFor(() => expect(guide()).toBeNull());
    expect(window.localStorage.getItem(introKey(USER.id, PRESS_GUIDE_MODULE))).toContain(
      '"dismissed":true',
    );
    expect(readIntroRecord('usr_other', PRESS_GUIDE_MODULE).dismissed).toBe(false);
  });

  it('没登录打开公开目录也会弹一次', async () => {
    stubApi({ signedIn: false });
    open('/press?lang=zh');
    const dialog = await screen.findByRole('dialog', { name: '期刊与会议使用指南' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(guide()).toBeNull());
    expect(readIntroRecord('guest', PRESS_GUIDE_MODULE).dismissed).toBe(true);
  });

  it('直接进入具体刊会不弹', async () => {
    stubApi();
    open('/p/prj_a/press/wall-acoustics?lang=zh');
    await screen.findAllByText('隔墙有声');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(guide()).toBeNull();
    expect(screen.queryByRole('button', { name: '使用指南' })).toBeNull();
    expect(readIntroRecord(USER.id, PRESS_GUIDE_MODULE).dismissed).toBe(false);
  });
});
