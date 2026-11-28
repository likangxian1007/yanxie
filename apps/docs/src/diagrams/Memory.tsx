import { motion } from 'motion/react';
import { DiagramFrame } from './frame';
import { useBi } from './hooks';
import type { Bi } from './types';

/**
 * 项目记忆注入（agents/runtime/context.ts renderMemory：MEMORY_EXTRA_FILES = 6、MEMORY_FILE_BYTES = 4096；
 * budget.ts：memory = min(6000, 6% prompt)）与写回（modules/memory/service.ts 的版本号比较）。
 * 文件名与 token 数是示意。
 */
type Kind = 'user' | 'feedback' | 'project' | 'reference';
interface MemFile {
  path: string;
  kind: Kind;
  age: Bi;
  /** 排序用：越小越新 */
  ageRank: number;
  /** 截到 4KB 后大约占多少 token（示意） */
  tokens: number;
}

const BUDGET = 6000;
const INDEX_TOKENS = 1800;
const RANK: Record<Kind, number> = { user: 0, feedback: 0, project: 1, reference: 2 };

const FILES: MemFile[] = [
  {
    path: 'methods-decisions.md',
    kind: 'project',
    age: { zh: '2 天前', en: '2d ago' },
    ageRank: 3,
    tokens: 900,
  },
  {
    path: 'zhang-prefs.md',
    kind: 'user',
    age: { zh: '5 天前', en: '5d ago' },
    ageRank: 4,
    tokens: 400,
  },
  {
    path: 'citation-style.md',
    kind: 'feedback',
    age: { zh: '1 天前', en: '1d ago' },
    ageRank: 2,
    tokens: 300,
  },
  {
    path: 'datasets.md',
    kind: 'reference',
    age: { zh: '今天', en: 'today' },
    ageRank: 0,
    tokens: 700,
  },
  {
    path: 'baselines.md',
    kind: 'project',
    age: { zh: '今天', en: 'today' },
    ageRank: 0,
    tokens: 1100,
  },
  {
    path: 'li-prefs.md',
    kind: 'user',
    age: { zh: '3 小时前', en: '3h ago' },
    ageRank: 1,
    tokens: 350,
  },
  {
    path: 'repo.md',
    kind: 'reference',
    age: { zh: '1 周前', en: '1w ago' },
    ageRank: 5,
    tokens: 200,
  },
  {
    path: 'exp-notes.md',
    kind: 'project',
    age: { zh: '1 周前', en: '1w ago' },
    ageRank: 5,
    tokens: 1300,
  },
];

const SORTED = [...FILES].sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.ageRank - b.ageRank);

/** 逐个放入，放不下就停 */
const FILLED = (() => {
  let used = INDEX_TOKENS;
  const out: { file: MemFile; start: number; fits: boolean }[] = [];
  let stopped = false;
  for (const f of SORTED.slice(0, 6)) {
    const fits = !stopped && used + f.tokens <= BUDGET;
    if (!fits) stopped = true;
    out.push({ file: f, start: used, fits });
    if (fits) used += f.tokens;
  }
  return out;
})();
const PLACED = FILLED.filter((f) => f.fits).length;

