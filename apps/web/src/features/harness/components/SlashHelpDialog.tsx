import { Button, Dialog } from '@/components/ui';
import { sectionOf, type SlashGroup, type SlashItem } from '../slash';
import { tr, trServer } from '@/lib/i18n';

export interface SlashHelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: SlashItem[];
}

const GROUPS: SlashGroup[] = ['builtin', 'skill', 'custom'];

/** 按分组、再按分节（skill 的组内方法 / 分类）排好，保持菜单里的顺序 */
function sections(items: SlashItem[]): [string, SlashItem[]][] {
  const out = new Map<string, SlashItem[]>();
  for (const g of GROUPS)
    for (const i of items.filter((x) => x.group === g)) {
      const key = sectionOf(i);
      out.set(key, [...(out.get(key) ?? []), i]);
    }
  return [...out];
}

/** /help：列出这里能用的全部斜杠指令。 */
export function SlashHelpDialog({ open, onOpenChange, items }: SlashHelpDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={tr('斜杠指令')}
      description={tr(
        '在输入框开头输入 / 可以弹出指令菜单。没有对应指令的 /文字 会当普通消息发出。',
      )}
      footer={
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          {tr('知道了')}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {sections(items).map(([title, list]) => {
          return (
            <section key={title} aria-label={title}>
              <h3 className="mb-1.5 text-caption text-fg-subtle">{title}</h3>
              <dl className="flex flex-col divide-y divide-line rounded-lg border border-line">
                {list.map((i) => (
                  <div
                    key={i.name}
                    className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:items-baseline sm:gap-3"
                  >
                    <dt className="shrink-0 font-mono text-small text-fg sm:w-48">
                      /{i.name}
                      {i.argumentHint && (
                        <span className="ml-1.5 text-caption font-normal text-fg-subtle">
                          {trServer(i.argumentHint)}
                        </span>
                      )}
                    </dt>
                    <dd className="min-w-0 text-small text-fg-muted">
                      {i.label && <span className="mr-1.5 text-fg">{i.label}</span>}
                      {trServer(i.description)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
