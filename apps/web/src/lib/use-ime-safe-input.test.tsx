import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useSearchParams } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useImeSafeInput } from './use-ime-safe-input';

const urlWrites: string[] = [];

function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const input = useImeSafeInput(q, (value) => {
    urlWrites.push(value);
    setParams(value ? { q: value } : {}, { replace: true });
  });
  return (
    <>
      <input aria-label="搜索" {...input.inputProps} />
      <p data-testid="url">{q}</p>
      <button onClick={() => setParams({}, { replace: true })}>外部清空</button>
    </>
  );
}

function setup(initial = '/') {
  urlWrites.length = 0;
  const router = createMemoryRouter([{ path: '/', element: <Search /> }], {
    initialEntries: [initial],
  });
  render(<RouterProvider router={router} />);
  return {
    router,
    box: screen.getByLabelText('搜索') as HTMLInputElement,
    url: () => screen.getByTestId('url').textContent,
  };
}

/** 模拟微软拼音输入「文」：组合中逐键出拼音，最后选字 */
function typePinyin(box: HTMLInputElement, steps: string[], final: string) {
  fireEvent.compositionStart(box);
  for (const s of steps) fireEvent.input(box, { target: { value: s }, isComposing: true });
  fireEvent.input(box, { target: { value: final }, isComposing: true });
  fireEvent.compositionEnd(box, { data: final });
}

describe('useImeSafeInput', () => {
  it('拼音组合期间不写 URL，选字后只提交「文」', () => {
    const { box, url } = setup();
    fireEvent.compositionStart(box);
    for (const s of ['w', 'we', 'wen']) {
      fireEvent.input(box, { target: { value: s }, isComposing: true });
      // 组合中输入框保持当前拼音，URL 不动
      expect(box.value).toBe(s);
      expect(url()).toBe('');
    }
    expect(urlWrites).toEqual([]);
    fireEvent.input(box, { target: { value: '文' }, isComposing: true });
    fireEvent.compositionEnd(box, { data: '文' });
    expect(box.value).toBe('文');
    expect(url()).toBe('文');
    expect(urlWrites).toEqual(['文']);
  });

  it('连续组合输入不串字', () => {
    const { box, url } = setup();
    typePinyin(box, ['w', 'wen'], '文');
    typePinyin(box, ['文x', '文xian'], '文献');
    expect(box.value).toBe('文献');
    expect(url()).toBe('文献');
    expect(urlWrites).toEqual(['文', '文献']);
  });

  it('英文直接输入照常逐键同步', () => {
    const { box, url } = setup();
    fireEvent.change(box, { target: { value: 'd' } });
    fireEvent.change(box, { target: { value: 'di' } });
    fireEvent.change(box, { target: { value: 'did' } });
    expect(box.value).toBe('did');
    expect(url()).toBe('did');
    expect(urlWrites).toEqual(['d', 'di', 'did']);
  });

  it('带着 URL 打开时回填，外部清空时同步', () => {
    const { box } = setup('/?q=%E5%8F%8C%E9%87%8D');
    expect(box.value).toBe('双重');
    fireEvent.click(screen.getByText('外部清空'));
    expect(box.value).toBe('');
  });

  it('组合进行中外部改 URL 不覆盖正在打的拼音', () => {
    const { box, router } = setup('/?q=a');
    fireEvent.compositionStart(box);
    fireEvent.input(box, { target: { value: 'awen' }, isComposing: true });
    act(() => {
      void router.navigate('/?q=b', { replace: true });
    });
    expect(box.value).toBe('awen');
    fireEvent.compositionEnd(box, { data: '文' });
    fireEvent.input(box, { target: { value: 'a文' } });
    expect(box.value).toBe('a文');
  });
});
