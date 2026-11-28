import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStaleBundleError, reloadForStaleBundle, resetStaleBundleForTests } from './stale-bundle';

afterEach(() => {
  sessionStorage.clear();
  resetStaleBundleForTests();
});

describe('isStaleBundleError', () => {
  it('认出部署后拉不到旧分包的几种报错', () => {
    expect(
      isStaleBundleError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://x/app/assets/DocDetailPage-1.js',
        ),
      ),
    ).toBe(true);
    expect(isStaleBundleError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isStaleBundleError({ message: 'Unable to preload CSS for /assets/a.css' })).toBe(true);
  });

  it('其他错误不算', () => {
    expect(isStaleBundleError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isStaleBundleError(null)).toBe(false);
  });
});

describe('reloadForStaleBundle', () => {
  it('刷新一次；冷却期内（例如刷新后新版本仍然失败）不再刷新', () => {
    const reload = vi.fn();
    expect(reloadForStaleBundle(undefined, { now: 1_000, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    resetStaleBundleForTests(); // 模拟刷新后的新页面
    expect(reloadForStaleBundle(undefined, { now: 20_000, reload })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('同一页面里重复触发只刷新一次', () => {
    const reload = vi.fn();
    expect(reloadForStaleBundle(undefined, { now: 1_000, reload })).toBe(true);
    expect(reloadForStaleBundle(undefined, { now: 1_001, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('冷却过后可以再刷新', () => {
    const reload = vi.fn();
    reloadForStaleBundle(undefined, { now: 1_000, reload });
    resetStaleBundleForTests();
    expect(reloadForStaleBundle(undefined, { now: 120_000, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
