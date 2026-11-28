import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../App';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// 整页禁用词。「老师」单独处理：示例角色「林老师」是允许的，其余用法（如「给老师」）仍禁用。
// 「云主机」已随算力网络与按需云主机（#118、#132）上线，算力调度区块会写到，不再禁用。
const FORBIDDEN = ['评委', '比赛', '云电脑', '实验记录'];
const FORBIDDEN_TEACHER = /(?<!林)老师/u;

describe('落地页 · 更多能力', () => {
  it('在功能区块之内、混合 AI 之前，分协作台 / 研究 / 执行 / 上手四块', () => {
    render(<App initialLang="zh" />);
    const section = document.getElementById('capabilities');
    expect(section).toBeInTheDocument();
    expect(section?.closest('#features')).toBeTruthy();
    const hybrid = document.getElementById('hybrid');
    expect(
      hybrid &&
        section &&
        section.compareDocumentPosition(hybrid) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const text = section?.textContent ?? '';
    for (const s of [
      '协作台',
      '常驻规则',
      '/btw',
      '学术检索与引用',
      '期刊与会议',
      '成果卡',
      '子 agent',
      '220 个科研 Skill',
      '预装计算环境',
      '树状动态',
      '新手指导',
      '使用说明站',
    ]) {
      expect(text).toContain(s);
    }
    expect(section?.querySelectorAll('h4').length).toBe(10);
  });

  it('卡片链到 co.thinkloft.io/docs 的对应页，英文带 ?lang=en', () => {
    render(<App initialLang="zh" />);
    const links = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('#capabilities a[href]'),
    ).map((a) => a.getAttribute('href') ?? '');
    expect(links.length).toBe(11);
    for (const h of links) expect(h.startsWith('https://co.thinkloft.io/docs/')).toBe(true);
    expect(links).toContain('https://co.thinkloft.io/docs/guide/subagents');
    cleanup();
    render(<App initialLang="en" />);
    const en = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('#capabilities a[href]'),
    ).map((a) => a.getAttribute('href') ?? '');
    expect(en).toContain('https://co.thinkloft.io/docs/guide/skill-library?lang=en');
    expect(document.getElementById('capabilities')?.textContent).toContain('220 research Skills');
  });

  it('NPU 转写只出现在混合 AI 区块，并标明仅本机', () => {
    render(<App initialLang="zh" />);
    const hybrid = document.getElementById('hybrid')?.textContent ?? '';
    expect(hybrid).toContain('本机 NPU 转写');
    expect(hybrid).toContain('仅本机');
    expect(document.getElementById('capabilities')?.textContent).not.toContain('NPU');
  });

  it('整页中英文都不出现禁用词', () => {
    for (const lang of ['zh', 'en'] as const) {
      render(<App initialLang={lang} />);
      const text = document.body.textContent ?? '';
      for (const s of FORBIDDEN) expect(text).not.toContain(s);
      expect(text).not.toMatch(FORBIDDEN_TEACHER);
      // 「更多能力」区块自身的文案完全不出现「老师」
      expect(document.getElementById('capabilities')?.textContent ?? '').not.toContain('老师');
      expect(text).not.toMatch(/\b(judges?|competitions?|contest|teacher)\b/iu);
      cleanup();
    }
  });
});
