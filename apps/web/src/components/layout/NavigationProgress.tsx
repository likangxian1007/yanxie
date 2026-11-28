import { useEffect, useState } from 'react';
import { useNavigation } from 'react-router';
import { tr } from '@/lib/i18n';

/** 切页超过这么久还没好才出现，快的切换不闪一下 */
const SHOW_AFTER_MS = 120;

/**
 * 内容区顶部的细进度条：点了站内链接、目标页的代码或数据还在路上时出现。
 * 页面按需分包，网络慢时点下去要等分包下载完才会跳转；没有这条反馈，
 * 看起来就像卡片「点了没反应」。
 */
export function NavigationProgress() {
  const navigation = useNavigation();
  const busy = navigation.state !== 'idle';
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setVisible(busy), busy ? SHOW_AFTER_MS : 0);
    return () => window.clearTimeout(t);
  }, [busy]);

  if (!visible || !busy) return null;
  return (
    <div
      role="progressbar"
      aria-label={tr('正在打开')}
      className="pointer-events-none absolute inset-x-0 top-0 z-sticky h-0.5 overflow-hidden"
    >
      <div className="nav-progress-bar h-full w-1/3 rounded-full bg-accent" />
    </div>
  );
}
