import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Eye, EyeOff, TriangleAlert } from 'lucide-react';
import { Button, Dialog, IconButton, Input, Tabs } from '@/components/ui';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { duration, ease, useMotionPreset } from '@/lib/motion';
import { tr } from '@/lib/i18n';
import { tierLabel, tierTitle } from '../format';
import { useCreateNode } from '../queries';
import type { ComputeNodeCreated, ComputeTier } from '../types';

type Os = 'windows' | 'linux';

/** 遮住时显示的占位：保留开头的算法名（如 ssh-ed25519），其余换成圆点，长度固定不泄露密钥长度。 */
export function maskSecret(text: string): string {
  const head = /^(ssh-[a-z0-9-]+|ecdsa-[a-z0-9-]+)\s/u.exec(text)?.[1];
  return `${head ? `${head} ` : ''}${'•'.repeat(32)}`;
}

/**
 * 只读代码块 + 复制按钮。secret 时默认遮住，旁边有眼睛按钮切换显示；
 * 无论是否遮住，复制的都是完整原文。revealed / onRevealedChange 可由外部控制（同一块里别的提示跟着一起遮）。
 */
export function CopyBlock({
  label,
  text,
  multiline,
  secret = false,
  revealed: revealedProp,
  onRevealedChange,
}: {
  label: string;
  text: string;
  multiline?: boolean;
  secret?: boolean;
  revealed?: boolean;
  onRevealedChange?: (revealed: boolean) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [revealedState, setRevealedState] = useState(false);
  const revealed = !secret || (revealedProp ?? revealedState);
  const setRevealed = (v: boolean) => {
    setRevealedState(v);
    onRevealedChange?.(v);
  };
  const { reduced } = useMotionPreset();
  const copy = async () => {
    if (await copyText(text)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <div className="relative rounded-md border border-line bg-subtle">
      <pre
        aria-label={label}
        className={cn(
          multiline
            ? 'max-h-56 overflow-auto p-3 font-mono text-caption whitespace-pre-wrap break-all text-fg'
            : 'overflow-x-auto p-2.5 font-mono text-caption whitespace-nowrap text-fg',
          secret ? 'pr-20' : 'pr-11',
        )}
      >
        <AnimatePresence initial={false} mode="wait">
          <motion.span
            key={revealed ? 'shown' : 'masked'}
            data-masked={revealed ? undefined : ''}
            initial={reduced ? false : { opacity: 0, filter: 'blur(4px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={reduced ? { opacity: 1 } : { opacity: 0, filter: 'blur(4px)' }}
            transition={{ duration: duration.fast, ease: ease.out }}
            className={cn(
              'inline-block max-w-full',
              !revealed && 'tracking-widest text-fg-muted select-none',
            )}
          >
            {revealed ? text : maskSecret(text)}
          </motion.span>
        </AnimatePresence>
      </pre>
      <div className="absolute top-1.5 right-1.5 flex gap-1">
        {secret && (
          <IconButton
            label={revealed ? tr('隐藏{label}', { label }) : tr('显示{label}', { label })}
            size="sm"
            aria-pressed={revealed}
            className="bg-surface"
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? <EyeOff /> : <Eye />}
          </IconButton>
        )}
        <IconButton
          label={copied ? tr('已复制') : tr('复制{label}', { label })}
          size="sm"
          className="bg-surface"
          onClick={copy}
        >
          {copied ? <Check className="text-success" /> : <Copy />}
        </IconButton>
      </div>
    </div>
  );
}

function commandsOf(r: ComputeNodeCreated): Record<Os, string> {
  return {
    windows: r.installCommands?.windows || r.installCommand,
    linux: r.installCommands?.linux || r.installCommand,
  };
}

const TIERS: ComputeTier[] = ['pc', 'private', 'cloud'];

export function AddNodeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [name, setName] = useState('');
  const [tier, setTier] = useState<ComputeTier>('pc');
  const [os, setOs] = useState<Os>('windows');
  const [result, setResult] = useState<ComputeNodeCreated | null>(null);
  const m = useCreateNode();

  const close = (v: boolean) => {
    onOpenChange(v);
    if (!v) {
      // 令牌只显示一次：关掉后清空
      window.setTimeout(() => {
        setResult(null);
        setName('');
        setTier('pc');
        m.reset();
      }, 200);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    m.mutate({ name: n, tier }, { onSuccess: (r) => setResult(r) });
  };

  if (result) {
    const cmds = commandsOf(result);
    return (
      <Dialog
        open={open}
        onOpenChange={close}
        size="md"
        title={tr('在「{name}」上启动节点', { name: result.node.name })}
        description={tr(
          '在那台机器上运行下面的命令。节点主动连回研协，校园网、家庭宽带后面也能接入。',
        )}
        footer={
          <Button variant="primary" onClick={() => close(false)}>
            {tr('完成')}
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-small text-warning">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>{tr('令牌只显示这一次，关闭后无法再查看。丢失时吊销该节点再重新添加。')}</p>
          </div>
          <div className="space-y-1.5">
            <div className="text-caption text-fg-subtle">{tr('节点令牌')}</div>
            <CopyBlock label={tr('节点令牌')} text={result.token} />
          </div>
          <div className="space-y-2">
            <Tabs
              aria-label={tr('操作系统')}
              variant="segmented"
              size="sm"
              layoutId="compute-install-os"
              value={os}
              onValueChange={setOs}
              items={[
                { value: 'windows', label: 'Windows' },
                { value: 'linux', label: 'Linux / macOS' },
              ]}
            />
            <p className="text-caption text-fg-subtle">
              {os === 'windows'
                ? tr('在 PowerShell 里运行（需要 Node.js 22+）：')
                : tr('在终端里运行（需要 Node.js 22+）：')}
            </p>
            <CopyBlock label={tr('启动命令')} text={cmds[os]} multiline />
          </div>
          <p className="text-caption text-fg-subtle">
            {tr('节点上线后会自动出现在拓扑里，并开始上报 CPU、核显、NPU 和 GPU 的占用。')}
          </p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      size="sm"
      title={tr('添加算力节点')}
      description={tr('给要接入的机器起个名字，生成节点令牌和启动命令。')}
      footer={
        <>
          <Button variant="secondary" onClick={() => close(false)}>
            {tr('取消')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="compute-add-node"
            disabled={!name.trim() || m.isPending}
          >
            {m.isPending ? tr('生成中…') : tr('生成令牌')}
          </Button>
        </>
      }
    >
      <form id="compute-add-node" onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="compute-node-name" className="block text-small font-medium text-fg">
            {tr('节点名称')}
          </label>
          <Input
            id="compute-node-name"
            autoFocus
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tr('例如：实验室的 AI PC')}
          />
        </div>
        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 text-small font-medium text-fg">{tr('所在层')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {TIERS.map((t) => (
              <label
                key={t}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 text-small text-fg has-checked:border-accent has-checked:bg-accent-soft max-md:min-h-11"
              >
                <input
                  type="radio"
                  name="compute-tier"
                  value={t}
                  checked={tier === t}
                  onChange={() => setTier(t)}
                  className="accent-(--accent)"
                />
                <span className="font-medium">{tierLabel(t)}</span>
                <span className="truncate text-fg-muted">{tierTitle(t)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {m.error && <p className="text-small text-danger">{(m.error as Error).message}</p>}
      </form>
    </Dialog>
  );
}
