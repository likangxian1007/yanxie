import { ArrowUp } from 'lucide-react';
import { Button } from '@/components/ui';
import { tr } from '@/lib/i18n';

export interface TimelineEmptyProps {
  onPick: (text: string) => void;
}

/** 留出对话空间，示例只负责把起点放进输入框。 */
export function TimelineEmpty({ onPick }: TimelineEmptyProps) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
      <h2 className="text-h2 text-fg">{tr('从一份材料或一个问题开始')}</h2>
      <Button
        variant="secondary"
        leftIcon={<ArrowUp size={16} strokeWidth={1.75} aria-hidden />}
        onClick={() => onPick(tr('请帮我分析这份材料：'))}
      >
        {tr('分析一份材料')}
      </Button>
    </div>
  );
}
