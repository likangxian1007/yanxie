import { KeyRound, Pencil, RefreshCw, Timer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ComputeCloudInstance, ComputeHost } from '@srh/shared';
import { Button, Dialog, Input, Textarea, Tabs, toast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { tr, trServer } from '@/lib/i18n';
import { authLabel } from './format';
import { HostScaffold } from './HostPicker';
import { useDeleteHost, useRotateSshKey, useUpdateHost } from './queries';
import { DestroyDialog } from './RentalsPage';
import { SrhKeyBlock } from './ServersPage';
import { Panel, SubHeader } from './ui';

/**
 * 云主机设置（docs/compute.md §8）：改名、自动销毁时间、登录方式、主机指纹、研协 SSH 密钥。
 */

const AUTO_HOURS = [1, 2, 4, 8, 24, 0];

function Row({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 md:flex-row md:items-start md:gap-6">
      <div className="min-w-0 md:w-56 md:shrink-0">
        <div className="text-small text-fg">{title}</div>
        {hint && <div className="mt-0.5 text-caption text-fg-subtle">{hint}</div>}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function NameRow({ h }: { h: ComputeHost }) {
  const upd = useUpdateHost();
  const [name, setName] = useState(h.name);
  return (
    <Row title={tr('名称')} hint={tr('只在研协里显示')}>
      <div className="flex max-w-md gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <Button
          variant="secondary"
          disabled={!name.trim() || name.trim() === h.name}
          loading={upd.isPending}
          onClick={() =>
            upd.mutate(
              { id: h.id, name: name.trim() },
              {
                onSuccess: () => toast.success(tr('已保存')),
                onError: (e) => toast.error(tr('保存失败'), trServer(e.message)),
              },
            )
          }
          leftIcon={<Pencil className="size-3.5" aria-hidden />}
        >
          {tr('保存')}
        </Button>
      </div>
    </Row>
  );
}

function AutoDestroyRow({ h, c }: { h: ComputeHost; c: ComputeCloudInstance }) {
  const upd = useUpdateHost();
  return (
    <Row title={tr('自动销毁')} hint={tr('从现在起多久后销毁并停止计费。忘了关机也不会一直扣钱。')}>
      <div className="flex flex-wrap gap-1.5">
        {AUTO_HOURS.map((x) => (
          <button
            key={x}
            type="button"
            disabled={upd.isPending}
            onClick={() =>
              upd.mutate(
                { id: h.id, autoDestroyHours: x },
                {
                  onSuccess: () =>
                    toast.success(
                      x ? tr('将在 {h} 小时后自动销毁', { h: x }) : tr('已关闭自动销毁'),
                    ),
                },
              )
            }
            className={cn(
              'h-8 rounded-md border px-3 text-small transition-colors duration-(--dur-fast)',
              x === 0 && !c.autoDestroyAt
                ? 'border-accent bg-accent-soft text-accent-text'
                : 'border-line text-fg-muted hover:border-line-strong hover:text-fg',
            )}
          >
            {x === 0 ? tr('不自动') : tr('{h} 小时后', { h: x })}
          </button>
        ))}
      </div>
      {c.autoDestroyAt && (
        <p className="mt-2 text-caption text-fg-subtle">
          {tr('当前：{t} 后自动销毁', {
            t: new Date(c.autoDestroyAt!).toLocaleString(undefined, {
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            }),
          })}
        </p>
      )}
      {!c.autoDestroyAt && (
        <p className="mt-2 text-caption text-warning">
          {tr('没有自动销毁：仍受每日预算约束，预算用完会销毁。')}
        </p>
      )}
    </Row>
  );
}

function AuthRow({ h }: { h: ComputeHost }) {
  const upd = useUpdateHost();
  const [auth, setAuth] = useState(h.authType);
  const [secret, setSecret] = useState('');
  const dirty = auth !== h.authType || !!secret;
  return (
    <Row title={tr('登录方式')} hint={tr('当前：{a}', { a: authLabel(h.authType) })}>
      <div className="max-w-lg space-y-3">
        <Tabs
          value={auth}
          onValueChange={(v) => setAuth(v as ComputeHost['authType'])}
          variant="segmented"
          size="sm"
          layoutId="settings-auth"
          items={[
            { value: 'srh-key', label: tr('研协密钥') },
            { value: 'private-key', label: tr('私钥') },
            { value: 'password', label: tr('密码') },
          ]}
        />
        {auth === 'password' && (
          <Input
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={
              h.hasSecret && h.authType === 'password' ? tr('已保存（留空不改）') : tr('密码')
            }
            autoComplete="new-password"
          />
        )}
        {auth === 'private-key' && (
          <Textarea
            rows={4}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            className="font-mono text-caption"
            placeholder={
              h.hasSecret && h.authType === 'private-key'
                ? tr('已保存（留空不改）')
                : '-----BEGIN OPENSSH PRIVATE KEY-----'
            }
          />
        )}
        <Button
          variant="secondary"
          size="sm"
          disabled={!dirty}
          loading={upd.isPending}
          onClick={() =>
            upd.mutate(
              { id: h.id, authType: auth, ...(secret ? { secret } : {}) },
              {
                onSuccess: () => {
                  setSecret('');
                  toast.success(tr('已保存'));
                },
                onError: (e) => toast.error(tr('保存失败'), trServer(e.message)),
              },
            )
          }
        >
          {tr('保存登录方式')}
        </Button>
      </div>
    </Row>
  );
}

function FingerprintRow({ h }: { h: ComputeHost }) {
  const upd = useUpdateHost();
  return (
    <Row
      title={tr('主机指纹')}
      hint={tr('第一次连接时记录。重装系统后指纹会变，确认安全后在这里重置。')}
    >
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 truncate rounded-md bg-subtle px-2 py-1 font-mono text-caption text-fg">
          {h.hostKeySha256 ?? tr('还没有记录')}
        </code>
        {h.hostKeySha256 && (
          <Button
            size="sm"
            variant="ghost"
            loading={upd.isPending}
            onClick={() =>
              upd.mutate(
                { id: h.id, resetHostKey: true },
                { onSuccess: () => toast.success(tr('已重置，下次连接时重新记录')) },
              )
            }
            leftIcon={<RefreshCw className="size-3.5" aria-hidden />}
          >
            {tr('重置指纹')}
          </Button>
        )}
      </div>
    </Row>
  );
}

function KeyPanel() {
  const rotate = useRotateSshKey();
  const [confirm, setConfirm] = useState(false);
  return (
    <Panel
      title={tr('研协 SSH 密钥')}
      icon={KeyRound}
      actions={
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setConfirm(true)}
          leftIcon={<RefreshCw className="size-3.5" aria-hidden />}
        >
          {tr('换一把')}
        </Button>
      }
    >
      <p className="mb-3 text-small text-fg-muted">
        {tr(
          '你在研协的专属密钥：租云主机时自动写入；学校服务器上加入这把公钥即可免密登录。私钥只保存在研协服务端。',
        )}
      </p>
      <SrhKeyBlock />
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={tr('换一把新的研协密钥？')}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              {tr('取消')}
            </Button>
            <Button
              variant="danger"
              loading={rotate.isPending}
              onClick={() =>
                rotate.mutate(undefined, {
                  onSuccess: () => {
                    setConfirm(false);
                    toast.success(tr('已生成新密钥'));
                  },
                })
              }
            >
              {tr('生成新密钥')}
            </Button>
          </>
        }
      >
        <p className="text-small text-fg-muted">
          {tr(
            '旧密钥立即停用：加过旧公钥的服务器要换成新公钥；正在运行的云主机只认旧公钥，换了之后会连不上。',
          )}
        </p>
      </Dialog>
    </Panel>
  );
}

function DangerPanel({ h }: { h: ComputeHost }) {
  const del = useDeleteHost();
  const nav = useNavigate();
  const [destroying, setDestroying] = useState<ComputeCloudInstance | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <Panel title={tr('危险操作')} icon={Trash2} className="border-danger/30">
      {h.cloud ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-small text-fg-muted">{tr('销毁实例并停止计费，硬盘数据不可恢复。')}</p>
          <Button variant="danger" onClick={() => setDestroying(h.cloud)}>
            {tr('销毁云主机')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-small text-fg-muted">
            {tr('从研协移除这台服务器的连接信息，服务器本身不受影响。')}
          </p>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            {tr('移除服务器')}
          </Button>
        </div>
      )}
      <DestroyDialog instance={destroying} onClose={() => setDestroying(null)} />
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={tr('移除这台服务器？')}
        description={h.name}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              {tr('取消')}
            </Button>
            <Button
              variant="danger"
              loading={del.isPending}
              onClick={() => del.mutate(h.id, { onSuccess: () => void nav('/compute/servers') })}
            >
              {tr('移除')}
            </Button>
          </>
        }
      >
        <p className="text-small text-fg-muted">{tr('加密保存的密码 / 私钥会一并删除。')}</p>
      </Dialog>
    </Panel>
  );
}

export function SettingsPage() {
  return (
    <>
      <SubHeader title={tr('设置')} toolbarTitle={tr('云主机 · 设置')} />
      <HostScaffold>
        {(h) => (
          <div key={h.id} className="flex flex-col gap-4">
            <Panel title={tr('主机')} icon={Timer}>
              <div className="divide-y divide-line">
                <NameRow h={h} />
                {h.cloud && <AutoDestroyRow h={h} c={h.cloud} />}
                {h.kind === 'ssh' && <AuthRow h={h} />}
                <FingerprintRow h={h} />
              </div>
            </Panel>
            <KeyPanel />
            <DangerPanel h={h} />
          </div>
        )}
      </HostScaffold>
    </>
  );
}