const STEPS: { caption: Bi; ms?: number }[] = [
  {
    caption: {
      zh: '项目记忆是一组 Markdown 文件，协调者、线程和个人 agent 共享同一份。每轮组装 system 时挑一部分放进 <memory>，上限 min(6000, prompt 的 6%) token，默认窗口下就是 6000。',
      en: 'Project memory is a set of Markdown files shared by the coordinator, threads and personal agents. Each turn part of it goes into <memory>, capped at min(6000, 6% of the prompt) tokens: 6000 with the default window.',
    },
    ms: 3400,
  },
  {
    caption: {
      zh: '索引 MEMORY.md 永远在、全文注入，让 agent 知道还有哪些文件、何时该读；但它最多占一半预算，防止把别的文件挤光。',
      en: 'The MEMORY.md index is always injected in full, so the agent knows which files exist and when to read them; but it takes at most half the budget so it cannot crowd out the rest.',
    },
  },
  {
    caption: {
      zh: '其余文件排序：user / feedback（成员偏好和纠正）最先，project（项目事实与决定）其次，reference（资源位置）最后；同一级按最近更新。',
      en: 'The other files are ranked: user / feedback (preferences and corrections) first, project (facts and decisions) next, reference (where things live) last; within a rank, most recently updated first.',
    },
    ms: 3400,
  },
  {
    caption: {
      zh: '取排在前面的最多 6 个，每个只取前 4096 字节，逐个放入；遇到放不下的就停，不跳过去找更小的，结果可预期。剩下的写一句「另有 N 个记忆文件未展开」。',
      en: 'Take at most the first 6, each cut to its first 4096 bytes, and add them in order; stop at the first that does not fit rather than hunting for smaller ones. The rest become “N more memory files not shown”.',
    },
    ms: 3600,
  },
  {
    caption: {
      zh: 'agent 用 memory_write 写回时带上它读到的版本号：恰好是当前版本才原子更新并加 1，否则 409 version_conflict，拿最新内容合并后再写。这一轮写的，下一轮才出现在 <memory> 里。',
      en: 'memory_write carries the version the agent read: only if it is still current does the row update atomically and bump the version; otherwise 409 version_conflict, and the agent merges the latest and retries. Writes show up in <memory> from the next turn.',
    },
    ms: 3600,
  },
];

export function Memory() {
  return (
    <DiagramFrame
      title={{ zh: '项目记忆怎样进上下文', en: 'How memory reaches the prompt' }}
      steps={STEPS}
    >
      {(s) => <Body step={s.step} narrow={s.narrow} reduced={s.reduced} />}
    </DiagramFrame>
  );
}

const KIND_STYLE: Record<Kind, string> = {
  user: 'border-accent/50 text-agent',
  feedback: 'border-accent/50 text-agent',
  project: 'border-line-strong text-fg',
  reference: 'border-line text-faint',
};

const pct = (k: number) => `${(k / BUDGET) * 100}%`;

