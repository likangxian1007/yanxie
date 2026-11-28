/**
 * 部署后旧页面的自愈。
 *
 * 前端按页面分包，文件名带内容哈希；每次部署后旧分包就不在服务器上了。
 * 部署前打开、一直没刷新的页面，点到还没加载过的页面（例如回复里的文档卡片）时
 * 拉不到旧分包，看起来就是「点了打不开」或「页面出错了」。
 * 认出这类错误后自动整页刷新一次，拿到新版本再打开同一个地址；
 * 短时间内只刷新一次，避免真出问题时无限刷新。
 *
 * 只在路由错误页里处理（app/pages/RouteErrorPage.tsx）：那时地址已经是要去的页面，
 * 刷新后直接落在目标页。不要监听 vite:preloadError 去刷新——那时路由还没切过去，
 * 会刷新回原页面，点击等于白点。
 */

const KEY = 'srh-stale-bundle-reload';
/** 这段时间内已经刷新过就不再刷新，交给错误页 */
const COOLDOWN_MS = 60_000;

const PATTERNS = [
  /Failed to fetch dynamically imported module/iu,
  /error loading dynamically imported module/iu,
  /Importing a module script failed/iu,
  /Unable to preload CSS/iu,
  /ChunkLoadError/u,
  /Loading (CSS )?chunk [\w-]+ failed/iu,
];

export function isStaleBundleError(error: unknown): boolean {
  if (!error) return false;
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : typeof error === 'object' && 'message' in error
          ? String((error as { message: unknown }).message)
          : '';
  return PATTERNS.some((re) => re.test(message));
}

let started = false;

/** 仅供测试：重置「已经在刷新」标记 */
export function resetStaleBundleForTests(): void {
  started = false;
}

function recentlyReloaded(now: number): boolean {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return false;
    const last = Number(raw);
    return Number.isFinite(last) && now - last < COOLDOWN_MS;
  } catch {
    return false;
  }
}

/**
 * 分包拉不到时整页刷新一次（可选地刷新到目标地址）。
 * 返回 true 表示已经开始刷新，调用方不必再显示错误。
 */
export function reloadForStaleBundle(
  target?: string,
  deps: { now?: number; reload?: (url?: string) => void } = {},
): boolean {
  // 这一页已经在刷新了（重复渲染、多个分包同时失败）：别再记一次冷却把自己挡住
  if (started) return true;
  const now = deps.now ?? Date.now();
  if (recentlyReloaded(now)) return false;
  started = true;
  try {
    sessionStorage.setItem(KEY, String(now));
  } catch {
    // 无痕模式写不进去也照样刷新：冷却靠不上，但新版本加载成功后就不会再触发
  }
  const reload =
    deps.reload ??
    ((url?: string) => {
      if (url && url !== window.location.href) window.location.assign(url);
      else window.location.reload();
    });
  reload(target);
  return true;
}
