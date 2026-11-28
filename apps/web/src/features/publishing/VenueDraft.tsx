import {
  PublishingMethod,
  publishingVenueProfile,
  type PublishingDraft,
  type PublishingProgramDraft,
  type PublishingSubmission,
  type PublishingVenueData,
} from '@srh/shared';
import { Button, Input, Markdown, Select, Textarea } from '@/components/ui';
import { authorOffices, officeText, type AuthorVenueId } from './author-venues';
import { DraftEditor } from './DraftEditor';

export type VenueDraftSection =
  'metadata' | 'methods' | 'body' | 'references' | 'program' | 'stage2';

type Props = {
  venue: AuthorVenueId;
  section: VenueDraftSection;
  submission: PublishingSubmission;
  draft: PublishingDraft;
  disabled: boolean;
  onChange: (draft: PublishingDraft) => void;
};

const methods = {
  experimental: ['实验、工程与计算', 'Experiment or computation'],
  observational: ['调查与观察', 'Observation'],
  qualitative: ['访谈与田野', 'Interview or fieldwork'],
  historical: ['史料与文本', 'Archival or textual'],
  theoretical: ['理论与推导', 'Theory'],
  synthesis: ['文献综述', 'Synthesis'],
} as const;

export function VenueDraft({ venue, section, submission, draft, disabled, onChange }: Props) {
  const office = authorOffices[venue];
  const text = (zh: string, en: string) => officeText(office, zh, en);
  const profile = publishingVenueProfile(venue);
  if (!profile || !draft.venueData) return null;
  const details = draft.venueData;
  const rrStage = submission.stage === 'in_principle' ? 2 : submission.editorial?.rrStage;
  const lockedProtocol = details.track === 'registered-report' && rrStage === 2;
  const phase = rrStage === 2 ? 'stage2' : 'stage1';
  const fields = profile.fields.filter(
    (rule) =>
      (!rule.tracks || rule.tracks.includes(details.track)) &&
      (!rule.anonymity || rule.anonymity === details.anonymity) &&
      (!rule.phase ||
        rule.phase === phase ||
        (rule.phase === 'revision' && submission.stage === 'revision') ||
        (rule.phase === 'proof' && ['accepted', 'proof'].includes(submission.stage))),
  );
  const replaceDetails = (patch: Partial<PublishingVenueData>) =>
    onChange({ ...draft, venueData: { ...details, ...patch } });
  const change = <K extends keyof PublishingDraft>(key: K, value: PublishingDraft[K]) =>
    onChange({ ...draft, [key]: value });
  const renderField = (field: (typeof fields)[number]) => {
    const id = 'va-field-' + field.id;
    return (
      <label key={field.id}>
        <span>
          {field.label} {field.required && <b aria-hidden>*</b>}
        </span>
        <small id={id + '-help'}>{field.help}</small>
        {field.id === 'mainTextPages' ? (
          <Input
            id={id}
            aria-describedby={id + '-help'}
            aria-required={field.required}
            inputMode="numeric"
            maxLength={3}
            value={details.fields[field.id] ?? ''}
            readOnly={disabled}
            onChange={(e) =>
              replaceDetails({ fields: { ...details.fields, [field.id]: e.target.value } })
            }
          />
        ) : (
          <Textarea
            id={id}
            aria-describedby={id + '-help'}
            aria-required={field.required}
            rows={3}
            maxLength={5000}
            value={details.fields[field.id] ?? ''}
            readOnly={disabled || (lockedProtocol && !field.phase)}
            onChange={(e) =>
              replaceDetails({ fields: { ...details.fields, [field.id]: e.target.value } })
            }
          />
        )}
      </label>
    );
  };
  if (section === 'program') {
    return (
      <ProgramEditor
        track={details.track}
        program={details.program}
        disabled={disabled}
        contact={submission.authors.find((author) => author.contact)?.name}
        onChange={(program) => replaceDetails({ program })}
      />
    );
  }
  if (section === 'methods' || section === 'stage2') {
    const isStreet = office.kind === 'street';
    const visible = fields.filter((rule) =>
      section === 'stage2'
        ? rule.phase === 'stage2'
        : rule.phase !== 'stage2' && (!isStreet || rule.id !== 'publicAbstract'),
    );
    return (
      <div className="va-form">
        {lockedProtocol && section === 'methods' && (
          <p className="va-muted">
            Accepted protocol v{submission.editorial?.acceptedProtocolVersion}. The protocol is
            preserved as a separate submission version.
          </p>
        )}
        {visible.map(renderField)}
      </div>
    );
  }
  if (section === 'references') {
    return (
      <DraftEditor
        draft={draft}
        section="sources"
        editable={!disabled}
        path={'/publishing/submissions/' + encodeURIComponent(submission.id)}
        englishAbstract={false}
        canUpload={false}
        onUpload={async () => false}
        onChange={onChange}
        language={office.lang}
      />
    );
  }
  if (section === 'body')
    return (
      <div className="va-form">
        {!submission.intakeFingerprint && draft.body.trim() && draft.body !== profile?.template && (
          <article id="va-field-body">
            <Markdown>{draft.body}</Markdown>
          </article>
        )}
        {office.kind === 'street' &&
          details.track === 'poster' &&
          ['accepted', 'proof', 'published'].includes(submission.stage) && (
            <label>
              公开海报文字
              <Textarea
                id="va-field-poster"
                rows={6}
                maxLength={14_000}
                readOnly={disabled}
                value={draft.poster}
                onChange={(e) => change('poster', e.target.value)}
              />
            </label>
          )}
      </div>
    );
  const summary = fields.find((rule) => rule.id === 'publicAbstract');
  return (
    <div className="va-form">
      <label>
        {office.kind === 'street' ? '提案题名' : text('稿件题名', 'Title')}
        <Input
          id="va-field-title"
          value={draft.title}
          maxLength={500}
          readOnly={disabled}
          onChange={(e) => change('title', e.target.value)}
        />
      </label>
      <label>
        {office.kind === 'street' ? '提案摘要（供委员会审阅）' : text('摘要', 'Abstract')}
        <Textarea
          id="va-field-abstract"
          rows={5}
          value={draft.abstract}
          maxLength={6000}
          readOnly={disabled}
          onChange={(e) => change('abstract', e.target.value)}
        />
      </label>
      {summary && renderField(summary)}
      {office.kind === 'wall' && (
        <label>
          英文摘要（校样必填）
          <Textarea
            id="va-field-secondaryAbstract"
            rows={4}
            maxLength={6000}
            readOnly={disabled}
            value={draft.secondaryAbstract ?? ''}
            onChange={(e) => change('secondaryAbstract', e.target.value)}
          />
        </label>
      )}
      {profile.language === 'both' && (
        <label>
          提案语言
          <Select
            disabled={disabled}
            value={draft.language}
            onChange={(e) => change('language', e.target.value === 'en' ? 'en' : 'zh')}
          >
            <option value="zh">中文</option>
            <option value="en">English</option>
          </Select>
        </label>
      )}
      {office.kind !== 'street' && (
        <fieldset className="va-checks" id="va-field-methods" tabIndex={-1}>
          <legend>{text('研究方法', 'Methods')}</legend>
          {PublishingMethod.options.map((method) => (
            <label className="va-choice" key={method}>
              <input
                type="checkbox"
                checked={draft.methods.includes(method)}
                disabled={disabled || (draft.methods.length === 1 && draft.methods[0] === method)}
                onChange={(e) =>
                  change(
                    'methods',
                    e.target.checked
                      ? [...draft.methods, method]
                      : draft.methods.filter((value) => value !== method),
                  )
                }
              />
              {methods[method][office.lang === 'zh' ? 0 : 1]}
            </label>
          ))}
        </fieldset>
      )}
      {profile.anonymity.length > 1 ? (
        <fieldset className="va-checks" id="va-field-anonymity" tabIndex={-1}>
          <legend>Review model</legend>
          {profile.anonymity.map((option) => (
            <label className="va-choice" key={option.id}>
              <input
                type="radio"
                name="anonymity"
                checked={details.anonymity === option.id}
                disabled={disabled || lockedProtocol || submission.versions.length > 0}
                onChange={() => replaceDetails({ anonymity: option.id })}
              />
              {option.label.split(' / ').at(-1)}
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="va-muted">
          {office.lang === 'zh'
            ? profile.anonymity[0]?.label.split(' / ')[0]
            : profile.anonymity[0]?.label.split(' / ').at(-1)}
        </p>
      )}
    </div>
  );
}

export function ProgramEditor({
  track,
  program = {},
  disabled,
  contact,
  onChange,
}: {
  track: string;
  program?: PublishingProgramDraft;
  contact?: string;
  disabled: boolean;
  onChange: (value: PublishingProgramDraft) => void;
}) {
  if (track === 'poster')
    return (
      <div className="va-form" id="va-field-program" tabIndex={-1}>
        <label>
          个人海报展示者
          <Input
            id="va-field-presenter"
            value={program.presenter ?? ''}
            maxLength={180}
            readOnly={disabled}
            onChange={(e) => onChange({ ...program, presenter: e.target.value })}
          />
        </label>
        <p className="va-muted">展示者须与投稿联系人姓名一致{contact && '（' + contact + '）'}。</p>
      </div>
    );
  const presentations = program.presentations ?? [];
  const updatePresentation = (index: number, patch: Partial<(typeof presentations)[number]>) =>
    onChange({
      ...program,
      presentations: presentations.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  return (
    <div className="va-form" id="va-field-program" tabIndex={-1}>
      <div className="pub-twocol">
        <label>
          整场组织者
          <Input
            id="va-field-organizer"
            value={program.organizer ?? ''}
            maxLength={180}
            readOnly={disabled}
            onChange={(e) => onChange({ ...program, organizer: e.target.value })}
          />
        </label>
        <label>
          主席／主持人
          <Input
            id="va-field-chair"
            value={program.chair ?? ''}
            maxLength={180}
            readOnly={disabled}
            onChange={(e) => onChange({ ...program, chair: e.target.value })}
          />
        </label>
      </div>
      <p className="va-muted">
        组织者须与投稿联系人姓名一致{contact && '（' + contact + '）'}
        。请先将主席与报告人加入署名名单。专题须有 2–4 项分报告。
      </p>
      <ol className="va-program-items">
        {presentations.map((item, i) => (
          <li key={i}>
            <fieldset className="va-form">
              <legend>分报告 {i + 1}</legend>
              <label>
                报告题名
                <Input
                  value={item.title}
                  maxLength={300}
                  readOnly={disabled}
                  onChange={(e) => updatePresentation(i, { title: e.target.value })}
                />
              </label>
              <label>
                报告人（每行一名，最多八名）
                <Textarea
                  value={item.presenters.join('\n')}
                  rows={3}
                  readOnly={disabled}
                  onChange={(e) =>
                    updatePresentation(i, { presenters: e.target.value.split('\n').slice(0, 8) })
                  }
                />
              </label>
              <label>
                分报告摘要（入选后刊入议程）
                <Textarea
                  value={item.abstract}
                  rows={4}
                  maxLength={3000}
                  readOnly={disabled}
                  onChange={(e) => updatePresentation(i, { abstract: e.target.value })}
                />
              </label>
              {!disabled && (
                <div>
                  <Button
                    disabled={i === 0}
                    onClick={() => {
                      onChange({
                        ...program,
                        presentations: presentations.map((entry, position) =>
                          position === i
                            ? presentations[i - 1]!
                            : position === i - 1
                              ? item
                              : entry,
                        ),
                      });
                    }}
                  >
                    上移
                  </Button>{' '}
                  <Button
                    onClick={() =>
                      onChange({
                        ...program,
                        presentations: presentations.filter((_, index) => index !== i),
                      })
                    }
                  >
                    移除此分报告
                  </Button>
                </div>
              )}
            </fieldset>
          </li>
        ))}
      </ol>
      {!disabled && (
        <div>
          <Button
            disabled={presentations.length >= 4}
            onClick={() =>
              onChange({
                ...program,
                presentations: [...presentations, { title: '', presenters: [], abstract: '' }],
              })
            }
          >
            添加分报告
          </Button>
        </div>
      )}
    </div>
  );
}
