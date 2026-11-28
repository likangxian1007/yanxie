import { useState } from 'react';
import {
  moduleIntroEnabled,
  readIntroRecord,
  writeIntroRecord,
} from '@/features/onboarding/storage';
import { useMe } from '@/lib/session';

/** 记在模块介绍同一套本地记录里：`srh-intro:v1:<userId>:press-guide` */
export const PRESS_GUIDE_MODULE = 'press-guide';
/** 没登录时打开公开目录 */
const GUEST = 'guest';

/**
 * 「期刊与会议」目录的新手指导：第一次打开目录时自动弹一次，看完、跳过或关掉后不再自动出现；
 * 标题旁的「使用指南」可以随时再打开。进入具体刊会不弹。
 * 记住与否按用户存在本地（和模块介绍一样），`srh-onboarding:off` 能一并关掉自动弹出。
 */
export function usePressGuide(onDirectory: boolean) {
  const auto = onDirectory && moduleIntroEnabled();
  const me = useMe({ enabled: auto });
  const userId =
    me.data?.user?.id ?? (me.isError || (me.isSuccess && !me.data?.user) ? GUEST : null);
  const [open, setOpen] = useState(false);
  const [decided, setDecided] = useState(false);

  // 只在这一次挂载里决定一次：拿到用户之后，没看过才弹
  if (auto && !decided && userId) {
    setDecided(true);
    if (!readIntroRecord(userId, PRESS_GUIDE_MODULE).dismissed) setOpen(true);
  }

  return {
    open,
    show: () => setOpen(true),
    close: () => {
      setOpen(false);
      if (!userId) return;
      const record = readIntroRecord(userId, PRESS_GUIDE_MODULE);
      writeIntroRecord(userId, PRESS_GUIDE_MODULE, { ...record, dismissed: true });
    },
  };
}