function Body({ step, narrow, reduced }: { step: number; narrow: boolean; reduced: boolean }) {
  const tr = useBi();
  const sorted = step >= 2;
  const files = sorted ? SORTED : FILES;
  const filling = step >= 3;
  const ease = [0.16, 1, 0.3, 1] as const;

  return (
    <div className={narrow ? 'px-3 py-4' : 'px-5 py-5'}>
      {/* 预算条 */}
      <div className="relative mb-1 flex justify-between font-mono text-[11px] text-faint">
        <span>0</span>
        <span
          className="absolute -translate-x-1/2 transition-opacity duration-500"
          style={{ left: '50%', opacity: step >= 1 ? 1 : 0 }}
        >
          {tr({ zh: '一半 3000', en: 'half 3000' })}
        </span>
        <span>6000 tok</span>
      </div>
      <div className="relative h-10 overflow-hidden rounded-lg border border-line-strong bg-canvas">
        <div
          className="absolute inset-y-0 left-0 flex items-center overflow-hidden px-2"
          style={{
            width: pct(INDEX_TOKENS),
            background: 'color-mix(in srgb, var(--color-accent) 22%, var(--color-canvas))',
            transformOrigin: 'left',
            transform: step >= 1 ? 'none' : 'scaleX(0)',
            transition: `transform ${reduced ? 0 : 0.7}s cubic-bezier(.16,1,.3,1)`,
          }}
        >
          <span className="truncate font-mono text-[11px] text-agent">MEMORY.md</span>
        </div>
        {FILLED.map((f, i) =>
          f.fits ? (
            <div
              key={f.file.path}
              className="absolute inset-y-0"
              style={{
                left: pct(f.start),
                width: pct(f.file.tokens),
                background:
                  f.file.kind === 'project'
                    ? 'color-mix(in srgb, var(--color-accent) 9%, var(--color-canvas))'
                    : 'color-mix(in srgb, var(--color-accent) 15%, var(--color-canvas))',
                boxShadow: 'inset 1px 0 0 var(--color-canvas)',
                transformOrigin: 'left',
                transform: filling ? 'none' : 'scaleX(0)',
                opacity: filling ? 1 : 0,
                transition: `transform ${reduced ? 0 : 0.6}s cubic-bezier(.16,1,.3,1) ${
                  reduced ? 0 : 0.15 + i * 0.28
                }s, opacity .3s ease ${reduced ? 0 : 0.15 + i * 0.28}s`,
              }}
            />
          ) : null,
        )}
        <div
          aria-hidden
          className="absolute inset-y-0 border-l-2 border-dashed border-warning transition-opacity duration-500"
          style={{ left: '50%', opacity: step === 1 ? 1 : 0 }}
        />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted">
        <span>
          {tr({
            zh: '<memory> 上限 = min(6000, 6% prompt)',
            en: '<memory> cap = min(6000, 6% prompt)',
          })}
        </span>
        <span
          className="text-warning transition-opacity duration-500"
          style={{ opacity: step >= 3 ? 1 : 0 }}
        >
          {tr({
            zh: `放入 ${PLACED} 个 · 另有 ${FILES.length - PLACED} 个未展开`,
            en: `${PLACED} added · ${FILES.length - PLACED} not shown`,
          })}
        </span>
      </div>

      {/* 文件列表 */}
      <ul className={`mt-4 grid gap-1.5 ${narrow ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {files.map((f) => {
          const idx = SORTED.indexOf(f);
          const fill = FILLED.find((x) => x.file === f);
          const status: 'in' | 'stop' | 'out' | null = !filling
            ? null
            : fill?.fits
              ? 'in'
              : fill
                ? 'stop'
                : 'out';
          return (
            <motion.li
              key={f.path}
              layout={!reduced}
              transition={{ duration: 0.6, ease }}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-[border-color,opacity] duration-500 ${
                status === 'in' ? 'border-accent/60' : 'border-line'
              }`}
              style={{
                background: 'var(--color-canvas)',
                opacity: status === 'out' ? 0.45 : 1,
              }}
            >
              <span
                className="w-4 shrink-0 text-right font-mono text-[11px] text-faint transition-opacity duration-500"
                style={{ opacity: sorted ? 1 : 0 }}
              >
                {idx + 1}
              </span>
              <span
                className={`shrink-0 rounded border px-1 font-mono text-[10.5px] leading-4 ${KIND_STYLE[f.kind]}`}
              >
                {f.kind}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{f.path}</span>
              <span className="shrink-0 text-[11px] text-faint">{tr(f.age)}</span>
              {status && (
                <span
                  className={`shrink-0 text-[11px] ${
                    status === 'in'
                      ? 'text-agent'
                      : status === 'stop'
                        ? 'text-warning'
                        : 'text-faint'
                  }`}
                >
                  {status === 'in'
                    ? tr({ zh: '放入', en: 'in' })
                    : status === 'stop'
                      ? tr({ zh: '放不下', en: 'no room' })
                      : tr({ zh: '未展开', en: 'listed' })}
                </span>
              )}
            </motion.li>
          );
        })}
      </ul>

      {/* 写回 */}
      <div
        className="mt-3 grid gap-1.5 transition-opacity duration-500 sm:grid-cols-2"
        style={{ opacity: step >= 4 ? 1 : 0.35 }}
      >
        <div
          className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11.5px] ${
            step >= 4 ? 'border-success/60' : 'border-line'
          }`}
        >
          <span className="text-fg">memory_write(baseVersion: 3)</span>
          <span className="text-success"> → version 4</span>
        </div>
        <div
          className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11.5px] ${
            step >= 4 ? 'border-danger/60' : 'border-line'
          }`}
        >
          <span className="text-fg">memory_write(baseVersion: 3)</span>
          <span className="text-danger"> → 409</span>
        </div>
      </div>
    </div>
  );
}
