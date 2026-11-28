import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { PublishingMethod, type PublishingDraft } from '@srh/shared';
import { Button, Input, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { tr } from '@/lib/i18n';
import { ManuscriptFile } from './ManuscriptFile';
import { methodName } from './labels';

export type DraftSection = 'metadata' | 'text' | 'sources' | 'attachments';
interface Props {
  section: DraftSection;
  draft: PublishingDraft;
  onChange: (draft: PublishingDraft) => void;
  editable: boolean;
  path: string;
  englishAbstract: boolean;
  language?: 'zh' | 'en';
  canUpload: boolean;
  onUpload: (slot: 'main' | number, file: File) => Promise<boolean>;
}
export function DraftEditor({
  draft: d,
  section,
  onChange,
  editable,
  path,
  englishAbstract,
  language,
  canUpload,
  onUpload,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ title: string; text: string } | null>(null);
  const imported = useMutation({
    mutationFn: (pdf: File) => {
      const data = new FormData();
      data.append('file', pdf);
      return api.post<{ title: string; text: string }>(path + '/pdf', data);
    },
    onSuccess: setPreview,
  });
  function change<K extends keyof PublishingDraft>(key: K, value: PublishingDraft[K]) {
    onChange({ ...d, [key]: value });
  }
  function ref(i: number, key: keyof PublishingDraft['references'][number], value: string) {
    change(
      'references',
      d.references.map((r, n) => (i === n ? { ...r, [key]: value } : r)),
    );
  }
  function supplement(i: number, patch: Partial<PublishingDraft['supplements'][number]>) {
    change(
      'supplements',
      d.supplements.map((s, n) => (i === n ? { ...s, ...patch } : s)),
    );
  }
  const text = (zh: string, en: string) => (language === 'en' ? en : tr(zh));
  const refLabels = {
    title: text('来源题名', 'Source title'),
    authors: text('作者或馆藏机构', 'Author or repository'),
    year: text('年份', 'Year'),
    locator: text('定位（页码、段落或档号）', 'Locator (page, section or archive ID)'),
    doi: 'DOI',
    excerpt: text('来源摘录', 'Source excerpt'),
  };
  return (
    <div className="pub-group">
      <div className="pub-form">
        {section === 'metadata' && (
          <>
            {' '}
            <label>
              {tr('标题')}
              <Input
                id="pub-title"
                readOnly={!editable}
                value={d.title}
                maxLength={500}
                onChange={(e) => change('title', e.target.value)}
              />
            </label>
            <label>
              {tr('摘要')}
              <Textarea
                id="pub-abstract"
                readOnly={!editable}
                rows={4}
                maxLength={6000}
                value={d.abstract}
                onChange={(e) => change('abstract', e.target.value)}
              />
            </label>
            {(englishAbstract || d.secondaryAbstract) && (
              <label>
                {tr('英文摘要（最终校样必填）')}
                <Textarea
                  id="pub-secondaryAbstract"
                  readOnly={!editable}
                  rows={4}
                  maxLength={6000}
                  value={d.secondaryAbstract ?? ''}
                  onChange={(e) => change('secondaryAbstract', e.target.value)}
                />
              </label>
            )}
            <label>
              {tr('稿件语言')}
              <Select
                id="pub-language"
                disabled={!editable}
                value={d.language}
                onChange={(e) => change('language', e.target.value === 'en' ? 'en' : 'zh')}
              >
                <option value="zh">{tr('中文')}</option>
                <option value="en">{tr('英文')}</option>
              </Select>
            </label>
            <fieldset id="pub-methods" tabIndex={-1}>
              <legend>{tr('研究方法（可多选）')}</legend>
              <div className="pub-checks">
                {PublishingMethod.options.map((m) => (
                  <label key={m}>
                    <input
                      type="checkbox"
                      disabled={!editable}
                      checked={d.methods.includes(m)}
                      onChange={(e) =>
                        change(
                          'methods',
                          e.target.checked ? [...d.methods, m] : d.methods.filter((v) => v !== m),
                        )
                      }
                    />
                    {methodName(m)}
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
        {section === 'text' && (
          <>
            {' '}
            <label>
              {tr('匿名稿正文')}
              <Textarea
                id="pub-body"
                readOnly={!editable}
                rows={14}
                maxLength={90000}
                value={d.body}
                onChange={(e) => change('body', e.target.value)}
              />
            </label>{' '}
            {editable && (
              <details>
                <summary>{tr('导入 PDF 文本')}</summary>
                <div className="pub-form pub-divider">
                  <label>
                    PDF
                    <Input
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={(e) => {
                        setFile(e.target.files?.[0] ?? null);
                        setPreview(null);
                        imported.reset();
                      }}
                      disabled={imported.isPending}
                    />
                  </label>
                  <div>
                    <Button
                      disabled={!file}
                      loading={imported.isPending}
                      onClick={() => file && imported.mutate(file)}
                    >
                      {tr('提取预览')}
                    </Button>
                  </div>
                  {imported.error && <p role="alert">{imported.error.message}</p>}
                  {preview && (
                    <>
                      <pre className="pub-source">{preview.text}</pre>
                      <div>
                        <Button
                          onClick={() => {
                            onChange({ ...d, title: preview.title || d.title, body: preview.text });
                            setPreview(null);
                          }}
                        >
                          {tr('以提取结果替换标题与正文')}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </details>
            )}
          </>
        )}
        {section === 'sources' && (
          <>
            {' '}
            <section id="pub-references" tabIndex={-1} className="pub-group pub-divider">
              <h3>{text('参考文献', 'References')}</h3>
              {d.references.map((r, i) => (
                <fieldset
                  id={'pub-references.' + i}
                  key={i}
                  tabIndex={-1}
                  className="pub-group pub-divider"
                >
                  <legend>[{i + 1}]</legend>
                  <div className="pub-twocol">
                    {(Object.keys(refLabels) as (keyof typeof refLabels)[]).map((key) => (
                      <label key={key}>
                        {refLabels[key]}
                        {key === 'excerpt' ? (
                          <Textarea
                            value={r[key]}
                            maxLength={5000}
                            readOnly={!editable}
                            onChange={(e) => ref(i, key, e.target.value)}
                          />
                        ) : (
                          <Input
                            value={r[key]}
                            readOnly={!editable}
                            onChange={(e) => ref(i, key, e.target.value)}
                          />
                        )}
                      </label>
                    ))}
                  </div>
                  {editable && (
                    <div>
                      <Button
                        onClick={() =>
                          change(
                            'references',
                            d.references.filter((_, n) => n !== i),
                          )
                        }
                      >
                        {text('移除此来源', 'Remove source')}
                      </Button>
                    </div>
                  )}
                </fieldset>
              ))}
              {editable && (
                <div>
                  <Button
                    disabled={d.references.length >= 80}
                    onClick={() =>
                      change('references', [
                        ...d.references,
                        { title: '', authors: '', year: '', locator: '', doi: '', excerpt: '' },
                      ])
                    }
                  >
                    {text('添加来源', 'Add source')}
                  </Button>
                </div>
              )}
            </section>
          </>
        )}
        {section === 'attachments' && (
          <>
            {' '}
            <ManuscriptFile
              path={path}
              asset={d.mainFile}
              label={tr('稿件原件')}
              editable={editable}
              canUpload={canUpload}
              onUpload={(file) => onUpload('main', file)}
              onRemove={() => change('mainFile', undefined)}
            />
            <section className="pub-group pub-divider">
              <h3>{tr('补充材料')}</h3>
              {d.supplements.map((s, i) => (
                <fieldset key={i} id={'pub-supplements.' + i} tabIndex={-1} className="pub-group">
                  <ManuscriptFile
                    path={path}
                    asset={s.file}
                    label={tr('材料原件')}
                    editable={editable}
                    canUpload={canUpload}
                    onUpload={(file) => onUpload(i, file)}
                    onRemove={() => supplement(i, { file: undefined })}
                  />
                  <label>
                    {tr('材料名称')}
                    <Input
                      value={s.title}
                      readOnly={!editable}
                      onChange={(e) => supplement(i, { title: e.target.value })}
                    />
                  </label>
                  <label>
                    {tr('材料内容')}
                    <Textarea
                      value={s.text}
                      readOnly={!editable}
                      onChange={(e) => supplement(i, { text: e.target.value })}
                    />
                  </label>
                  <div className="pub-checks">
                    <label>
                      <input
                        type="checkbox"
                        checked={s.publish}
                        disabled={!editable}
                        onChange={(e) => supplement(i, { publish: e.target.checked })}
                      />
                      {tr('随作品公开此材料')}
                    </label>
                  </div>
                  {editable && (
                    <div>
                      <Button
                        onClick={() =>
                          change(
                            'supplements',
                            d.supplements.filter((_, n) => n !== i),
                          )
                        }
                      >
                        {tr('移除')}
                      </Button>
                    </div>
                  )}
                </fieldset>
              ))}
              {editable && (
                <div>
                  <Button
                    disabled={d.supplements.length >= 12}
                    onClick={() =>
                      change('supplements', [
                        ...d.supplements,
                        { title: '', text: '', publish: false },
                      ])
                    }
                  >
                    {tr('添加补充材料')}
                  </Button>
                </div>
              )}
            </section>
            <label>
              {tr('公开海报（Markdown）')}
              <Textarea
                id="pub-poster"
                rows={5}
                maxLength={14000}
                readOnly={!editable}
                value={d.poster}
                onChange={(e) => change('poster', e.target.value)}
              />
            </label>
          </>
        )}
      </div>
    </div>
  );
}
