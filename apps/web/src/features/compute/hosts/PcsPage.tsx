import { useQuery } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import { Cable, Laptop, Plus, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, EmptyState, Skeleton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { detectGateway } from '@/lib/local-gateway';
import { AddNodeDialog } from '../components/AddNodeDialog';
import { NodeCard } from '../components/NodeCard';
import { useComputeNodes } from '../queries';
import { DesktopPanel } from './DesktopPanel';
import { Panel, Stagger, SubHeader } from './ui';

/**
 * 我的电脑（docs/compute.md §5）：接入研协的个人电脑节点（Intel AI PC：CPU / 核显 / NPU）
 * 与本机网关。数据和模型留在本机，只有结果回到研协。
 */

function GatewayPanel() {
  const gw = useQuery({
    queryKey: ['compute', 'gateway-health'],
    queryFn: () => detectGateway(true),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const h = gw.data;
  return (
    <Panel
      title={tr('本机网关')}
      icon={Cable}
      actions={
        gw.isLoading ? null : h ? (
          <Badge tone="success">{tr('已连接')}</Badge>
        ) : (
          <Badge tone="neutral">{tr('未检测到')}</Badge>
        )
      }
    >
      {gw.isLoading ? (
        <Skeleton className="h-16" />
      ) : h ? (
        <div className="space-y-3">
          <p className="text-small text-fg-muted">
            {tr(
              '这台电脑上的研协节点「{name}」正在提供本机服务，网页直接调用，不经过研协服务器。',
              {
                name: h.name ?? tr('未命名'),
              },
            )}
          </p>
          {h.services && h.services.length > 0 && (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {h.services.map((s, i) => (
                <li key={i} className="flex items-center gap-2 px-3 py-2 text-small">
                  <Sparkles className="size-3.5 shrink-0 text-agent" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-fg">{s.model ?? s.kind}</span>
                  {s.device && <Badge tone="neutral">{s.device}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-small text-fg-muted">
          {tr(
            '在这台电脑上运行研协节点程序后，网页会通过 127.0.0.1 直接调用本机模型（大模型、嵌入、语音转写），数据不出本机。',
          )}
        </p>
      )}
      <p className="mt-3 flex items-start gap-1.5 text-caption text-fg-subtle">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {tr('标为「仅本机」的数据只会在你的电脑上处理，不会发到云端。')}
      </p>
    </Panel>
  );
}

export function PcsPage() {
  const q = useComputeNodes();
  const [adding, setAdding] = useState(false);
  const pcs = (q.data?.nodes ?? []).filter((n) => n.tier === 'pc');
  return (
    <>
      <SubHeader
        title={tr('我的电脑')}
        toolbarTitle={tr('算力 · 我的电脑')}
        description={tr(
          '接入研协的个人电脑：大模型、嵌入和语音转写跑在本机的核显与 NPU 上，云端只做 CPU 科研计算。',
        )}
        actions={
          <Button
            variant="secondary"
            onClick={() => setAdding(true)}
            leftIcon={<Plus className="size-4" aria-hidden />}
          >
            {tr('用命令行接入')}
          </Button>
        }
      />
      <DesktopPanel />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        {q.isLoading ? (
          <Skeleton className="h-72 rounded-xl" />
        ) : pcs.length === 0 ? (
          <EmptyState
            framed
            icon={Laptop}
            title={tr('还没有接入电脑')}
            description={tr('点「接入这台电脑」，复制命令在电脑上运行，就会出现在这里。')}
            action={
              <Button
                variant="primary"
                onClick={() => setAdding(true)}
                leftIcon={<Plus className="size-4" aria-hidden />}
              >
                {tr('接入这台电脑')}
              </Button>
            }
          />
        ) : (
          <Stagger className="grid gap-3 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            <AnimatePresence>
              {pcs.map((n) => (
                <NodeCard key={n.id} node={n} />
              ))}
            </AnimatePresence>
          </Stagger>
        )}
        <GatewayPanel />
      </div>
      <AddNodeDialog open={adding} onOpenChange={setAdding} />
    </>
  );
}
