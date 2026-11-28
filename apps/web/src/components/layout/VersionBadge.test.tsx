import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILD_INFO } from '@/lib/build-info';
import { VersionBadge } from './VersionBadge';

function renderBadge(deployed: unknown, ok = true) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => deployed })),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <VersionBadge />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('VersionBadge', () => {
  it('显示当前构建版本，服务器是同一构建时提示已是最新', async () => {
    renderBadge(BUILD_INFO);
    const badge = screen.getByRole('button', { name: `v${BUILD_INFO.version}` });
    fireEvent.click(badge);
    expect(await screen.findByText('已是最新版本')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '立即更新' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看更新日志' })).toHaveAttribute(
      'href',
      '/feedback?tab=changelog',
    );
  });

  it('服务器上已部署更新的构建时出提示点，弹层里可以立即更新', async () => {
    renderBadge({ version: '2099.01.01', sha: 'abc1234', builtAt: '2099-01-01T00:00:00.000Z' });
    expect(await screen.findByLabelText('有新版本')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`v${BUILD_INFO.version}`) }));
    expect(await screen.findByText('有新版本 v2099.01.01（abc1234）')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '立即更新' })).toBeInTheDocument();
  });

  it('查不到服务器版本时不误报新版本', async () => {
    renderBadge(null, false);
    fireEvent.click(screen.getByRole('button', { name: `v${BUILD_INFO.version}` }));
    expect(await screen.findByText('暂时无法检查更新')).toBeInTheDocument();
    expect(screen.queryByLabelText('有新版本')).not.toBeInTheDocument();
  });
});
