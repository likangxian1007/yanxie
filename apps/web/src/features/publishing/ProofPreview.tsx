import { publishableFileRole, publishingVenue, type PublishingSubmission } from '@srh/shared';
import { Markdown } from '@/components/ui';
import { FileDownload } from './ManuscriptFile';
import { displayManuscriptNumber } from './labels';
import { tr } from '@/lib/i18n';

export function ProofPreview({ s, language }: { s: PublishingSubmission; language?: 'zh' | 'en' }) {
  const text = (zh: string, en: string) => (language === 'en' ? en : tr(zh));
  const frozen = ['proof', 'published'].includes(s.stage)
    ? s.versions
        .slice()
        .reverse()
        .find((v) => v.kind === 'proof')
    : null;
  const draft = frozen?.draft ?? s.draft;
  const path = '/publishing/submissions/' + encodeURIComponent(s.id);
  const venue = publishingVenue(s.venue)!;
  const authors = frozen?.authors ?? s.authors;
  const packet =
    frozen?.packet ?? (s.files?.packet?.purpose === 'proof' ? s.files.packet : undefined);
  const productionPdf = packet?.pdf;
  const approvedFiles = (frozen?.fileEntries ?? s.files?.entries)?.filter(
    (entry) => entry.publish && publishableFileRole(entry.role),
  );
  const affiliations = [...new Set(authors.flatMap((a) => a.affiliations))];

  return (
    <section className="pub-section" id="pub-proof">
      <h2>
        {frozen ? text('最终校样', 'Final proof') : text('公开内容预览', 'Public proof preview')}
        {frozen && ' · v' + frozen.number}
      </h2>
      <article className="au-proof">
        <header>
          <span>{venue.name}</span>
          <small>
            {displayManuscriptNumber(s)}
            {frozen && ' · v' + frozen.number}
          </small>
        </header>
        <h3>{draft.title}</h3>
        {(productionPdf ?? draft.mainFile) && (
          <div>
            <h3>{text('公开稿件原件', 'Publication file')}</h3>
            <FileDownload
              path={path}
              downloadPath={packet ? path + '/packet/' + packet.fingerprint : undefined}
              asset={(productionPdf ?? draft.mainFile)!}
            />
          </div>
        )}
        {approvedFiles?.map((entry) => (
          <FileDownload
            key={entry.role + entry.asset.id}
            asset={entry.asset}
            path={path}
            downloadPath={path + '/files/' + entry.asset.id}
          />
        ))}
        <p className="au-byline">
          {authors.map((a, i) => (
            <span key={i}>
              {a.name}
              <sup>
                {a.affiliations.map((v) => affiliations.indexOf(v) + 1).join(',')}
                {a.corresponding ? '*' : ''}
                {a.equalFirst ? '†' : ''}
              </sup>
            </span>
          ))}
        </p>
        <div className="au-affiliations">
          {affiliations.map((name, i) => (
            <p key={name}>
              <sup>{i + 1}</sup> {name}
            </p>
          ))}
          {authors.some((a) => a.corresponding) && (
            <p>* {text('通讯作者', 'Corresponding author')}</p>
          )}
          {authors.some((a) => a.equalFirst) && (
            <p>† {text('共同第一作者', 'Equal first author')}</p>
          )}
        </div>
        <h4>{text('摘要', 'Abstract')}</h4>
        <p>{draft.abstract}</p>
        {draft.secondaryAbstract && (
          <section>
            <h3>{text('英文摘要', 'English abstract')}</h3>
            <p>{draft.secondaryAbstract}</p>
          </section>
        )}
        <Markdown>{draft.body}</Markdown>
        {draft.references.length > 0 && (
          <section>
            <h3>{text('参考文献', 'References')}</h3>
            <ol>
              {draft.references.map((r, i) => (
                <li key={i}>
                  [{i + 1}] {r.authors} ({r.year}) {r.title} · {r.locator} {r.doi}
                </li>
              ))}
            </ol>
          </section>
        )}
        {authors.some((a) => a.roles.length > 0) && (
          <section>
            <h3>{text('作者贡献', 'Author contributions')}</h3>
            {authors
              .filter((a) => a.roles.length > 0)
              .map((a, i) => (
                <p key={i}>
                  {a.name} — {a.roles.join(', ')}
                </p>
              ))}
          </section>
        )}
        {draft.supplements
          .filter((item) => item.publish)
          .map((item, i) => (
            <section key={i}>
              <h3>{item.title}</h3>
              <Markdown>{item.text}</Markdown>
              {item.file && <FileDownload path={path} asset={item.file} />}
            </section>
          ))}
        {draft.poster && (
          <section>
            <h3>{text('展示海报', 'Presentation poster')}</h3>
            <Markdown>{draft.poster}</Markdown>
          </section>
        )}
      </article>
    </section>
  );
}
