import { createElement } from 'react';
import { cn } from '@/lib/cn';
import { skillIcon, skillTone, toneStyle } from '../skill-icon';

type Source = Parameters<typeof skillIcon>[0];

const SIZE = {
  sm: { box: 'size-7 rounded-md', icon: 15 },
  md: { box: 'size-10 rounded-[10px]', icon: 20 },
} as const;

/** Skill 图标方块：专属图标 + 分类色调；没有专属图标时按分类回落 */
export function SkillIcon({
  skill,
  size = 'md',
  className,
}: {
  skill: Source;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const icon = skillIcon(skill);
  const s = SIZE[size];
  return (
    <span
      aria-hidden
      data-skill-icon={icon.displayName}
      style={toneStyle(skillTone(skill))}
      className={cn('skill-tile grid shrink-0 place-items-center', s.box, className)}
    >
      {createElement(icon, { size: s.icon, strokeWidth: 1.75 })}
    </span>
  );
}
