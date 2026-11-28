import { useLocation, useOutlet } from 'react-router';
import { motion, type Variants } from 'motion/react';
import { ease, useMotionPreset } from '@/lib/motion';

/** 同一页面内切换子项时不整页重挂载（例如工作区左侧会话列表保持不动）。 */
const STABLE_SECTIONS = new Set(['workspace']);

function transitionKey(pathname: string): string {
  // /p/:projectId/<section>/...
  const [, , projectId, section] = pathname.split('/');
  if (section && STABLE_SECTIONS.has(section)) return `/p/${projectId}/${section}`;
  return pathname;
}

/**
 * 切页入场：不从全透明开始（从 0 起每次切页内容区都会先白一下，看起来像闪烁），
 * 从 0.6 透明度、下移 4px 起，160ms 收拢。
 */
const PAGE_ENTER: Variants = {
  hidden: { opacity: 0.6, y: 4 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.16, ease: ease.out } },
};
const PAGE_ENTER_REDUCED: Variants = {
  hidden: { opacity: 0.6 },
  visible: { opacity: 1, transition: { duration: 0.12 } },
};

/**
 * 内容区页面切换：按路径重新挂载并轻微淡入（侧栏与顶栏不动，不做左右滑动）。
 */
export function PageTransition() {
  const location = useLocation();
  const outlet = useOutlet();
  const { reduced } = useMotionPreset();

  return (
    <motion.div
      key={transitionKey(location.pathname)}
      variants={reduced ? PAGE_ENTER_REDUCED : PAGE_ENTER}
      initial="hidden"
      animate="visible"
      className="flex min-h-full flex-1 flex-col"
    >
      {outlet}
    </motion.div>
  );
}
