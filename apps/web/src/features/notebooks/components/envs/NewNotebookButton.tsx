import { lazy, Suspense, useState } from 'react';
import { Plus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { Notebook } from '@srh/shared';
import { Button } from '@/components/ui';
import { tr } from '@/lib/i18n';

const NewNotebookDialog = lazy(() =>
  import('./NewNotebookDialog').then((m) => ({ default: m.NewNotebookDialog })),
);

/** 「新建 Notebook」按钮：弹出标题 + 计算环境的对话框，建好后回调（研究空间的 Notebook 步骤用） */
export function NewNotebookButton({
  pid,
  disabled,
  onCreated,
}: {
  pid: string;
  disabled?: boolean;
  onCreated: (nb: Notebook) => void;
}) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        leftIcon={<Plus size={16} />}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {tr('新建 Notebook')}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <NewNotebookDialog
            pid={pid}
            open={open}
            onOpenChange={setOpen}
            onCreated={(nb) => {
              // 研究空间的资源选择器按 ['p', pid, 'resource-picker', …] 缓存 Notebook 列表
              void qc.invalidateQueries({ queryKey: ['p', pid, 'resource-picker'] });
              onCreated(nb);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
