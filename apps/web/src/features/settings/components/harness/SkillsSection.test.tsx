import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { Skill } from '@srh/shared';
import { harnessKeys } from '@/lib/harness';
import { CATEGORY_TONE } from '@/features/harness/skill-icon';
import type * as PermModule from './perm';
import { SkillsSection } from './SkillsSection';

vi.mock('./perm', async (orig) => ({
  ...(await orig<typeof PermModule>()),
  useHarnessPerm: () => ({
    manage: true,
    personal: true,
    meId: 'usr_1',
    scopes: ['project', 'personal'],
    canEdit: (item: { scope: string }) => item.scope !== 'builtin',
  }),
}));

const PID = 'prj_1';

function skill(over: Partial<Skill> & Pick<Skill, 'slug' | 'name'>): Skill {
  return {
    id: `builtin:${over.slug}`,
    projectId: null,
    scope: 'builtin',
    ownerUserId: null,
    description: '',
    body: '',
    attachments: [],
    enabled: true,
    userInvocable: true,
    modelInvocable: true,
    updatedBy: null,
    updatedAt: null,
    version: 1,
    ...over,
  };
}

const meta = (
  category: NonNullable<Skill['meta']>['category'],
  group: string,
  prompt?: string,
) => ({
  summary: '用途',
  category,
  group,
  disciplines: [],
  stages: [],
  examples: prompt ? [{ title: '例子', prompt, output: '' }] : [],
});

const SKILLS: Skill[] = [
  skill({
    slug: 'idea-tournament',
    name: '想法生成与锦标赛筛选',
    version: 2,
    usageCount: 3,
    meta: meta(
      'workflow',
      '选题与构思',
      '/idea-tournament 我的课题方向是【研究领域/问题】，请筛选。',
    ),
  }),
  skill({ slug: 'gap-finding', name: '研究空白定位', meta: meta('workflow', '选题与构思') }),
  skill({ slug: 'did-analysis', name: '双重差分（DID）', meta: meta('social', '定量 · 因果识别') }),
  skill({
    id: 'skl_1',
    slug: 'our-wb-way',
    name: '组里的 WB 做法',
    scope: 'project',
    projectId: PID,
    meta: meta('life', '实验室'),
  }),
  skill({ id: 'skl_2', slug: 'imported', name: '导入的', scope: 'personal', ownerUserId: 'usr_1' }),
];

function renderSection(url = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  qc.setQueryData(harnessKeys.skills(PID), SKILLS);
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <SkillsSection pid={PID} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const card = (name: string) => screen.getByRole('button', { name }).closest('li')!;
const iconOf = (el: HTMLElement) =>
  el.querySelector('[data-skill-icon]')?.getAttribute('data-skill-icon');

describe('SkillsSection 图标', () => {
  it('内置 skill 显示专属图标，自建的按分类回落，没分类的用 Sparkles', () => {
    renderSection();
    expect(iconOf(card('想法生成与锦标赛筛选'))).toBe('Trophy');
    expect(iconOf(card('研究空白定位'))).toBe('Puzzle');
    expect(iconOf(card('双重差分（DID）'))).toBe('Columns2');
    expect(iconOf(card('组里的 WB 做法'))).toBe('Dna');
    expect(iconOf(card('导入的'))).toBe('Sparkles');
  });

  it('图标方块带分类色调，读屏不念', () => {
    renderSection();
    const tile = card('双重差分（DID）').querySelector<HTMLElement>('[data-skill-icon]')!;
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(tile.style.getPropertyValue('--skill-tone')).toBe(CATEGORY_TONE.social);
  });

  it('分类胶囊和分组标题都带图标', () => {
    renderSection();
    const nav = screen.getByRole('navigation', { name: 'Skill 分类' });
    for (const b of within(nav).getAllByRole('button'))
      expect(b.querySelector('svg')).not.toBeNull();
    const sec = screen.getByRole('region', { name: '研究流程 · 选题与构思' });
    expect(within(sec).getByRole('heading').querySelector('svg')).not.toBeNull();
    expect(within(sec).getByRole('heading').textContent).toContain('2');
  });

  it('示例指令：/命令 用等宽字，【】占位加深；底部是版本和用过次数', () => {
    renderSection();
    const c = card('想法生成与锦标赛筛选');
    const preview = c.querySelector('[data-prompt-preview]')!;
    expect(preview.querySelector('code')?.textContent).toBe('/idea-tournament');
    expect(preview.querySelector('mark')?.textContent).toBe('【研究领域/问题】');
    expect(within(c).getByText('v2')).toBeInTheDocument();
    expect(within(c).getByText('本课题用过 3 次')).toBeInTheDocument();
    expect(within(card('研究空白定位')).getByText('本课题还没用过')).toBeInTheDocument();
  });
});
