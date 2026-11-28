import type { MessageDelivery, MessageMention } from '@srh/shared';
import { useMemberMentions } from './MemberMentionMenu';
import {
  forwardRef,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '@/lib/cn';
import { tr } from '@/lib/i18n';
import { useMotionPreset } from '@/lib/motion';
import { captureFlight, launchFlight, type FlightSnapshot } from '@/lib/send-flight';

export interface ComposerSubmit {
  body: string;
  mentions?: MessageMention[];
  fileIds?: string[];
  /** false = 团队讨论：仅成员可见，不进入智能体上下文 */
  agentVisible: boolean;
  /** agent 正在工作时的送达方式（插话 / 排队）；不传 = 插话 */
  delivery?: MessageDelivery;
}

export interface ComposerProps {
  mentionProjectId?: string | undefined;
  initialMentions?: MessageMention[];
  mentionDraftKey?: string | undefined;
  onInputSelect?: (() => void) | undefined;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (message: ComposerSubmit) => void;
  placeholder?: string;
  disabled?: boolean;
  sendDisabled?: boolean;
  hasAttachments?: boolean;
  onAddFiles?: ((files: FileList) => void) | undefined;
  className?: string;
  /** 读屏标签 */
  label?: string;
  channel?: 'agent' | 'team';
  /** 输入时回调（上报 typing） */
  onTyping?: () => void;
  /** 不吸底（嵌在页面中间用） */
  inline?: boolean;
  /**
   * 发送时输入框里的字飞成消息气泡（lib/send-flight.ts）。默认：吸底的聊天输入框开启，
   * inline（编辑消息、新建会话）关闭；团队讨论这类 inline 聊天显式传 true。
   */
  flight?: boolean;
  /** agent 正在回复时显示“停止”按钮 */
  onStop?: (() => void) | undefined;
  /** 工具栏左侧的附加内容 */
  toolbar?: ReactNode;
  /** 输入框下方的提示（例如只读原因） */
  footnote?: ReactNode;
  /** 输入框正上方的常驻内容（持续目标条、用量提醒），与输入框同宽 */
  header?: ReactNode;
  /**
   * 输入框卡片里、文字上方的一行（agent 工作时的插话 / 排队）：和输入框是同一张卡片，
   * 不再在卡片外另起一块。放在附件列表和文字之前；自带上内边距，输入区不用跟着改。
   */
  cardHeader?: ReactNode;
  /** 浮在输入框上方的菜单（斜杠指令），相对表单定位 */
  menu?: ReactNode;
  /** 先于发送逻辑处理按键；调用 preventDefault 后不再发送 */
  onInputKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** 给 textarea 的组合框属性（菜单打开时的 aria-activedescendant 等） */
  inputAria?: {
    role?: 'combobox';
    'aria-expanded'?: boolean;
    'aria-controls'?: string;
    'aria-activedescendant'?: string;
    'aria-autocomplete'?: 'list';
  };
}

/**
 * 聊天输入（STYLE §6 Composer）：rounded-xl 白底卡片，自动增高到 40vh；
 * Enter 发送、Shift+Enter 换行，输入法组合中不发送；有内容时发送按钮从 subtle 变 accent。
 */
const PlainComposer = forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer(
  {
    value,
    onChange,
    onSubmit,
    placeholder = tr('向协调者描述需求…'),
    disabled,
    sendDisabled,
    hasAttachments,
    onAddFiles,
    className,
    label = tr('给协调者的消息'),
    channel = 'agent',
    onTyping,
    inline,
    flight = !inline,
    onStop,
    toolbar,
    footnote,
    menu,
    header,
    cardHeader,
    onInputKeyDown,
    inputAria,
    onInputSelect,
  },
  forwardedRef,
) {
  const inputId = useId();
  const hintId = useId();
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  /** 按下发送时记下的文字和位置；输入框真的清空的那次渲染里起飞（未清空 = 发送被拦下，不飞） */
  const pendingFlight = useRef<{ snap: FlightSnapshot; at: number } | null>(null);
  const sideChat = channel === 'team';
  const hasContent = value.trim().length > 0 || Boolean(hasAttachments);
  const canSend = hasContent && !disabled && !sendDisabled;
  /** agent 在工作且输入框里没东西：发送的位置换成停止 */
  const showStop = Boolean(onStop) && !hasContent;
  const motionPreset = useMotionPreset();

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
    const pending = pendingFlight.current;
    if (pending && !value.trim()) {
      pendingFlight.current = null;
      // 同一帧、绘制之前放下替身：输入框清空和文字留在原位是同一帧，没有空白闪一下
      if (performance.now() - pending.at < 600) {
        launchFlight(pending.snap);
        // 字还停在输入框里的那几帧，占位提示别和它叠在一起
        el.dataset.flying = '';
        window.setTimeout(() => delete el.dataset.flying, 320);
      }
    }
  }, [value]);

  useImperativeHandle(forwardedRef, () => innerRef.current as HTMLTextAreaElement, []);

  const submit = () => {
    if (!canSend) return;
    const snap = flight ? captureFlight(innerRef.current, formRef.current, value) : null;
    pendingFlight.current = snap ? { snap, at: performance.now() } : null;
    onSubmit({ body: value.trim(), agentVisible: !sideChat });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onInputKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key !== 'Enter' || e.shiftKey) return;
    // 输入法组合中（含 Safari 组合结束那一下的 229）不发送
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submit();
  };

  const onFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  return (
    <div
      className={cn(
        !inline && [
          'sticky bottom-0 z-sticky bg-linear-to-t from-canvas from-60% to-transparent px-4 pt-5 md:px-6',
          // 手机上标签栏在下面时安全区归它（--safe-bottom 为 0），只留 12px
          'pb-[max(var(--safe-bottom),0.75rem)] md:pb-6',
        ],
        className,
      )}
    >
      {header && (
        <div className="@container/composer-head mx-auto mb-2 flex w-full max-w-(--feed-max) min-w-0 flex-col gap-2">
          {header}
        </div>
      )}
      <form
        ref={formRef}
        onPaste={(e) => {
          if (disabled || !onAddFiles || !e.clipboardData.files.length) return;
          e.preventDefault();
          onAddFiles(e.clipboardData.files);
        }}
        onDragOver={(e) => {
          if (onAddFiles && e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!onAddFiles || !e.dataTransfer.files.length) return;
          e.preventDefault();
          if (!disabled) onAddFiles(e.dataTransfer.files);
        }}
        onSubmit={onFormSubmit}
        className={cn(
          '@container/composer relative mx-auto w-full max-w-(--feed-max) rounded-xl border bg-surface shadow-sm',
          'transition-[border-color,box-shadow] duration-(--dur-fast) ease-(--ease-standard)',
          'focus-within:border-line-strong focus-within:shadow-md',
          'border-line',
        )}
      >
        {cardHeader}
        {menu}
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <textarea
          ref={innerRef}
          {...inputAria}
          id={inputId}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-describedby={hintId}
          onChange={(e) => {
            onChange(e.target.value);
            onTyping?.();
          }}
          onSelect={onInputSelect}
          onKeyDown={onKeyDown}
          className={cn(
            'block max-h-[40vh] min-h-12 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-prose text-fg',
            'placeholder:text-fg-subtle focus-visible:outline-none disabled:cursor-not-allowed',
            'data-flying:placeholder:text-transparent',
          )}
        />
        {/*
          工具行按 Composer 自身宽度（容器查询 @…/composer）排版，而不是按视口：
          放进 320–400px 的辅助面板时，左侧工具收成图标并可截断，发送 / 停止按钮永远完整可见；
          快捷键提示只在足够宽时出现（读屏始终可读）。
        */}
        <div className="flex min-w-0 items-center gap-1 px-2 pt-1 pb-2">
          <div className="-my-1 -ml-1 flex min-w-0 flex-1 items-center gap-0.5 overflow-x-clip py-1 pl-1 @sm/composer:gap-1">
            {toolbar}
          </div>

          <span
            id={hintId}
            className="sr-only shrink-0 pr-1 text-caption font-normal whitespace-nowrap text-fg-subtle @min-[42rem]/composer:not-sr-only"
          >
            {tr('Enter 发送 · Shift + Enter 换行')}
          </span>

          {/*
            发送 / 停止共用一个位置（不再并排挤在一起）：agent 在工作、输入框是空的 → 停止；
            一打字 → 同一位置换成发送。两个按钮叠在同一格里互相缩放淡入，隐藏的那个 inert（点不到、读屏读不到）。
            有字时想停止：清空输入框就会换回停止（也可以发 /stop）。
            动画放在外层格子上，按钮自己的悬停 / 按下样式不受内联 opacity / transform 影响。
          */}
          <div className="grid shrink-0 *:col-start-1 *:row-start-1">
            {onStop && (
              <motion.div
                inert={!showStop}
                aria-hidden={!showStop || undefined}
                className={cn(!showStop && 'pointer-events-none')}
                variants={motionPreset.variants.swapIn}
                initial={false}
                animate={showStop ? 'visible' : 'hidden'}
                data-slot="stop"
              >
                <button
                  type="button"
                  aria-label={tr('停止智能体回复')}
                  title={tr('停止智能体回复')}
                  onClick={onStop}
                  className="press grid size-8 shrink-0 cursor-pointer place-items-center rounded-md bg-fg text-fg-inverse shadow-xs transition-opacity duration-(--dur-fast) hover:opacity-85 max-md:size-10"
                >
                  <Square size={12} strokeWidth={2.5} fill="currentColor" aria-hidden />
                </button>
              </motion.div>
            )}
            <motion.div
              inert={showStop}
              aria-hidden={showStop || undefined}
              className={cn(showStop && 'pointer-events-none')}
              variants={motionPreset.variants.swapIn}
              initial={false}
              animate={showStop ? 'hidden' : 'visible'}
              data-slot="send"
            >
              <button
                type="submit"
                aria-label={tr('发送')}
                disabled={!canSend}
                className={cn(
                  'press grid size-8 shrink-0 place-items-center rounded-md max-md:size-10',
                  'transition-colors duration-(--dur-fast) ease-(--ease-standard)',
                  canSend
                    ? 'cursor-pointer bg-accent-solid text-accent-fg shadow-xs hover:bg-accent-solid-hover'
                    : 'cursor-not-allowed bg-subtle text-fg-subtle',
                )}
              >
                <ArrowUp size={16} strokeWidth={2} aria-hidden />
              </button>
            </motion.div>
          </div>
        </div>
      </form>
      {footnote && (
        <p className="mx-auto mt-2 max-w-(--feed-max) text-center text-caption font-normal text-fg-subtle">
          {footnote}
        </p>
      )}
    </div>
  );
});

const MentionComposer = forwardRef<HTMLTextAreaElement, ComposerProps>(
  function MentionComposer(props, ref) {
    const input = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => input.current as HTMLTextAreaElement, []);
    const mention = useMemberMentions({
      pid: props.mentionProjectId,
      value: props.value,
      initial: props.initialMentions,
      draftKey: props.mentionDraftKey,
      onChange: props.onChange,
      input,
    });
    return (
      <PlainComposer
        {...props}
        ref={input}
        onChange={mention.change}
        onInputSelect={mention.onSelect}
        inputAria={mention.aria ?? props.inputAria}
        menu={mention.menu ?? props.menu}
        onInputKeyDown={(event) => {
          mention.onKeyDown(event);
          if (!event.defaultPrevented) props.onInputKeyDown?.(event);
        }}
        onSubmit={(message) => {
          const mentions = mention.mentions();
          props.onSubmit({ ...message, ...(mentions.length ? { mentions } : {}) });
        }}
      />
    );
  },
);
export const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(
  function Composer(props, ref) {
    return props.mentionProjectId ? (
      <MentionComposer {...props} ref={ref} />
    ) : (
      <PlainComposer {...props} ref={ref} />
    );
  },
);
