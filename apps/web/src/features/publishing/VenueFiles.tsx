import { useState } from 'react';
import {
  publishableFileRole,
  publishingVenueProfile,
  type PublishingFileEntry,
  type PublishingFileRole,
  type PublishingSubmission,
} from '@srh/shared';
import { api, resolveApiUrl } from '@/lib/api';
import { useMeUser } from '@/lib/session';
import './venue-files.css';

interface Props {
  submission: PublishingSubmission;
  editable: boolean;
  onUpdate: (next: PublishingSubmission) => void;
  onBeforeChange?: () => Promise<PublishingSubmission>;
}

export function VenueFiles({ submission: s, editable, onUpdate, onBeforeChange }: Props) {
  const me = useMeUser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewed, setViewed] = useState('');
  const [examined, setExamined] = useState('');
  const profile = publishingVenueProfile(s.venue);
  const data = s.draft.venueData;
  if (!profile || !data) return null;
  const en =
    profile.language === 'en' || (profile.language === 'both' && s.draft.language === 'en');
  const t = (zh: string, english: string) => (en ? english : zh);
  const proof = s.stage === 'proof' || s.stage === 'accepted';
  const rules = profile.files.filter(
    (f) =>
      (!f.tracks || f.tracks.includes(data.track)) &&
      (!f.anonymity || f.anonymity === data.anonymity) &&
      (f.phase !== 'proof' || proof),
  );
  const entries = s.files?.entries ?? [];
  const active = entries.find((e) => e.asset.id === examined);
  const packet = s.files?.packet;
  const path = '/publishing/submissions/' + encodeURIComponent(s.id);
  const canApprove = s.authors.some((a) => a.contact && a.userId === me?.id);
  async function change(action: (current: PublishingSubmission) => Promise<PublishingSubmission>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const current = onBeforeChange ? await onBeforeChange() : s;
      onUpdate(await action(current));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('文件操作失败，请重试。', 'The file action failed. Please retry.'),
      );
    } finally {
      setBusy(false);
    }
  }
  function upload(role: PublishingFileRole, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    void change((current) =>
      api.post(path + '/files', body, { query: { baseVersion: current.revision, role } }),
    );
  }
  function order(update: (list: PublishingFileEntry[]) => PublishingFileEntry[]) {
    void change((current) =>
      api.put(path + '/files', {
        baseVersion: current.revision,
        entries: update([...(current.files?.entries ?? [])]).map((e) => ({
          id: e.asset.id,
          publish: e.publish,
        })),
      }),
    );
  }
  function move(id: string, distance: number) {
    order((list) => {
      const at = list.findIndex((e) => e.asset.id === id);
      if (at < 0 || at + distance < 0 || at + distance >= list.length) return list;
      const [entry] = list.splice(at, 1);
      list.splice(at + distance, 0, entry!);
      return list;
    });
  }
  const inspected = active && /\.(?:pdf|png|jpe?g)$/iu.test(active.asset.name);
  return (
    <section className="venue-files" aria-label={t('稿件文件', 'Submission files')}>
      {editable && (
        <fieldset disabled={busy} className="vf-requirements">
          <legend>{t('提交文件', 'Attach files')}</legend>
          {rules.map((f) => (
            <label key={f.id} className="vf-upload">
              <span>
                <strong>{f.label}</strong>{' '}
                <small>
                  {f.format} · {f.required ? t('必交', 'Required') : t('选交', 'Optional')}
                </small>
              </span>
              <span>{f.help}</span>
              <input
                type="file"
                aria-label={f.label}
                accept={f.format
                  .toLowerCase()
                  .split(/\s*\/\s*/u)
                  .flatMap((ext) =>
                    ext === 'tex'
                      ? ['.tex', '.zip']
                      : ext === 'jpeg'
                        ? ['.jpg', '.jpeg']
                        : ['.' + ext],
                  )
                  .join(',')}
                onChange={(e) => {
                  const selected = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (selected) upload(f.id, selected);
                }}
              />
            </label>
          ))}
        </fieldset>
      )}
      {entries.length > 0 && (
        <ol className="vf-manifest" aria-label={t('文件顺序', 'File order')}>
          {entries.map((entry, i) => (
            <li key={entry.asset.id}>
              <div className="vf-file-name">
                <span>{profile.files.find((f) => f.id === entry.role)?.label}</span>
                <a
                  href={resolveApiUrl(path + '/files/' + entry.asset.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {entry.asset.name}
                </a>
                {s.venue === 'archival-evidence' &&
                  entry.role === 'evidence' &&
                  /\.(?:pdf|png|jpe?g)$/iu.test(entry.asset.name) && (
                    <button
                      type="button"
                      onClick={() => setExamined(examined === entry.asset.id ? '' : entry.asset.id)}
                    >
                      {t('对照转录', 'Compare transcription')}
                    </button>
                  )}
              </div>
              {editable && (
                <div className="vf-file-actions">
                  <button
                    type="button"
                    disabled={busy || i === 0}
                    onClick={() => move(entry.asset.id, -1)}
                    aria-label={t('上移', 'Move up') + ' ' + entry.asset.name}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={busy || i === entries.length - 1}
                    onClick={() => move(entry.asset.id, 1)}
                    aria-label={t('下移', 'Move down') + ' ' + entry.asset.name}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      order((list) => list.filter((e) => e.asset.id !== entry.asset.id))
                    }
                  >
                    {t('移除', 'Remove')}
                  </button>
                  {publishableFileRole(entry.role) && (
                    <label>
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={entry.publish}
                        onChange={(e) => {
                          const checked = e.currentTarget.checked;
                          order((list) =>
                            list.map((item) =>
                              item.asset.id === entry.asset.id
                                ? { ...item, publish: checked }
                                : item,
                            ),
                          );
                        }}
                      />
                      {t('获准随文公开', 'Cleared for publication')}
                    </label>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {inspected && active && (
        <div className="vf-compare">
          <iframe
            title={active.asset.name}
            src={resolveApiUrl(path + '/files/' + active.asset.id)}
          />
          <div>
            <h4>{t('转录与出处', 'Transcription and source')}</h4>
            <p>{data.fields.archiveLocator}</p>
            <p>{data.fields.transcription ?? data.fields.textualVariants}</p>
            <button type="button" onClick={() => setExamined('')}>
              {t('关闭对照', 'Close comparison')}
            </button>
          </div>
        </div>
      )}
      <div className="vf-packet">
        <b>{proof ? t('出版校样', 'Publication proof') : t('送审副本', 'Review copy')}</b>
        {editable && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void change((current) =>
                api.post(path + '/packet', { baseVersion: current.revision }),
              )
            }
          >
            {busy
              ? t('处理中…', 'Processing…')
              : packet
                ? t('重新生成 PDF', 'Rebuild PDF')
                : t('生成 PDF', 'Build PDF')}
          </button>
        )}
        {packet && (
          <>
            <a
              href={resolveApiUrl(path + '/packet/' + packet.fingerprint)}
              target="_blank"
              rel="noreferrer"
              onClick={() => setViewed(packet.fingerprint)}
            >
              {t('打开 PDF', 'View PDF')} · {packet.pages} {t('页', 'pp.')}
            </a>
            {packet.approvedAt ? (
              <span>{t('联系人已核准', 'Approved by submitting author')}</span>
            ) : (
              editable &&
              canApprove && (
                <button
                  type="button"
                  disabled={busy || viewed !== packet.fingerprint}
                  onClick={() =>
                    void change((current) =>
                      api.post(path + '/packet/approve', {
                        baseVersion: current.revision,
                        fingerprint: packet.fingerprint,
                      }),
                    )
                  }
                >
                  {t('核准此 PDF', 'Approve this PDF')}
                </button>
              )
            )}
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="vf-error">
          {error}
        </p>
      )}
    </section>
  );
}

export default VenueFiles;
