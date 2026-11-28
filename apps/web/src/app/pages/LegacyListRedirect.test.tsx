import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { expect, it } from 'vitest';
import { LegacyListRedirect } from './LegacyListRedirect';
function Target() {
  const location = useLocation();
  return (
    <output>
      {location.pathname}
      {location.search}
      {location.hash}
    </output>
  );
}
it('旧研究资料链接进入资料视图，并保留筛选和定位', () => {
  render(
    <MemoryRouter initialEntries={['/p/p/research-sources?tag=a&q=abc#focus']}>
      <Routes>
        <Route
          path="/p/p/research-sources"
          element={<LegacyListRedirect path="research" view="sources" />}
        />
        <Route path="/p/p/research" element={<Target />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    '/p/p/research?tag=a&q=abc&view=sources#focus',
  );
});
