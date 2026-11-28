import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OUTPUT_FILE, readLibrary, renderLibrary } from '../scripts/build-skill-library';
import { renderSkillContent, searchSkills } from '../src/agents/harness';
import { BUILTIN_PROFILES, BUILTIN_SKILLS, forDisplay } from '../src/modules/harness/catalog';
import { GROUP_ORDER, parseSkillMarkdown } from '../src/modules/harness/skill-library-parse';

/**
 * 内置 skill 库（apps/server/skill-library/ → skill-library.generated.json）的守门测试：
 * 生成文件与源文件一致、字段齐全、slug 唯一、案例可套用、profile 引用的 skill 都在。
 */
describe('内置 skill 库', () => {
  const library = readLibrary();

  it('生成文件与源文件一致（改了源文件要运行 pnpm --filter @srh/server skills:build）', () => {
    expect(readFileSync(OUTPUT_FILE, 'utf8')).toBe(renderLibrary(library));
  });

  it('slug 唯一，字段长度在约定范围内，子类合法', () => {
    const slugs = library.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of library) {
      expect([...s.name].length, s.slug).toBeLessThanOrEqual(16);
      expect([...s.summary].length, s.slug).toBeLessThanOrEqual(40);
      expect([...s.description].length, s.slug).toBeLessThanOrEqual(160);
      // 触发描述：「当……时加载」；只在成员点名时用的写「只在成员……」
      expect(s.description, s.slug).toMatch(s.userOnly ? /^(当|只在成员)/u : /^当/u);
      expect(GROUP_ORDER[s.category], s.slug).toContain(s.group);
      expect(s.disciplines.length, s.slug).toBeGreaterThan(0);
      expect(s.stages.length, s.slug).toBeGreaterThan(0);
      expect(s.nameEn && s.summaryEn, s.slug).toBeTruthy();
    }
  });

  it('每个 skill 至少一个可套用的使用案例：/slug 开头、带【】占位', () => {
    for (const s of library) {
      expect(s.examples.length, s.slug).toBeGreaterThan(0);
      for (const ex of s.examples) {
        expect(ex.prompt.startsWith(`/${s.slug}`), `${s.slug}: ${ex.prompt}`).toBe(true);
        expect(ex.prompt, s.slug).toMatch(/【[^】]+】/u);
        expect(ex.output.length, s.slug).toBeGreaterThan(0);
      }
    }
  });

  it('agent 读的正文不含使用案例，借用的开源流程注明出处', () => {
    for (const s of library) {
      expect(s.body, s.slug).not.toContain('## 使用案例');
      if (s.credit) expect(s.body, s.slug).toContain('## 出处');
    }
  });

  it('审阅、核对类只在成员点名时用（不进 agent 自选）', () => {
    for (const s of BUILTIN_SKILLS) {
      const src = library.find((x) => x.slug === s.slug)!;
      expect(s.modelInvocable, s.slug).toBe(!src.userOnly);
      expect(s.userInvocable).toBe(true);
    }
  });

  it('profile 默认挂的 skill 都在库里', () => {
    const slugs = new Set(BUILTIN_SKILLS.map((s) => s.slug));
    for (const p of BUILTIN_PROFILES)
      for (const slug of p.skills) expect(slugs.has(slug), `${p.slug} → ${slug}`).toBe(true);
  });

  it('渲染给 agent 的内容带流程正文', () => {
    const s = BUILTIN_SKILLS[0]!;
    const out = renderSkillContent(s);
    expect(out).toContain('<skill_instructions>');
    expect(out).toContain('## 步骤');
  });
});

describe('skill 源文件解析', () => {
  const md = [
    '---',
    'slug: demo-skill',
    'name: 演示',
    'nameEn: Demo',
    'summary: 一句话用途',
    'summaryEn: One line',
    'description: 当测试时加载：演示',
    'category: data',
    'group: 数据处理',
    'disciplines: [general, cs]',
    'stages: [analyze]',
    'version: 3',
    'userOnly: true',
    '---',
    '',
    '## 什么时候用',
    '测试。',
    '## 你需要准备',
    '无。',
    '## 步骤',
    '1. 做。',
    '## 产出物',
    '- 结果',
    '## 检查清单',
    '- [ ] 好',
    '## 常见坑',
    '- 无',
    '',
    '## 使用案例',
    '',
    '### 套到自己的课题',
    '**你说**：/demo-skill 我的课题是【题目】',
    '**产出**：',
    '- 表：【……】',
    '',
  ].join('\n');

  it('拆出 frontmatter、正文与案例', () => {
    const s = parseSkillMarkdown(md, 'data/demo-skill.md');
    expect(s).toMatchObject({
      slug: 'demo-skill',
      category: 'data',
      disciplines: ['general', 'cs'],
      stages: ['analyze'],
      version: 3,
      userOnly: true,
      credit: null,
    });
    expect(s.body.endsWith('- 无')).toBe(true);
    expect(s.examples).toEqual([
      {
        title: '套到自己的课题',
        prompt: '/demo-skill 我的课题是【题目】',
        output: '- 表：【……】',
      },
    ]);
  });

  it('缺字段、未知分类、缺小节或缺案例时报出文件名', () => {
    expect(() => parseSkillMarkdown(md.replace('nameEn: Demo\n', ''), 'x.md')).toThrow(
      /x\.md.*nameEn/u,
    );
    expect(() =>
      parseSkillMarkdown(md.replace('category: data', 'category: misc'), 'x.md'),
    ).toThrow(/未知分类/u);
    expect(() => parseSkillMarkdown(md.replace('## 常见坑', '## 其他'), 'x.md')).toThrow(/常见坑/u);
    expect(() => parseSkillMarkdown(md.split('## 使用案例')[0]!, 'x.md')).toThrow(/使用案例/u);
  });
});

describe('列表瘦身与 find_skill', () => {
  it('列表里内置 skill 去掉正文、案例只留一条，附带使用次数', () => {
    const usage = new Map([
      [BUILTIN_SKILLS[0]!.slug, { slug: BUILTIN_SKILLS[0]!.slug, count: 3, lastUsedAt: null }],
    ]);
    const [first, second] = forDisplay(BUILTIN_SKILLS.slice(0, 2), usage);
    expect(first).toMatchObject({ body: '', bodyOmitted: true, usageCount: 3 });
    expect(first!.meta!.examples.length).toBeLessThanOrEqual(1);
    expect(second!.usageCount).toBe(0);
  });

  it('按关键词搜到相关 skill，限定分类生效', () => {
    const anySkill = BUILTIN_SKILLS.find((s) => s.meta?.category)!;
    const hits = searchSkills(BUILTIN_SKILLS, anySkill.name);
    expect(hits[0]?.slug).toBe(anySkill.slug);
    const other = BUILTIN_SKILLS.find(
      (s) => s.meta?.category && s.meta.category !== anySkill.meta!.category,
    );
    if (other)
      expect(
        searchSkills(BUILTIN_SKILLS, anySkill.name, other.meta!.category!).some(
          (s) => s.slug === anySkill.slug,
        ),
      ).toBe(false);
    expect(searchSkills(BUILTIN_SKILLS, 'qqxzzv')).toEqual([]);
  });
});
