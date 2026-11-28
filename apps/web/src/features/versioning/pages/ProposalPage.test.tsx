import type { ChangeProposal } from '@srh/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';
import { ProposalPage } from './ProposalPage';

const decide = vi.hoisted(() => vi.fn());

vi.mock('@/lib/project', () => ({
  useProjectId: () => 'p1',
  useMyRole: () => 'member',
  canWrite: () => true,
}));

const proposal: ChangeProposal = {
  id: 'cp_1',
  projectId: 'p1',
  targetKind: 'document',
  targetId: 'doc_1',
  targetTitle: '研究记录',
  docKind: 'doc',
  targetExperimentId: null,
  title: '补充观测结果',
  explanation: '',
  author: { kind: 'agent', id: 'a1', name: 'AI' },
  threadId: null,
  reviewId: 'rev_legacy',
  status: 'open',
  unit: 'block',
  hunks: [
    {
      kind: 'text',
      id: 'h1',
      decision: 'pending',
      before: [],
      old: [],
      new: ['观测值'],
      after: [],
      at: 0,
      atNew: 0,
    },
  ],
  conflicts: [],
  mergeResult: null,
  mergedBy: null,
  mergedAt: null,
  createdAt: '2026-10-20T00:00:00Z',
  updatedAt: '2026-10-20T00:00:00Z',
};

vi.mock('../api', () => ({
  useVersioningEvents: () => {},
  useProposal: () => ({ data: proposal }),
  useProposalDecisions: () => ({ mutate: decide }),
  useMergeProposal: () => ({}),
  useCloseProposal: () => ({}),
}));

it('历史提案在独立页逐项接受或拒绝，可返回原文', () => {
  render(
    <MemoryRouter initialEntries={['/p/p1/proposals/cp_1']}>
      <Routes>
        <Route path="/p/:projectId/proposals/:proposalId" element={<ProposalPage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: '返回' })).toHaveAttribute('href', '/p/p1/docs/doc_1');
  fireEvent.click(screen.getByRole('button', { name: '接受' }));
  expect(decide).toHaveBeenLastCalledWith({ h1: 'accepted' }, expect.any(Object));
  fireEvent.click(screen.getByRole('button', { name: '拒绝' }));
  expect(decide).toHaveBeenLastCalledWith({ h1: 'rejected' }, expect.any(Object));
});
