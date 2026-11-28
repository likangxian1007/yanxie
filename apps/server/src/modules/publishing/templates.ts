import { publishingVenueProfile } from '@srh/shared';
import { zip } from '../notebooks/export';
import { invalid, missing } from './service';

const xml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const entries = (resources: Record<string, string>) =>
  Object.entries(resources).map(([name, source]) => ({ name, data: Buffer.from(source) }));
function paragraph(content: string, size = 22, bold = false) {
  return (
    '<w:p><w:pPr><w:spacing w:after="140"/></w:pPr><w:r><w:rPr><w:sz w:val="' +
    size +
    '"/>' +
    (bold ? '<w:b/>' : '') +
    '</w:rPr><w:t xml:space="preserve">' +
    xml(content) +
    '</w:t></w:r></w:p>'
  );
}

export function submissionTemplate(venueId: string, trackId?: string) {
  const profile = publishingVenueProfile(venueId);
  if (!profile) throw missing();
  const track = trackId ? profile.tracks.find((t) => t.id === trackId) : profile.tracks[0];
  if (!track) throw invalid('本刊会不接收该稿型。');
  const name = profile.id + '-' + track.id;
  const revision = profile.ruleVersion;
  if (venueId === 'token-gesture') {
    const main = String.raw`\documentclass[10pt,twocolumn]{article}
\usepackage[margin=0.9in]{geometry}
\usepackage[T1]{fontenc}
\title{Paper title}
\author{Anonymous submission}
\date{}
\begin{document}
\maketitle
\begin{abstract}
% State the question, the work completed, and the supported conclusion.
\end{abstract}
\section{Introduction}
\section{Data and method}
\section{Results}
\section{Limitations}
\section*{Responsible research statement}
\begin{thebibliography}{9}
% Enter the works cited in the paper.
\end{thebibliography}
\end{document}
`;
    return {
      name: name + '.zip',
      mime: 'application/zip',
      data: zip(
        entries({
          'main.tex':
            '% ' +
            profile.name +
            ' · ' +
            track.label +
            ' · Rules ' +
            revision +
            '\n% ' +
            track.description +
            '\n' +
            main,
        }),
      ),
    };
  }
  const en = profile.language === 'en';
  const abstract =
    venueId === 'street-history' ? '议程摘要 / Program abstract' : en ? 'Abstract' : '摘要';
  const heads = profile.template
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3));
  const mandatory = profile.fields.filter(
    (f) => (!f.tracks || f.tracks.includes(track.id)) && f.required,
  );
  let body =
    paragraph(profile.name, 34, true) +
    paragraph(
      track.label + ' · ' + (en ? 'Author template · rules ' : '投稿模板 · 刊规 ') + revision,
      20,
    ) +
    paragraph(en ? 'Manuscript title' : '题名', 30, true) +
    paragraph(abstract, 25, true) +
    paragraph(' ') +
    heads.map((h) => paragraph(h, 26, true) + paragraph(' ')).join('') +
    mandatory
      .map((f) => paragraph(f.label, 23, true) + paragraph(f.help, 19) + paragraph(' '))
      .join('');
  if (venueId === 'wall-acoustics')
    body +=
      paragraph('Abstract', 26, true) + paragraph('Keywords', 22) + paragraph('参考文献', 26, true);
  if (venueId === 'subject-to-recall')
    body += paragraph('References', 26, true) + paragraph('Material availability', 26, true);
  const noteType =
    venueId === 'archival-evidence'
      ? 'footnote'
      : venueId === 'spare-comma'
        ? 'endnote'
        : undefined;
  const resources: Record<string, string> = {};
  let types = '';
  if (noteType) {
    const label = noteType === 'footnote' ? '原件引注示例' : 'Specimen endnote';
    body +=
      paragraph(label, 24, true) +
      '<w:p><w:r><w:t>' +
      xml(noteType === 'footnote' ? '据原件转录的文字' : 'Passage from the cited edition') +
      '</w:t></w:r><w:r><w:' +
      noteType +
      'Reference w:id="1"/></w:r></w:p>';
    const description =
      noteType === 'footnote'
        ? '馆藏机构，全宗、档号，卷页或叶码。'
        : 'Author, title, editor, edition (place, year), page or line.';
    resources['word/' + noteType + 's.xml'] =
      '<w:' +
      noteType +
      's xmlns:w="' +
      ns +
      '"><w:' +
      noteType +
      ' w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:' +
      noteType +
      '><w:' +
      noteType +
      ' w:id="1"><w:p><w:r><w:' +
      noteType +
      'Ref/></w:r><w:r><w:t xml:space="preserve"> ' +
      xml(description) +
      '</w:t></w:r></w:p></w:' +
      noteType +
      '></w:' +
      noteType +
      's>';
    resources['word/_rels/document.xml.rels'] =
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
      rel +
      '/' +
      noteType +
      's" Target="' +
      noteType +
      's.xml"/></Relationships>';
    types =
      '<Override PartName="/word/' +
      noteType +
      's.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.' +
      noteType +
      's+xml"/>';
  }
  resources['word/document.xml'] =
    '<w:document xmlns:w="' +
    ns +
    '"><w:body>' +
    body +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>';
  resources['_rels/.rels'] =
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
    rel +
    '/officeDocument" Target="word/document.xml"/></Relationships>';
  resources['[Content_Types].xml'] =
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    types +
    '</Types>';
  return {
    name: name + '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    data: zip(entries(resources)),
  };
}
