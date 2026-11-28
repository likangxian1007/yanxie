import { useState } from 'react';
import type { PublishingAsset } from '@srh/shared';
import { Download } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { resolveApiUrl } from '@/lib/api';
import { tr } from '@/lib/i18n';

export function FileDownload({
  asset,
  path,
  downloadPath,
}: {
  asset: PublishingAsset;
  path: string;
  downloadPath?: string;
}) {
  return (
    <a
      className="pub-link inline-flex items-center gap-1"
      href={resolveApiUrl(downloadPath ?? path + '/assets/' + encodeURIComponent(asset.id))}
      download={asset.name}
    >
      <Download size={15} aria-hidden />
      {asset.name} ({(asset.bytes / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })}{' '}
      KiB)
    </a>
  );
}
export function ManuscriptFile({
  asset,
  path,
  label,
  editable,
  canUpload,
  onUpload,
  onRemove,
}: {
  asset?: PublishingAsset;
  path: string;
  label: string;
  editable: boolean;
  canUpload: boolean;
  onUpload: (file: File) => Promise<boolean>;
  onRemove: () => void;
}) {
  const [selected, setSelected] = useState<File | null>(null);
  const [generation, setGeneration] = useState(0);
  const oversized = Boolean(selected && selected.size > 12 * 1024 * 1024);
  if (!asset && !editable) return null;
  return (
    <div className="pub-group">
      <h4>{label}</h4>
      {asset && (
        <div className="pub-actions">
          <FileDownload asset={asset} path={path} />
          {editable && <Button onClick={onRemove}>{tr('从稿件移除此原件')}</Button>}
        </div>
      )}
      {editable && (
        <>
          <label>
            {label} · {tr('单个文件不超过 12 MiB')}
            <Input
              key={generation}
              type="file"
              onChange={(e) => setSelected(e.target.files?.[0] ?? null)}
            />
          </label>
          {oversized && <p role="alert">{tr('文件超过 12 MiB。')}</p>}
          <div className="pub-actions">
            <Button
              disabled={!canUpload || !selected || oversized}
              onClick={async () => {
                if (selected && (await onUpload(selected))) {
                  setSelected(null);
                  setGeneration((n) => n + 1);
                }
              }}
            >
              {asset ? tr('替换原件') : tr('上传原件')}
            </Button>
            {!canUpload && <small>{tr('请先保存稿件修改，再上传原件。')}</small>}
          </div>
        </>
      )}
    </div>
  );
}
