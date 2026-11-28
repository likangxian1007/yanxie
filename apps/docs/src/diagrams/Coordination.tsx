import {
  AlarmClock,
  CircleHelp,
  Heart,
  MessageSquarePlus,
  PackageCheck,
  Reply,
  type LucideIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import { DiagramFrame } from './frame';
import { useBi } from './hooks';
import type { Bi } from './types';

/**
 * 协调者的分诊（prompts/coordinator.md 的分诊表；tools/messaging.ts；runtime/followups.ts、index.ts）。
 * 每一步来一种输入，右边亮起协调者会用的工具。
 */
type Action = 'start' | 'relay' | 'post' | 'react' | 'none';

interface Input {
  icon: LucideIcon;
  kind: Bi;
  text: Bi;
  /** 平台生成的唤醒（不是成员消息） */
  platform?: boolean;
  actions: Action[];
  note: Bi;
  caption: Bi;
  ms?: number;
}

const ACTIONS: { id: Action; name: string; what: Bi }[] = [
  { id: 'start', name: 'start_thread', what: { zh: '开新线程', en: 'Open a thread' } },
  { id: 'relay', name: 'message_thread', what: { zh: '转给原线程', en: 'Relay to thread' } },
  { id: 'post', name: 'post_message', what: { zh: '在协作台说话', en: 'Post in the hub' } },
  { id: 'react', name: 'react', what: { zh: '只回一个表情', en: 'Emoji only' } },
  { id: 'none', name: 'no_reply_needed', what: { zh: '不用说话', en: 'Nothing to say' } },
];

const INPUTS: Input[] = [
  {
    icon: MessageSquarePlus,
    kind: { zh: '新请求', en: 'New request' },
    text: { zh: '「帮我调研图对比学习的文献」', en: '“Survey graph contrastive learning”' },
    actions: ['start'],
    note: { zh: '先 check_conflicts · 自动记一条待办', en: 'check_conflicts first · auto to-do' },
    caption: {
      zh: '没有对应线程的新请求：先 check_conflicts 看有没有人在改同一处，再 start_thread 以成员原话为锚点开线程。服务端顺手记一条待办，原消息下出现线程卡片。',
      en: 'A new request with no matching thread: check_conflicts for overlapping work, then start_thread anchored on the member’s own words. The server also records a to-do, and a thread card appears under the message.',
    },
    ms: 3400,
  },
  {
    icon: Reply,
    kind: { zh: '跟进', en: 'Follow-up' },
    text: { zh: '「对比里也加上 MolCLR」', en: '“Include MolCLR in the comparison”' },
    actions: ['relay', 'post'],
    note: {
      zh: '带上原消息 · 已解决的线程自动重开',
      en: 'Cites the message · reopens if resolved',
    },
    caption: {
      zh: '已有线程在做这件事：用 message_thread 把这条消息转给那个线程（原话放在 context_message_ids 里，不复述），再 post 一行说明转到了哪里。线程已解决会被自动重开。',
      en: 'A thread already owns this: message_thread relays the message to it (the original goes in context_message_ids, not paraphrased), plus a one-line post saying where it went. A resolved thread is reopened.',
    },
    ms: 3400,
  },
  {
    icon: CircleHelp,
    kind: { zh: '关于项目的问题', en: 'Question about the project' },
    text: { zh: '「导师上次定了比几个基线？」', en: '“How many baselines did we agree on?”' },
    actions: ['post'],
    note: { zh: '读记忆或线程列表 · 附出处', en: 'Reads memory or threads · cites source' },
    caption: {
      zh: '记忆或当前状态就能回答的问题：读一两次（记忆、线程列表、项目搜索），直接在协作台 post 答案并附出处链接。协调者没有 reply，也从不在线程里发言。',
      en: 'Answerable from memory or current state: read once or twice (memory, thread list, project search) and post the answer in the hub with a source link. The coordinator has no reply tool and never speaks inside threads.',
    },
  },
  {
    icon: Heart,
    kind: { zh: '寒暄', en: 'Small talk' },
    text: { zh: '「谢谢！」', en: '“Thanks!”' },
    actions: ['react'],
    note: { zh: '👍 或 🙏，不发文字', en: '👍 or 🙏, no text' },
    caption: {
      zh: '谢谢、再见只回一个表情，不发文字。每条发给研协的成员消息，同一轮里都必须有一个回执：一条 post、一张线程卡片或一个反应。',
      en: 'Thanks and goodbyes get just an emoji. Every member message to the assistant must get a receipt in the same turn: a post, a thread card or a reaction.',
    },
  },
  {
    icon: PackageCheck,
    kind: { zh: '线程交付', en: 'Thread delivered' },
    text: { zh: 'thread-delivered', en: 'thread-delivered' },
    platform: true,
    actions: ['start', 'relay', 'none'],
    note: { zh: '同一线程合并 · 每小时 ≤ 6 次', en: 'Merged per thread · ≤ 6 / hour' },
    caption: {
      zh: '线程以 reply 交付后，平台给协调者写一条 thread-delivered 唤醒：计划里等它的下一阶段可以开始了就开线程或转达，别的线程要同步就转达，都不需要就 no_reply_needed。',
      en: 'When a thread delivers with reply, the platform wakes the coordinator with thread-delivered: start the next planned stage, relay to threads that must sync, or no_reply_needed if nothing is due.',
    },
    ms: 3600,
  },
  {
    icon: AlarmClock,
    kind: { zh: '停滞看守', en: 'Stall watch' },
    text: { zh: 'stalled-thread', en: 'stalled-thread' },
    platform: true,
    actions: ['relay', 'none'],
    note: { zh: '20 分钟无新步骤，或上一轮失败', en: 'No step for 20 min, or turn failed' },
    caption: {
      zh: '运行时每 30 秒巡检一次：线程 20 分钟没有新步骤或一轮失败，就给协调者发 stalled-thread。它用 message_thread 推一次；在等人回答决策卡时不出声。禁言了协调者的线程不发。',
      en: 'Every 30 s the runtime checks threads: no new step for 20 minutes, or a failed turn, sends stalled-thread to the coordinator. It nudges once with message_thread, stays quiet if a decision card awaits a person. Muted threads are skipped.',
    },
    ms: 3600,
  },
];

export function Coordination() {
  return (
    <DiagramFrame
      title={{ zh: '协调者的一次分诊', en: 'How the coordinator triages' }}
      steps={INPUTS}
    >
      {(s) => <Body step={s.step} narrow={s.narrow} reduced={s.reduced} />}
    </DiagramFrame>
  );
}

function Wire({
  narrow,
  step,
  reduced,
  delay = 0.25,
}: {
  narrow: boolean;
  step: number;
  reduced: boolean;
  delay?: number;
}) {
  return (
    <div
      aria-hidden
      className={`relative shrink-0 self-center ${narrow ? 'h-7 w-px' : 'h-px w-10'}`}
      style={{ background: 'var(--color-line-strong)' }}
    >
      {!reduced && (
        <motion.span
          key={step}
          className="absolute size-[7px] rounded-full bg-accent"
          style={narrow ? { left: -3, top: 0 } : { top: -3, left: 0 }}
          initial={narrow ? { y: -4, opacity: 0 } : { x: -4, opacity: 0 }}
          animate={
            narrow ? { y: [-4, 26], opacity: [0, 1, 1, 0] } : { x: [-4, 36], opacity: [0, 1, 1, 0] }
          }
          transition={{ duration: 0.9, delay, ease: [0.45, 0, 0.25, 1] }}
        />
      )}
    </div>
  );
}

function Body({ step, narrow, reduced }: { step: number; narrow: boolean; reduced: boolean }) {
  const tr = useBi();
  const cur = INPUTS[step]!;
  const on = new Set(cur.actions);

  const inputs = (
    <div className="grid min-w-0 flex-1">
      {INPUTS.map((inp, i) => {
        const Icon = inp.icon;
        const shown = i === step;
        return (
          <div
            key={i}
            aria-hidden={!shown}
            className="rounded-xl border border-line-strong bg-canvas px-3 py-2.5 [grid-area:1/1]"
            style={{
              opacity: shown ? 1 : 0,
              transform: shown ? 'none' : 'translateY(6px)',
              transition: shown
                ? 'opacity .4s ease .1s, transform .5s cubic-bezier(.16,1,.3,1) .1s'
                : 'opacity .15s ease, transform .15s ease',
            }}
          >
            <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <Icon className="size-3.5" strokeWidth={1.9} />
              {tr(inp.kind)}
              <span
                className={`ml-auto rounded-full border px-1.5 text-[11px] ${
                  inp.platform ? 'border-warning/50 text-warning' : 'border-line text-faint'
                }`}
              >
                {inp.platform
                  ? tr({ zh: '平台唤醒', en: 'Platform wake' })
                  : tr({ zh: '成员消息', en: 'Member' })}
              </span>
            </div>
            <div
              className={`mt-1.5 text-[13.5px] font-medium leading-5 ${inp.platform ? 'font-mono text-[12.5px]' : ''}`}
            >
              {tr(inp.text)}
            </div>
            <div className="mt-1 text-[11.5px] leading-4 text-faint">{tr(inp.note)}</div>
          </div>
        );
      })}
    </div>
  );

  const coord = (
    <div
      className={`flex shrink-0 flex-col items-center justify-center rounded-xl border border-accent px-3 py-2.5 text-center ${
        narrow ? 'w-full' : 'w-[118px]'
      }`}
      style={{ background: 'color-mix(in srgb, var(--color-accent) 10%, var(--color-canvas))' }}
    >
      <div className="text-[13.5px] font-medium">{tr({ zh: '协调者', en: 'Coordinator' })}</div>
      <div className="text-[11px] leading-4 text-muted">
        {tr({ zh: '每个项目一个 · 只派活', en: 'One per project · dispatches' })}
      </div>
    </div>
  );

  const actions = (
    <ul className={`flex min-w-0 flex-col gap-1.5 ${narrow ? '' : 'w-[218px] shrink-0'}`}>
      {ACTIONS.map((a) => {
        const lit = on.has(a.id);
        return (
          <li
            key={a.id}
            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-[5px] transition-[opacity,border-color,background-color,transform] duration-500 ${
              lit ? 'border-accent' : 'border-line'
            }`}
            style={{
              opacity: lit ? 1 : 0.45,
              background: lit
                ? 'color-mix(in srgb, var(--color-accent) 7%, var(--color-canvas))'
                : 'var(--color-canvas)',
              transform: lit ? 'translateX(3px)' : 'none',
            }}
          >
            <span className={`font-mono text-[12px] ${lit ? 'text-agent' : 'text-fg'}`}>
              {a.name}
            </span>
            <span className="truncate text-[11px] text-muted">{tr(a.what)}</span>
          </li>
        );
      })}
    </ul>
  );

  if (narrow)
    return (
      <div className="flex flex-col items-stretch px-3 py-4">
        {inputs}
        <div className="flex justify-center">
          <Wire narrow step={step} reduced={reduced} />
        </div>
        {coord}
        <div className="flex justify-center">
          <Wire narrow step={step + 100} reduced={reduced} delay={1} />
        </div>
        {actions}
      </div>
    );
  return (
    <div className="flex items-stretch gap-0 px-5 py-5">
      {inputs}
      <Wire narrow={false} step={step} reduced={reduced} />
      {coord}
      <Wire narrow={false} step={step + 100} reduced={reduced} delay={1} />
      {actions}
    </div>
  );
}
