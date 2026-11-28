import fs from 'node:fs';
import path from 'node:path';
import type { SkillCategory } from '@srh/shared';
import { describe, expect, it } from 'vitest';
import {
  CATEGORY_ICON,
  CATEGORY_TONE,
  FALLBACK_ICON,
  FALLBACK_TONE,
  SKILL_ICON,
  skillIcon,
  skillTone,
} from './skill-icon';
import { CATEGORY_ORDER } from './skill-taxonomy';

/** 服务端打包好的内置 skill 库（apps/server/skill-library/*.md 生成） */
const LIBRARY = path.resolve(
  __dirname,
  '../../../../server/src/modules/harness/skill-library.generated.json',
);
const builtins = JSON.parse(fs.readFileSync(LIBRARY, 'utf8')) as {
  slug: string;
  category: SkillCategory;
}[];

describe('内置 skill 图标', () => {
  it('每个内置 skill 都有专属图标', () => {
    expect(builtins.length).toBeGreaterThan(200);
    const missing = builtins.filter((s) => !Object.hasOwn(SKILL_ICON, s.slug)).map((s) => s.slug);
    expect(missing).toEqual([]);
  });

  it('图标表里没有已经不存在的 slug', () => {
    const slugs = new Set(builtins.map((s) => s.slug));
    expect(Object.keys(SKILL_ICON).filter((k) => !slugs.has(k))).toEqual([]);
  });

  it('同一分类里图标不重复', () => {
    const dupes: string[] = [];
    for (const c of CATEGORY_ORDER) {
      const seen = new Map<unknown, string>();
      for (const s of builtins.filter((b) => b.category === c)) {
        const icon = SKILL_ICON[s.slug];
        const prev = seen.get(icon);
        if (prev) dupes.push(`${c}: ${prev} / ${s.slug}`);
        else seen.set(icon, s.slug);
      }
    }
    expect(dupes).toEqual([]);
  });

  it('内置 skill 基本不用兜底的 Sparkles，免得和没分类的自建 skill 撞脸', () => {
    const clash = builtins.filter((s) => SKILL_ICON[s.slug] === FALLBACK_ICON).map((s) => s.slug);
    // 唯一例外：学术润色本来就是「润色、加闪光」的意思
    expect(clash).toEqual(['academic-polish-zh-en']);
  });

  it('十个分类都有图标和色调', () => {
    for (const c of CATEGORY_ORDER) {
      expect(CATEGORY_ICON[c]).toBeDefined();
      expect(CATEGORY_TONE[c]).toMatch(/^var\(--(palette-\d|tone-[a-z]+)\)$/);
    }
    expect(new Set(Object.values(CATEGORY_TONE)).size).toBe(CATEGORY_ORDER.length);
  });
});

describe('回落规则', () => {
  it('slug 命中专属图标：存为组内方法后同名的也保留原图标', () => {
    expect(skillIcon({ slug: 'idea-tournament', meta: { category: 'workflow' } })).toBe(
      SKILL_ICON['idea-tournament'],
    );
    expect(skillIcon({ slug: 'idea-tournament' })).toBe(SKILL_ICON['idea-tournament']);
  });

  it('自建 skill 按分类回落', () => {
    expect(skillIcon({ slug: 'our-lab-way', meta: { category: 'life' } })).toBe(CATEGORY_ICON.life);
    expect(skillTone({ slug: 'our-lab-way', meta: { category: 'life' } })).toBe(CATEGORY_TONE.life);
  });

  it('没有分类时用 Sparkles 与主题色', () => {
    expect(skillIcon({ slug: 'imported', meta: { category: null } })).toBe(FALLBACK_ICON);
    expect(skillIcon({ slug: 'imported' })).toBe(FALLBACK_ICON);
    expect(skillTone({ slug: 'imported' })).toBe(FALLBACK_TONE);
  });

  it('原型链上的名字不会被当成图标', () => {
    expect(skillIcon({ slug: 'toString' })).toBe(FALLBACK_ICON);
    expect(skillIcon({ slug: '__proto__' })).toBe(FALLBACK_ICON);
  });
});
