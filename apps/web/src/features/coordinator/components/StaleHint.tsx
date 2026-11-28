import { useEffect, useState } from 'react';
import { tr } from '@/lib/i18n';
import { staleMinutes } from '../thread-panel';

/**
 * 在跑的线程很久没有新进展时提醒一句（对标 DSH 的「已 N 分钟没有新进展」）：
 * agent 每次模型调用、工具活动都会刷新 lastActivityAt，10 分钟没动静多半是卡住了。每分钟重算。
 */
export function StaleHint({ since, className }: { since: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const min = staleMinutes(since, now);
  if (min === null) return null;
  return <span className={className}>{tr('已 {min} 分钟没有新进展', { min })}</span>;
}
