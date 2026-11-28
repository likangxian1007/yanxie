import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { X } from 'lucide-react';
import {
  RESULT_CAPTION_MAX,
  RESULT_METHOD_KEYS,
  RESULT_PROMPT_MAX,
  RESULT_TITLE_MAX,
  resultMethodLabel,
  type ResultFileRef,
  type ResultMethodKey,
  type ResultSourceKind,
} from '@srh/shared';
import { Button, Dialog, Input, Select, Textarea, toast } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { useCreateResult, useProjectFiles } from '../api';

/** 对话框里一个可选文件：项目共享文件（按路径）或研究空间产物版本 */
export interface PickableFile {
  key: string;
  name: string;
  mime: string;
  ref: ResultFileRef;
}

export interface PublishPreset {
  title?: string;
  prompt?: string;
  caption?: string;
  /** 打开时就选好的主图（研究空间产物或项目文件） */
  figure?: PickableFile;
  /** 打开时就选好的项目文件（fil_…）：是图片就当主图，否则放进附件 */
  fileId?: string;
  source?: { kind: ResultSourceKind; id: string | null };
}

const IMAGE = /^image\/(png|jpeg|gif|webp)$/u;
const metaFields = () =>
  [
    ['software', tr('软件 / 模型'), tr('如 PyTorch 2.5 · TCN')],
    ['scale', tr('规模'), tr('如 12 台机组 · 8.6 万条')],
    ['duration', tr('耗时'), tr('如 14 分钟')],
    ['keyNumbers', tr('关键数值'), tr('如 F1 0.87 · AUROC 0.93')],
  ] as const;

type Meta = Record<ReturnType<typeof metaFields>[number][0], string>;

/**
 * 发布成果：把课题里已经跑出来的结果做成一张成果卡。
 * 文件在发布时按 SHA-256 固定成快照；发布后只在课题内可见，公开由负责人或导师在详情页打开。
 */
