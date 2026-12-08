import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, NotebookText, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { BuildStep } from '@srh/shared';
import { cn } from '@/lib/cn';
import { useMotionPreset } from '@/lib/motion';
import { useElementSize } from '../shared/dom';
import type { SlideRef } from './model/deck';
import { useSlide } from './model/hooks';
import type { DeckInfo } from './model/types';
import { AnimatedSlide } from './render/AnimatedSlide';
import {
  animateTracked,
  applyStatic,
  findEl,
  cancelAll,
  playMorph,
  playStep,
  slideSteps,
  stepContext,
} from './render/buildPlayer';
import {
  DEFAULT_PAGE_TRANSITION,
  defaultTransitionKeyframes,
  fxDuration,
  transitionKeyframes,
} from './render/motionFx';
import { tr } from '@/lib/i18n';

interface PresenterProps {
  slides: SlideRef[];
  deck: DeckInfo;
  startIndex: number;
  onClose: (lastIndex: number) => void;
}

/**
 * 放映：全屏（Fullscreen API，失败时就是 fixed 覆盖层）黑底居中画布。
 * ←/→/空格/PageUp/PageDown/点击翻页，Home/End 首尾，N 切换演讲者备注，P 暂停 / 继续计时，R 计时归零，Esc 退出。
 * 只用 token：背景在亮色主题取 --fg（近黑）、暗色主题取 --canvas（近黑），用 light-dark() 选择。
 *
 * 动画：状态只有 {页码 index, 已播步数 done}。「下一步」先播这一页还没播的动画步骤，播完再翻页；
 * 翻页时新旧两页叠成两层播放切换效果（旧页播完再卸载），进入后自动播第 0 步（如果是自动的）。
 * 「上一步」倒退时不播动画，直接摆成目标状态；退回上一页时那一页显示为全部播完的样子。
 * 正在播的切换 / 步骤遇到新的按键会先立刻收尾，再处理按键；协作者改动当前页时只按进度重摆，不重播。
 */
const STAGE_BG = 'light-dark(var(--fg), var(--canvas))';
const STAGE_FG = 'light-dark(var(--fg-inverse), var(--fg))';

/** 步骤指示点最多显示这么多个，再多就不显示（只是个轻量提示） */
const MAX_STEP_DOTS = 12;

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 放映计时：开始放映就走，可暂停 / 继续 / 归零 */
function useTimer() {
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  useEffect(() => {
    if (!running) return;
    // 每次跳动按真实流逝的时间累加（标签页在后台时计时器变慢也不会少算）
    let last = Date.now();
    const t = window.setInterval(() => {
      const now = Date.now();
      const d = now - last;
      last = now;
      setElapsed((e) => e + d);
    }, 250);
    return () => window.clearInterval(t);
  }, [running]);
  return {
    elapsed,
    running,
    toggle: () => setRunning((r) => !r),
    reset: () => setElapsed(0),
  };
}

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

