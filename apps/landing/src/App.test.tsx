import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from './App';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('落地页', () => {
  it('渲染主标题与各区块', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(document.body.textContent).toContain('一个需求');
    expect(document.getElementById('how')).toBeInTheDocument();
    expect(document.getElementById('agents')).toBeInTheDocument();
    expect(document.getElementById('mobile')).toBeInTheDocument();
  });

  it('算力调度区块：本机 → 调度器 → 云端主线、纯云端说明，且不泄露服务器地址', () => {
    render(<App />);
    expect(document.getElementById('hybrid')).toBeInTheDocument();
    const text = document.body.textContent ?? '';
    expect(text).toContain('本机算力 → 调度器 → 云端算力');
    expect(text).toContain('调度决策日志');
    expect(text).not.toContain('脱敏');
    expect(text).toContain('纯云端');
    expect(text).toContain('保版式翻译');
    const html = document.body.innerHTML;
    expect(html).not.toContain('64.177');
    expect(html).not.toContain(':8080');
    expect(html).not.toContain('localhost');
  });

  it('定价区块：免费 / 自部署 / 积分充值，导航与页脚有入口', () => {
    render(<App />);
    const section = document.getElementById('pricing');
    expect(section).toBeInTheDocument();
    const text = section?.textContent ?? '';
    for (const s of ['免费注册', '14000', '自部署', '积分充值', '33000', 'qwen3.7-plus']) {
      expect(text).toContain(s);
    }
    expect(
      section?.querySelector('a[href="https://github.com/likangxian1007/yanxie"]'),
    ).toBeTruthy();
    expect(document.querySelectorAll('a[href="#pricing"]').length).toBeGreaterThanOrEqual(2);
    expect(section?.innerHTML).not.toContain('64.177');
    expect(section?.innerHTML).not.toContain(':8080');
  });

  it('传统 vs 研协 对比区块：两侧示意与前后对照，放在工作方式之前', () => {
    render(<App />);
    const section = document.getElementById('compare');
    expect(section).toBeInTheDocument();
    const text = section?.textContent ?? '';
    for (const s of ['以前一个人扛', '传统科研', '协调者', '线程', 'LGTM', '复制粘贴', '等组会']) {
      expect(text).toContain(s);
    }
    expect(section?.querySelectorAll('svg[role="img"]').length).toBe(2);
    expect(section?.querySelectorAll('li').length).toBeGreaterThanOrEqual(5);
    const how = document.getElementById('how');
    expect(
      how && section && section.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('不出现已下线的说法', () => {
    render(<App />);
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('云电脑');
    expect(text).not.toContain('实验记录');
  });
});

describe('落地页 · 常见问题', () => {
  it('七条问答放在定价之后、收尾之前，手风琴可展开收起，页脚有入口', async () => {
    render(<App />);
    const section = document.getElementById('faq');
    expect(section).toBeInTheDocument();
    const pricing = document.getElementById('pricing');
    expect(
      pricing &&
        section &&
        pricing.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const buttons = section!.querySelectorAll('button[aria-expanded]');
    expect(buttons.length).toBe(7);
    const text = section?.textContent ?? '';
    for (const s of ['ChatGPT', 'Codex', 'NotebookLM', '飞书', '学科', '服务器', '收费']) {
      expect(text).toContain(s);
    }
    // 第一条默认展开，答案区域与按钮互相关联
    const first = buttons[0] as HTMLButtonElement;
    expect(first.getAttribute('aria-expanded')).toBe('true');
    const panel = document.getElementById(first.getAttribute('aria-controls') ?? '');
    expect(panel?.textContent).toContain('协调者');
    // 点开最后一条：收费问答出现 14000 与团队钱包；第一条收起
    const last = buttons[6] as HTMLButtonElement;
    fireEvent.click(last);
    expect(last.getAttribute('aria-expanded')).toBe('true');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(await screen.findByText(/14000 积分/u)).toBeInTheDocument();
    expect(section?.textContent).toContain('团队钱包');
    expect(document.querySelectorAll('a[href="#faq"]').length).toBeGreaterThanOrEqual(1);
    expect(
      section?.querySelector('a[href="https://co.thinkloft.io/docs/faq/positioning"]'),
    ).toBeTruthy();
    // 不提未上线能力
    for (const s of ['自动审阅', '成果库', '云电脑']) expect(text).not.toContain(s);
  });
});

const CJK = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;

describe('落地页 · 英文', () => {
  it('英文模式下文本与无障碍属性中不出现中文（语言按钮的「中」除外）', () => {
    render(<App initialLang="en" />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Switch to Chinese' });
    const text = (document.body.textContent ?? '').replace(toggle.textContent ?? '', '');
    expect(text).not.toMatch(CJK);
    for (const el of Array.from(document.body.querySelectorAll('[aria-label],[alt],[title]'))) {
      for (const attr of ['aria-label', 'alt', 'title']) {
        expect(el.getAttribute(attr) ?? '').not.toMatch(CJK);
      }
    }
    expect(document.documentElement.lang).toBe('en');
  });

  it('点击语言按钮即时切换并记到 localStorage', () => {
    render(<App />);
    expect(document.body.textContent).toContain('一个需求');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to English' }));
    expect(document.body.textContent).toContain('From a one-line request');
    expect(localStorage.getItem('srh-lang')).toBe('en');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Chinese' }));
    expect(document.body.textContent).toContain('一个需求');
    expect(localStorage.getItem('srh-lang')).toBe('zh');
  });
});