export function PublishResultDialog({
  pid,
  open,
  onOpenChange,
  preset,
}: {
  pid: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preset?: PublishPreset | undefined;
}) {
  const navigate = useNavigate();
  const files = useProjectFiles(pid, open);
  const create = useCreateResult(pid);
  const [title, setTitle] = useState(preset?.title ?? '');
  const [prompt, setPrompt] = useState(preset?.prompt ?? '');
  const [caption, setCaption] = useState(preset?.caption ?? '');
  const [figureKey, setFigureKey] = useState(preset?.figure?.key ?? '');
  const [attachKeys, setAttachKeys] = useState<string[]>([]);
  const [meta, setMeta] = useState<Meta>({ software: '', scale: '', duration: '', keyNumbers: '' });
  const [method, setMethod] = useState<
    Partial<Record<ResultMethodKey, { text: string; file: string }>>
  >({});
  const [error, setError] = useState<string | null>(null);

  const presetFigure = preset?.figure;
  const options = useMemo(() => {
    const list: PickableFile[] = (files.data ?? []).map((f) => ({
      key: `p:${f.path}`,
      name: f.path,
      mime: f.mime,
      ref: { fileId: f.id },
    }));
    if (presetFigure && !list.some((f) => f.key === presetFigure.key)) list.unshift(presetFigure);
    return list;
  }, [files.data, presetFigure]);
  const byKey = useMemo(() => new Map(options.map((o) => [o.key, o])), [options]);
  const images = options.filter((o) => IMAGE.test(o.mime));

  // 带着某个项目文件打开：文件列表到了以后放进主图或附件（只做一次）
  const [presetApplied, setPresetApplied] = useState(false);
  if (!presetApplied && preset?.fileId && files.data) {
    setPresetApplied(true);
    const hit = options.find((o) => 'fileId' in o.ref && o.ref.fileId === preset.fileId);
    if (hit) {
      if (IMAGE.test(hit.mime)) setFigureKey(hit.key);
      else setAttachKeys([hit.key]);
      if (!title)
        setTitle(
          hit.name
            .split('/')
            .pop()!
            .replace(/\.[^.]+$/u, '')
            .slice(0, 80),
        );
    }
  }

  const submit = () => {
    setError(null);
    if (!title.trim()) {
      setError(tr('请填写任务名'));
      return;
    }
    const refOf = (key: string) => byKey.get(key)?.ref;
    const figure = figureKey ? refOf(figureKey) : undefined;
    create.mutate(
      {
        title: title.trim(),
        prompt,
        caption,
        ...(figure ? { figure } : {}),
        attachments: attachKeys.map(refOf).filter((r): r is ResultFileRef => Boolean(r)),
        meta,
        method: Object.fromEntries(
          RESULT_METHOD_KEYS.flatMap((k) => {
            const m = method[k];
            if (!m || (!m.text.trim() && !m.file)) return [];
            const file = m.file ? refOf(m.file) : undefined;
            return [[k, { text: m.text, ...(file ? { file } : {}) }]];
          }),
        ),
        source: preset?.source ?? { kind: 'manual' },
      },
      {
        onSuccess: (r) => {
          toast.success(tr('成果已发布'), tr('文件已固定成快照，只在课题内可见。'));
          onOpenChange(false);
          void navigate(`/p/${pid}/results/${r.id}`);
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  const fileSelect = (
    value: string,
    onChange: (v: string) => void,
    label: string,
    only?: PickableFile[],
  ) => (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{tr('不选文件')}</option>
      {(only ?? options).map((o) => (
        <option key={o.key} value={o.key}>
          {o.name}
        </option>
      ))}
    </Select>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={tr('发布成果')}
      description={tr(
        '把课题里真实跑出来的结果做成成果卡。文件按发布时的内容固定，之后改原文件不影响卡片。',
      )}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {tr('取消')}
          </Button>
          <Button variant="primary" loading={create.isPending} onClick={submit}>
            {tr('发布')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={tr('任务名')} htmlFor="result-title">
          <Input
            id="result-title"
            value={title}
            maxLength={RESULT_TITLE_MAX}
            placeholder={tr('如 小样本异常检测基线')}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field
          label={tr('原始指令')}
          hint={tr('成员下达任务时的原话，照抄')}
          htmlFor="result-prompt"
        >
          <Textarea
            id="result-prompt"
            autoGrow
            rows={2}
            value={prompt}
            maxLength={RESULT_PROMPT_MAX}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </Field>
        <Field label={tr('主图')} htmlFor="result-figure">
          {files.isError ? (
            <p className="text-small text-danger">
              {tr('文件列表没能加载出来：{message}', { message: files.error.message })}
            </p>
          ) : (
            <Select
              id="result-figure"
              value={figureKey}
              onChange={(e) => setFigureKey(e.target.value)}
            >
              <option value="">
                {images.length ? tr('不放主图') : tr('课题文件里还没有图片')}
              </option>
              {images.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label={tr('图注')}
          hint={tr('展示为「图 1｜…」，只写图里确实有的')}
          htmlFor="result-caption"
        >
          <Textarea
            id="result-caption"
            autoGrow
            rows={2}
            value={caption}
            maxLength={RESULT_CAPTION_MAX}
            placeholder={tr('(a) …；(b) …')}
            onChange={(e) => setCaption(e.target.value)}
          />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-small font-medium text-fg">{tr('运行信息')}</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {metaFields().map(([k, label, ph]) => (
              <Input
                key={k}
                aria-label={label}
                placeholder={tr('{label}：{example}', { label, example: ph })}
                value={meta[k]}
                maxLength={200}
                onChange={(e) => setMeta((m) => ({ ...m, [k]: e.target.value }))}
              />
            ))}
          </div>
        </fieldset>
        <Field label={tr('附件')} hint={tr('数据、代码、日志，最多 10 个')}>
          <div className="flex flex-col gap-2">
            {attachKeys.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {attachKeys.map((k) => (
                  <li
                    key={k}
                    className="inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-subtle py-0.5 pr-1 pl-2 font-mono text-caption text-fg-muted"
                  >
                    <span className="truncate">{byKey.get(k)?.name ?? k}</span>
                    <button
                      type="button"
                      aria-label={tr('移除 {name}', { name: byKey.get(k)?.name ?? k })}
                      className="grid size-6 place-items-center rounded-sm hover:bg-muted"
                      onClick={() => setAttachKeys((list) => list.filter((x) => x !== k))}
                    >
                      <X size={12} strokeWidth={1.75} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {attachKeys.length < 10 &&
              fileSelect(
                '',
                (v) => v && setAttachKeys((list) => (list.includes(v) ? list : [...list, v])),
                tr('添加附件'),
                options.filter((o) => !attachKeys.includes(o.key)),
              )}
          </div>
        </Field>
        <details className="rounded-lg border border-line p-3">
          <summary className="cursor-pointer text-small font-medium text-fg">
            {tr('方法依据（可选）')}
          </summary>
          <p className="mt-1 text-caption text-fg-muted">
            {tr('写明用了什么、为什么这样选、怎么知道收敛了；每项可以挂一个文件，没有的留空。')}
          </p>
          <div className="mt-3 flex flex-col gap-3">
            {RESULT_METHOD_KEYS.map((k) => {
              const m = method[k] ?? { text: '', file: '' };
              const set = (patch: Partial<typeof m>) =>
                setMethod((all) => ({ ...all, [k]: { ...m, ...patch } }));
              return (
                <div key={k} className="flex flex-col gap-1.5">
                  <label htmlFor={`result-method-${k}`} className="text-caption text-fg-muted">
                    {resultMethodLabel(k)}
                  </label>
                  <Textarea
                    id={`result-method-${k}`}
                    autoGrow
                    rows={1}
                    value={m.text}
                    maxLength={2000}
                    onChange={(e) => set({ text: e.target.value })}
                  />
                  {fileSelect(
                    m.file,
                    (v) => set({ file: v }),
                    tr('{label}的文件', { label: resultMethodLabel(k) }),
                  )}
                </div>
              );
            })}
          </div>
        </details>
        {error && (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-small font-medium text-fg">
        {label}
        {hint && <span className="ml-2 font-normal text-fg-muted">{hint}</span>}
      </label>
      {children}
    </div>
  );
}