/** 系统「减少动态效果」设置（跟随变化） */
function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(REDUCED_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(REDUCED_QUERY);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

function NotesText({ slide, deck }: { slide: SlideRef; deck: DeckInfo }) {
  const model = useSlide(slide, deck);
  return <>{model?.notes.trim() || tr('这一页没有备注。')}</>;
}

interface Nav {
  index: number;
  /** 已播放的步数；可能大于这一页的步数（Infinity = 全部播完），用时取 min */
  done: number;
  /** 正在切走的页：切换动画期间与当前页叠放，播完卸载 */
  from: SlideRef | null;
  /** 倒退翻页（切换效果镜像） */
  back: boolean;
  /** 每次翻页 +1：区分「进入新页」和「同一页重渲染（协作编辑）」 */
  seq: number;
}

export function Presenter({ slides, deck, startIndex, onClose }: PresenterProps) {
  const timer = useTimer();
  const timerRef = useRef(timer);
  useEffect(() => {
    timerRef.current = timer;
  });
  const reduced = usePrefersReducedMotion();
  const [nav, setNav] = useState<Nav>(() => ({
    index: Math.max(0, Math.min(startIndex, slides.length - 1)),
    done: 0,
    from: null,
    back: false,
    seq: 0,
  }));
  const [showNotes, setShowNotes] = useState(false);
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [stageRef, stage] = useElementSize<HTMLDivElement>();
  const { variants } = useMotionPreset();

  const count = slides.length;
  const safeIndex = Math.min(nav.index, Math.max(0, count - 1));
  const slide = slides[safeIndex];
  // 切走的页按 id 找回（协作者增删页时页引用可能换了）；已被删掉就不再显示
  const fromRef =
    nav.from && nav.from.id !== slide?.id ? slides.find((s) => s.id === nav.from?.id) : undefined;
  const model = useSlide(slide, deck);
  const fromModel = useSlide(fromRef, deck);
  const steps = useMemo(() => (model ? slideSteps(model) : []), [model]);
  const done = Math.min(nav.done, steps.length);
  const minDone = steps[0]?.auto ? 1 : 0;

  const indexRef = useRef(safeIndex);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    indexRef.current = safeIndex;
    onCloseRef.current = onClose;
  });

  // 按页面比例适配舞台
  const pad = 48;
  const availW = Math.max(0, stage.width - pad * 2);
  const availH = Math.max(0, stage.height - pad * 2);
  const width = Math.min(availW, (availH * deck.width) / deck.height);
  const pageH = (width * deck.height) / deck.width;
  const ready = width > 0;

  // ---------------------------------------------------------------- 放映控制（命令式，只读 ref）

  /** 当前页 / 切走页两层的外壳（切换动画作用在外壳上，元素动画在里面找 [data-el]） */
  const curLayer = useRef<HTMLDivElement | null>(null);
  const outLayer = useRef<HTMLDivElement | null>(null);
  /** 最新的渲染值，给异步回调和按键处理读 */
  const live = useRef({
    slides,
    deck,
    model,
    fromModel,
    steps,
    nav,
    done,
    reduced,
    count,
    safeIndex,
  });
  /** 正在播的切换（token），null = 没有 */
  const trans = useRef<symbol | null>(null);
  /** 正在播的步骤（token） */
  const stepRun = useRef<symbol | null>(null);
  /** 进入页面时第 0 步是自动的，等切换播完再播 */
  const autoPending = useRef(false);
  /** 上一次摆放对应的 {seq, 页 id} */
  const applied = useRef<{ seq: number; id: string } | null>(null);
  /** 播放期间当前页的模型变过（协作编辑），播完后按进度重摆一次 */
  const staleStatic = useRef(false);

  /** 平滑切换时由形变直接带进来的元素：开场自动那一步跳过它们自己的进入动画 */
  const morphRevealed = useRef<Set<string>>(new Set());

  const runStep = (root: HTMLElement, step: BuildStep) => {
    const L = live.current;
    if (!L.model) return;
    const token = Symbol('step');
    stepRun.current = token;
    void playStep(root, step, stepContext(L.model, L.deck), L.reduced).then(() => {
      if (stepRun.current !== token) return;
      stepRun.current = null;
      if (staleStatic.current && curLayer.current) {
        staleStatic.current = false;
        applyStatic(curLayer.current, live.current.steps, live.current.done);
      }
    });
  };

  /** 切换结束（自然播完 play=true，或被打断 play=false）：卸载旧页，摆好新页，必要时播自动步骤 */
  const endTransition = (play: boolean) => {
    trans.current = null;
    staleStatic.current = false;
    const out = outLayer.current;
    if (out) cancelAll(out);
    const root = curLayer.current;
    const { steps: st, done: d } = live.current;
    const auto = autoPending.current;
    autoPending.current = false;
    if (root) {
      const first = st[0];
      const skip = morphRevealed.current;
      morphRevealed.current = new Set();
      if (auto && play && first) {
        applyStatic(root, st, 0);
        for (const id of skip) {
          const n = findEl(root, id);
          if (n) n.style.visibility = '';
        }
        const items = first.items.filter((i) => !(i.anim.kind === 'in' && skip.has(i.target.el)));
        runStep(root, { ...first, items });
      } else {
        applyStatic(root, st, auto ? Math.max(d, 1) : d);
      }
    }
    setNav((n) => (n.from ? { ...n, from: null } : n));
  };

  /** 正在播的切换 / 步骤立刻收尾到终态 */
  const settle = () => {
    if (trans.current) {
      endTransition(false);
      return;
    }
    if (stepRun.current) {
      stepRun.current = null;
      staleStatic.current = false;
      const root = curLayer.current;
      const { steps: st, done: d } = live.current;
      if (root) applyStatic(root, st, d);
    }
  };

  /** 进入新的一页（在新页挂载后的 layout effect 里调用） */
  const enter = (root: HTMLDivElement) => {
    const L = live.current;
    const m = L.model;
    if (!m) return;
    trans.current = null;
    stepRun.current = null;
    staleStatic.current = false;
    const seq = L.nav.seq;
    const auto = L.nav.done === 0 && L.steps[0]?.auto === true;
    applyStatic(root, L.steps, Math.min(L.nav.done, L.steps.length));
    autoPending.current = auto;
    if (auto) setNav((n) => (n.seq === seq && n.done === 0 ? { ...n, done: 1 } : n));

    const out = outLayer.current;
    const old = L.fromModel;
    if (!out || !old) {
      // 刚打开放映，或旧页已经不在了：没有切换
      endTransition(true);
      return;
    }
    const back = L.nav.back;
    // 切换效果属于「后面那一页」：前进用新页的，倒退用旧页的（镜像播放）
    const t = back ? old.transition : m.transition;
    const eff = t ?? DEFAULT_PAGE_TRANSITION;
    if (eff.type === 'none') {
      endTransition(true);
      return;
    }
    const token = Symbol('transition');
    trans.current = token;
    let run: Promise<unknown>;
    if (eff.type === 'morph') {
      // 开场自动进入的元素也参与匹配：匹配上的由形变带进来，不再各自淡入
      const first = auto ? L.steps[0] : undefined;
      const reveal = new Set(
        (first?.items ?? []).filter((i) => i.anim.kind === 'in').map((i) => i.target.el),
      );
      const res = playMorph(root, old, m, eff.dur, L.reduced, out, reveal);
      morphRevealed.current = res.revealed;
      run = res.done;
    } else {
      const fx = t
        ? transitionKeyframes(t, back, L.reduced)
        : defaultTransitionKeyframes(back, L.reduced);
      if (fx.exitOnTop) out.style.zIndex = '2';
      const duration = Math.max(1, fxDuration(eff.dur, L.reduced) * 1000);
      run = Promise.all([
        animateTracked(root, root, fx.enter.keyframes, {
          duration,
          easing: fx.enter.easing,
          fill: 'both',
        }),
        animateTracked(out, out, fx.exit.keyframes, {
          duration,
          easing: fx.exit.easing,
          fill: 'both',
        }),
      ]);
    }
    void run.then(() => {
      if (trans.current === token) endTransition(true);
    });
  };

  const go = (target: number, opts: { back: boolean; atEnd: boolean }) => {
    const L = live.current;
    if (target < 0 || target >= L.count || target === L.safeIndex) return;
    settle();
    const from = L.slides[L.safeIndex] ?? null;
    setNav((n) => ({
      index: target,
      done: opts.atEnd ? Infinity : 0,
      from,
      back: opts.back,
      seq: n.seq + 1,
    }));
  };

  const next = () => {
    settle();
    const L = live.current;
    const root = curLayer.current;
    const step = L.steps[L.done];
    if (step && root) {
      const d = L.done + 1;
      setNav((n) => ({ ...n, done: d }));
      runStep(root, step);
      return;
    }
    go(L.safeIndex + 1, { back: false, atEnd: false });
  };

  const prev = () => {
    settle();
    const L = live.current;
    const root = curLayer.current;
    const min = L.steps[0]?.auto ? 1 : 0;
    if (L.done > min && root) {
      const d = L.done - 1;
      setNav((n) => ({ ...n, done: d }));
      applyStatic(root, L.steps, d);
      return;
    }
    go(L.safeIndex - 1, { back: true, atEnd: true });
  };

  const ctl = useRef({ next, prev, go });

  // 先同步最新值（同一次提交里排在后面的 layout effect 会读到）
  useLayoutEffect(() => {
    live.current = { slides, deck, model, fromModel, steps, nav, done, reduced, count, safeIndex };
    ctl.current = { next, prev, go };
  });

  // 进入新页时播切换；同一页的模型变了（协作编辑）只按当前进度重摆
  useLayoutEffect(() => {
    const root = curLayer.current;
    if (!ready || !model || !root) return;
    const last = applied.current;
    applied.current = { seq: nav.seq, id: model.id };
    if (last && last.seq === nav.seq) {
      // 正在播：等播完再重摆（useSyncExternalStore 订阅后也会补一份新快照，不能因此打断刚开始的动画）
      if (trans.current || stepRun.current) staleStatic.current = true;
      else applyStatic(root, live.current.steps, live.current.done);
      return;
    }
    enter(root);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在换页 / 模型变化 / 舞台就绪时摆放，其余值从 live 读
  }, [model, nav.seq, ready]);

  // 卸载：让未完成的回调失效
  useEffect(
    () => () => {
      trans.current = null;
      stepRun.current = null;
    },
    [],
  );

  // 进入全屏；用户用浏览器自己的方式退出全屏时一起退出放映
  useEffect(() => {
    if (!rootEl) return;
    let entered = false;
    const onChange = () => {
      if (document.fullscreenElement === rootEl) entered = true;
      else if (entered) onCloseRef.current(indexRef.current);
    };
    document.addEventListener('fullscreenchange', onChange);
    if (typeof rootEl.requestFullscreen === 'function') {
      rootEl.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
        // 不支持或被拒绝：保持 fixed 覆盖层
      });
    }
    rootEl.focus();
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement === rootEl) void document.exitFullscreen().catch(() => {});
    };
  }, [rootEl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case ' ':
        case 'Enter':
          e.preventDefault();
          ctl.current.next();
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
        case 'Backspace':
          e.preventDefault();
          ctl.current.prev();
          break;
        case 'Home':
          e.preventDefault();
          ctl.current.go(0, { back: true, atEnd: false });
          break;
        case 'End':
          e.preventDefault();
          ctl.current.go(live.current.count - 1, { back: false, atEnd: false });
          break;
        case 'n':
        case 'N':
          e.preventDefault();
          setShowNotes((v) => !v);
          break;
        case 'p':
        case 'P':
          e.preventDefault();
          timerRef.current.toggle();
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          timerRef.current.reset();
          break;
        case 'Escape':
          e.preventDefault();
          onCloseRef.current(indexRef.current);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const layerStyle: CSSProperties = {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width,
    height: pageH,
    marginLeft: -width / 2,
    marginTop: -pageH / 2,
    // 翻转切换：转到背面的那一层不显示
    backfaceVisibility: 'hidden',
  };
  const atStart = safeIndex === 0 && done <= minDone;
  const atEnd = safeIndex >= count - 1 && done >= steps.length;
  const clickSteps = steps.length - minDone;

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={setRootEl}
      role="dialog"
      aria-modal="true"
      aria-label={tr('放映幻灯片')}
      tabIndex={-1}
      className="fixed inset-0 z-modal flex flex-col outline-none select-none"
      style={{ background: STAGE_BG, color: STAGE_FG }}
    >
      <div
        ref={stageRef}
        className="relative min-h-0 flex-1 cursor-pointer"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const back = e.clientX < rect.left + rect.width * 0.25;
          if (back) ctl.current.prev();
          else ctl.current.next();
        }}
      >
        <div className="absolute inset-0 overflow-hidden">
          {/* 切走的页在下（覆盖倒放等效果会临时把它提到上面），当前页在上；两层都按页 id 做 key，
              翻页时原来的当前页原地变成「切走的页」，DOM 和可见性状态都保留 */}
          {fromRef && fromModel && ready && (
            <div key={fromRef.id} ref={outLayer} aria-hidden style={{ ...layerStyle, zIndex: 0 }}>
              <AnimatedSlide
                model={fromModel}
                deck={deck}
                width={width}
                className="rounded-sm shadow-lg"
              />
            </div>
          )}
          {slide && model && ready && (
            <div key={slide.id} ref={curLayer} style={{ ...layerStyle, zIndex: 1 }}>
              <AnimatedSlide
                model={model}
                deck={deck}
                width={width}
                className="rounded-sm shadow-lg"
              />
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label={tr('退出放映')}
          onClick={(e) => {
            e.stopPropagation();
            onClose(safeIndex);
          }}
          className="absolute top-4 right-4 z-10 grid size-9 cursor-pointer place-items-center rounded-md opacity-50 transition-opacity duration-(--dur-fast) hover:opacity-100"
        >
          <X size={18} strokeWidth={1.75} aria-hidden />
        </button>
      </div>

      <AnimatePresence>
        {showNotes && slide && (
          <motion.div
            variants={variants.fadeUp}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="absolute inset-x-0 bottom-14 z-10 mx-auto w-[min(760px,calc(100%-32px))] rounded-lg border border-line bg-elevated/95 px-4 py-3 text-prose text-fg shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-1 text-caption text-fg-subtle">{tr('演讲者备注')}</p>
            <p className="max-h-40 overflow-y-auto whitespace-pre-wrap">
              <NotesText slide={slide} deck={deck} />
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex h-12 shrink-0 items-center gap-1.5 px-2 text-small whitespace-nowrap sm:gap-3 sm:px-4">
        <button
          type="button"
          aria-label={tr('上一页')}
          disabled={atStart}
          onClick={() => ctl.current.prev()}
          className="grid size-8 cursor-pointer place-items-center rounded-md opacity-60 hover:opacity-100 disabled:cursor-default disabled:opacity-20"
        >
          <ChevronLeft size={18} strokeWidth={1.75} aria-hidden />
        </button>
        <span className="shrink-0 tabular-nums opacity-80" aria-live="polite">
          {safeIndex + 1} / {count}
        </span>
        {clickSteps > 0 && clickSteps <= MAX_STEP_DOTS && (
          // 这一页的动画步骤：已播的点亮（只是提示，不进读屏）
          <span className="flex items-center gap-1" aria-hidden>
            {Array.from({ length: clickSteps }, (_, i) => (
              <span
                key={i}
                className={cn(
                  'size-1 rounded-full bg-current transition-opacity duration-(--dur-fast)',
                  i < done - minDone ? 'opacity-70' : 'opacity-20',
                )}
              />
            ))}
          </span>
        )}
        <button
          type="button"
          aria-label={tr('下一页')}
          disabled={atEnd}
          onClick={() => ctl.current.next()}
          className="grid size-8 cursor-pointer place-items-center rounded-md opacity-60 hover:opacity-100 disabled:cursor-default disabled:opacity-20"
        >
          <ChevronRight size={18} strokeWidth={1.75} aria-hidden />
        </button>
        <div
          className="relative mx-1 h-0.5 min-w-4 flex-1 overflow-hidden rounded-full sm:mx-2"
          style={{ background: 'color-mix(in oklab, currentColor 18%, transparent)' }}
        >
          <div
            className="absolute inset-0 origin-left rounded-full bg-accent transition-transform duration-(--dur-slow) ease-(--ease-out)"
            style={{ transform: `scaleX(${count ? (safeIndex + 1) / count : 0})` }}
          />
        </div>
        <button
          type="button"
          aria-pressed={showNotes}
          onClick={() => setShowNotes((v) => !v)}
          className={cn(
            'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 opacity-60 hover:opacity-100',
            showNotes && 'opacity-100',
          )}
        >
          <NotebookText size={16} strokeWidth={1.75} aria-hidden />
          <span className="hidden sm:inline">{tr('备注 ')}</span>
          <span className="sr-only sm:hidden">{tr('备注 ')}</span>
          <kbd className="hidden font-mono text-caption opacity-70 sm:inline">N</kbd>
        </button>
        <span className="flex items-center gap-1">
          <span
            className="hidden min-w-12 text-right tabular-nums opacity-80 sm:inline"
            aria-label={tr('已放映时间')}
            role="timer"
          >
            {formatElapsed(timer.elapsed)}
          </span>
          <button
            type="button"
            aria-label={timer.running ? tr('暂停计时') : tr('继续计时')}
            onClick={timer.toggle}
            className="grid size-8 cursor-pointer place-items-center rounded-md opacity-60 hover:opacity-100"
          >
            {timer.running ? (
              <Pause size={16} strokeWidth={1.75} aria-hidden />
            ) : (
              <Play size={16} strokeWidth={1.75} aria-hidden />
            )}
          </button>
          <button
            type="button"
            aria-label={tr('计时归零')}
            onClick={timer.reset}
            className="grid size-8 cursor-pointer place-items-center rounded-md opacity-60 hover:opacity-100"
          >
            <RotateCcw size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </span>
        <span className="hidden text-caption opacity-50 lg:inline">
          {tr('← → 翻页 · P 暂停计时 · Esc 退出')}
        </span>
      </div>
    </div>,
    document.body,
  );
}
