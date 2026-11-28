import { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  FilePenLine,
  LibraryBig,
  MailOpen,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button, Dialog, IconButton } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';
import { useIsMobile } from '@/lib/use-media-query';

interface Step {
  id: string;
  icon: LucideIcon;
  title: string;
  body: string;
}

function guideSteps(): Step[] {
  return [
    {
      id: 'what',
      icon: LibraryBig,
      title: tr('在这里模拟一次投稿和审稿'),
      body: tr(
        '「期刊与会议」是研协内置的几本模拟期刊和会议，规矩、表单和节奏都照真实刊会设置，编辑和评审由 AI 担任。课题组可以借它把投稿到发表走一遍；在这里发表不算正式出版。',
      ),
    },
    {
      id: 'pick',
      icon: Search,
      title: tr('先挑一个刊会'),
      body: tr(
        '在目录里看各刊会的方向、栏目和作者须知。会议和论坛按届收稿，刊会页面上写着当前开放的是哪一轮、截止到哪天。',
      ),
    },
    {
      id: 'submit',
      icon: FilePenLine,
      title: tr('按刊规准备材料，正式投稿'),
      body: tr(
        '从刊会的投稿入口上传原稿或填写会议提案，补齐必填项，请合著者确认署名。核准送审副本后正式投稿，拿到稿号和回执。',
      ),
    },
    {
      id: 'review',
      icon: MailOpen,
      title: tr('读审稿意见，修回直到发表'),
      body: tr(
        '编辑初筛、外审的决定和评审意见都以来信寄到「我的稿件」。在那里逐点答复、提交修订稿，录用后确认校样就能发表。',
      ),
    },
  ];
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function PressGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      size="sm"
      bare
      title={tr('期刊与会议使用指南')}
    >
      {open && <GuideSteps onClose={onClose} />}
    </Dialog>
  );
}

function GuideSteps({ onClose }: { onClose: () => void }) {
  const steps = guideSteps();
  const total = steps.length;
  const [index, setIndex] = useState(0);
  const { variants } = useMotionPreset();
  const mobile = useIsMobile();
  const bodyId = useId();
  const step = steps[index];
  const isLast = index === total - 1;
  const buttonSize = mobile ? 'lg' : 'sm';

  // ← / → 切换步骤
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIndex((i) => Math.min(total - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [total]);

  if (!step) return null;
  const Icon = step.icon;
  return (
    <div className="p-5 sm:p-6" data-press-guide="">
      <div className="flex items-start gap-3">
        <motion.span
          key={step.id}
          aria-hidden
          variants={variants.scaleIn}
          initial="hidden"
          animate="visible"
          className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text"
        >
          <Icon size={20} strokeWidth={1.75} />
        </motion.span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-caption text-fg-subtle tabular-nums">
            {tr('期刊与会议 · 第 {value} 步，共 {total} 步', { value: index + 1, total })}
          </p>
          <motion.h3
            key={step.id}
            variants={variants.fadeIn}
            initial="hidden"
            animate="visible"
            className="mt-0.5 text-h3 text-pretty text-fg"
          >
            {step.title}
          </motion.h3>
        </div>
        <IconButton label={tr('关闭指南')} size="sm" className="-mt-1 -mr-2" onClick={onClose}>
          <X strokeWidth={1.75} aria-hidden />
        </IconButton>
      </div>

      <motion.p
        key={step.id}
        id={bodyId}
        aria-live="polite"
        variants={variants.fadeIn}
        initial="hidden"
        animate="visible"
        className="mt-3 min-h-[4.5rem] text-body text-pretty text-fg-muted"
      >
        {step.body}
      </motion.p>

      <div aria-hidden className="mt-4 flex items-center justify-center gap-1.5">
        {steps.map((s, i) => (
          <span
            key={s.id}
            data-step-dot={i === index ? 'current' : ''}
            className={cn(
              'h-1.5 rounded-full transition-[width,background-color] duration-(--dur-base) ease-(--ease-standard) motion-reduce:transition-none',
              i === index ? 'w-5 bg-accent' : 'w-1.5 bg-line-strong',
            )}
          />
        ))}
      </div>

      <div className={cn('flex items-center gap-2', mobile ? 'mt-5' : 'mt-4')}>
        {!isLast && (
          <Button
            variant="ghost"
            size={buttonSize}
            onClick={onClose}
            className={cn('-ml-2', mobile && 'h-11 px-3')}
          >
            {tr('跳过')}
          </Button>
        )}
        <span className="flex-1" />
        {index > 0 && (
          <Button
            variant="secondary"
            size={buttonSize}
            onClick={() => setIndex(index - 1)}
            leftIcon={mobile ? undefined : <ArrowLeft strokeWidth={1.75} aria-hidden />}
            className={cn(mobile && 'h-11 px-3.5')}
          >
            {tr('上一步')}
          </Button>
        )}
        <Button
          variant="primary"
          size={buttonSize}
          data-autofocus
          onClick={isLast ? onClose : () => setIndex(index + 1)}
          rightIcon={isLast || mobile ? undefined : <ArrowRight strokeWidth={1.75} aria-hidden />}
          className={cn(mobile && 'h-11 px-4')}
        >
          {isLast ? tr('知道了') : tr('下一步')}
        </Button>
      </div>
    </div>
  );
}
