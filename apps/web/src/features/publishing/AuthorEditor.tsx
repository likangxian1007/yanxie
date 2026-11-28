import { useState } from 'react';
import { creditRoles, type PublishingAuthorInput, type PublishingSubmission } from '@srh/shared';
import { Button, Input } from '@/components/ui';
import { tr } from '@/lib/i18n';

const emptyAuthor = (): PublishingAuthorInput => ({
  email: '',
  name: '',
  affiliations: [],
  roles: [],
  equalFirst: false,
  corresponding: false,
  contact: false,
});
function copyRoster(s: PublishingSubmission) {
  return (s.pendingAuthors ?? s.authors).map((a) => ({
    name: a.name,
    email: a.email,
    affiliations: a.affiliations,
    roles: a.roles,
    equalFirst: a.equalFirst,
    corresponding: a.corresponding,
    contact: a.contact,
  }));
}

export function AuthorEditor({
  s,
  editable,
  busy,
  onSave,
  onDirty,
  language,
}: {
  s: PublishingSubmission;
  editable: boolean;
  busy: boolean;
  language?: 'zh' | 'en';
  onSave: (rows: PublishingAuthorInput[], version: number) => Promise<boolean>;
  onDirty: (dirty: boolean) => void;
}) {
  const text = (zh: string, en: string) => (language === 'en' ? en : tr(zh));
  const [edit, setEdit] = useState<{ rows: PublishingAuthorInput[]; version: number } | null>(null);
  const rows = edit?.rows ?? copyRoster(s);
  function update(rows: PublishingAuthorInput[]) {
    setEdit({ rows, version: edit?.version ?? s.revision });
    onDirty(true);
  }
  function clear() {
    setEdit(null);
    onDirty(false);
  }
  function change(i: number, patch: Partial<PublishingAuthorInput>) {
    update(rows.map((r, n) => (i === n ? { ...r, ...patch } : r)));
  }
  function move(i: number, step: number) {
    const ordered = [...rows];
    const other = i + step;
    [ordered[i], ordered[other]] = [ordered[other]!, ordered[i]!];
    update(ordered);
  }
  return (
    <section className="pub-section" id="pub-authors" tabIndex={-1}>
      <h2>{text('署名、顺序与贡献', 'Byline, order and contributions')}</h2>
      {s.pendingAuthors && (
        <p className="pub-alert">
          {text(
            '署名变更正在征求同意。原名单在所有必要确认完成前仍有效。',
            'The current byline remains in effect while the authors confirm the requested changes.',
          )}
        </p>
      )}
      <ol>
        {s.authors.map((a, i) => (
          <li className="pub-row" key={a.email}>
            <span>
              {i + 1}. <strong>{a.name}</strong> · {a.email}
              <br />
              {a.affiliations.join(', ')} {a.roles.join(' · ')}{' '}
              {a.equalFirst && text('共同第一作者', 'Equal first author')}{' '}
              {a.corresponding && text('通讯作者', 'Corresponding author')}{' '}
              {a.contact && text('投稿联系人', 'Submitting contact')}
            </span>
            <span>
              {!a.userId
                ? text('待接受邀请', 'Invitation pending')
                : a.approved
                  ? text('已确认署名', 'Byline confirmed')
                  : text('待本人确认', 'Confirmation pending')}
              {['proof', 'published'].includes(s.stage) && (
                <>
                  {' '}
                  ·{' '}
                  {a.proofApproved
                    ? text('已确认校样', 'Proof approved')
                    : text('尚未确认校样', 'Proof approval pending')}
                </>
              )}
            </span>
          </li>
        ))}
      </ol>
      {s.pendingAuthors && (
        <div>
          <h3>{text('拟采用的署名', 'Proposed byline')}</h3>
          <ol>
            {s.pendingAuthors.map((a, i) => (
              <li key={a.email}>
                {i + 1}. {a.name} · {a.email} · {a.affiliations.join(', ')} · {a.roles.join(', ')}{' '}
                {a.equalFirst && text('共同第一作者', 'Equal first author')}{' '}
                {a.corresponding && text('通讯作者', 'Corresponding author')}{' '}
                {a.contact && text('投稿联系人', 'Submitting contact')}
              </li>
            ))}
          </ol>
        </div>
      )}
      {Boolean(s.authorHistory?.length) && (
        <details className="pub-divider">
          <summary>{text('署名变更记录', 'Byline history')}</summary>
          {s.authorHistory?.map((change, i) => (
            <dl key={i} className="au-ledger">
              <dt>{text('日期', 'Date')}</dt>
              <dd>{change.at.slice(0, 10)}</dd>
              <dt>{text('原署名', 'Previous byline')}</dt>
              <dd>{change.before.join(' · ')}</dd>
              <dt>{text('变更后', 'Updated byline')}</dt>
              <dd>{change.after.join(' · ')}</dd>
            </dl>
          ))}
        </details>
      )}
      {editable && (
        <details>
          <summary>{text('编辑署名并邀请合著者', 'Edit byline and invite co-authors')}</summary>
          <form
            className="pub-form pub-divider"
            onSubmit={async (e) => {
              e.preventDefault();
              if (edit && (await onSave(rows, edit.version))) clear();
            }}
          >
            {edit && edit.version !== s.revision && (
              <div className="pub-alert">
                <p>
                  {text(
                    '名单已更新。请对照上方现行名单和下方编辑内容，然后确认仍要提出这份署名方案。',
                    'The byline has changed. Compare the current list with your draft before adopting your proposed byline.',
                  )}
                </p>
                <Button disabled={busy} onClick={() => setEdit({ ...edit, version: s.revision })}>
                  {text('采用本次署名方案', 'Keep this byline proposal')}
                </Button>
              </div>
            )}
            {rows.map((a, i) => (
              <fieldset key={i} disabled={busy} className="pub-group pub-divider">
                <legend>
                  {text('作者', 'Author')} {i + 1}
                </legend>
                <div className="pub-twocol">
                  <label>
                    {text('姓名', 'Name')}
                    <Input
                      required
                      value={a.name}
                      onChange={(e) => change(i, { name: e.target.value })}
                    />
                  </label>
                  <label>
                    {text('邮箱', 'Email')}
                    <Input
                      required
                      type="email"
                      value={a.email}
                      onChange={(e) => change(i, { email: e.target.value })}
                    />
                  </label>
                </div>
                <label>
                  {text('单位（每行一个）', 'Affiliations (one per line)')}
                  <textarea
                    className="rounded border border-line bg-surface p-2"
                    value={a.affiliations.join('\n')}
                    onChange={(e) => change(i, { affiliations: e.target.value.split('\n') })}
                  />
                </label>
                <div className="pub-checks">
                  {(['equalFirst', 'corresponding', 'contact'] as const).map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={a[k]}
                        onChange={(e) => change(i, { [k]: e.target.checked })}
                      />
                      {
                        {
                          equalFirst: text('共同第一作者', 'Equal first author'),
                          corresponding: text('通讯作者', 'Corresponding author'),
                          contact: text('投稿联系人', 'Submitting contact'),
                        }[k]
                      }
                    </label>
                  ))}
                </div>
                <fieldset>
                  <legend>{text('贡献角色（CRediT）', 'CRediT roles')}</legend>
                  <div className="pub-checks">
                    {creditRoles.map((role) => (
                      <label key={role}>
                        <input
                          type="checkbox"
                          checked={a.roles.includes(role)}
                          onChange={(e) =>
                            change(i, {
                              roles: e.target.checked
                                ? [...a.roles, role]
                                : a.roles.filter((r) => r !== role),
                            })
                          }
                        />
                        {role}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="pub-actions">
                  <Button disabled={i === 0} onClick={() => move(i, -1)}>
                    {text('上移', 'Move up')}
                  </Button>
                  <Button disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    {text('下移', 'Move down')}
                  </Button>
                  <Button
                    disabled={rows.length === 1}
                    onClick={() => update(rows.filter((_, n) => i !== n))}
                  >
                    {text('移除', 'Remove')}
                  </Button>
                </div>
              </fieldset>
            ))}
            <div className="pub-actions">
              <Button
                disabled={busy || rows.length >= 50}
                onClick={() => update([...rows, emptyAuthor()])}
              >
                {text('添加合著者', 'Add co-author')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!edit || edit.version !== s.revision}
                loading={busy}
              >
                {text('保存署名与邀请', 'Save byline and send invitations')}
              </Button>
              {edit && (
                <Button disabled={busy} onClick={clear}>
                  {text('取消', 'Cancel')}
                </Button>
              )}
            </div>
          </form>
        </details>
      )}
    </section>
  );
}
