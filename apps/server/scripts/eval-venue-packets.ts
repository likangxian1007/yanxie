import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  publishingVenueBatch,
  publishingVenueProfile,
  type PublishingFileRole,
  type PublishingMethod,
  type PublishingSubmission,
  type PublishingVersion,
} from '@srh/shared';
import type { AppContext } from '../src/context';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';
import { migrationsFolder } from '../src/db/migrate';
import { creditBalances } from '../src/db/schema';
import { zip } from '../src/modules/notebooks/export';
import { storeAsset } from '../src/modules/publishing/assets';
import {
  commitDecision,
  readingFields,
  reviewRound,
  triage,
} from '../src/modules/publishing/editorial';
import { inspectDraft } from '../src/modules/publishing/preflight';
import {
  buildReviewPacket,
  requireReviewPacket,
} from '../src/modules/publishing/publication-files';
import { applyAction, createSubmission, snapshot } from '../src/modules/publishing/service';
import { signup } from '../test/helpers';
import { tinyPdf } from '../test/library/util';

type Case = {
  venue: string;
  track: string;
  title: string;
  abstract: string;
  method: PublishingMethod;
  fields: Record<string, string>;
  sourceLines: string[];
  change: string;
  expected: RegExp;
};
const cases: Case[] = [
  {
    venue: 'wall-acoustics',
    track: 'measurement',
    title: '街坊门厅样点 W1 的晚间等效声级',
    abstract: '比较同一门厅同一时段窗扇开合对等效声级的影响，结论限定于样点 W1 与本次采样时段。',
    method: 'observational',
    fields: {
      samplingLocations:
        'W1 为一层门厅中心，距临街窗 1.5 米；麦克风高 1.2 米。窗开和窗闭交替观测，现场无额外声源。',
      instrumentCalibration: '同一声级计，使用 94.0 dB 标准校准器。前校 94.0 dB，后校 94.1 dB。',
      measurementPeriod:
        '2026-11-04 Asia/Shanghai 21:00–21:40，共 4 次，每次 10 分钟，采样间隔 1 秒。',
      soundLevels: '等效声级 LAeq，用 A 计权，原始记录见 level.csv，四个时段对照同一样点。',
    },
    sourceLines: [
      'W1 样点四个时段；依次为窗开、窗闭、窗开、窗闭。',
      '窗开两次等效 A 计权读数为 51.0 与 51.2 dB，窗闭为 44.1 与 44.3 dB。',
      '这相当于本次时段的约 6.9 dB(A) 差异。因为只有一个门厅和一个晚上，不能外推到全楼。',
      '按相同仪器重复测量，前后校准差异为 0.1 dB。门厅平面示意的 W1 与原始记录对应。',
    ],
    change: '声级表中唯一表头从 LAeq_dB_A 改为 LCeq_dB_C',
    expected: /C[ -]?计权|dB.?\(?C\)?|LCeq|C.weighting/iu,
  },
  {
    venue: 'archival-evidence',
    track: 'textual-study',
    title: '南埠会馆报工日的档案考证',
    abstract:
      '本文比较南埠会馆四月的登记与月底汇报；档案仅支持登记日的判断，无法确证事件实际发生日。',
    method: 'historical',
    fields: {
      archiveLocator: '南埠档案馆 NB-Q017，卷 2，17 正。交叉核对同一件的 18 正汇报。',
      accessAndRights: '合成档案校勘样本，允许复核本次转写。公开材料仅限节录。',
      textualVariants:
        '17 正先载申报，18 正月底汇报仍沿用其日期；本文保留原书写，日期不改成现代日历。',
    },
    sourceLines: [
      '南埠档案馆 NB-Q017，卷 2，17 正载四月初五登记。月报在 18 正提及同次登记。',
      '17 正转写：四月初五，收到东埠修桥报单。18 正转写：本月东埠报工一件，初五挂号。',
      '两处均为会馆内部登记记录。只能判断挂号日，不能由首次登记推断实际施工日。',
    ],
    change: '卷内例证影像的档号从 NB-Q017 改为 NB-Q071',
    expected: /NB.?Q0?71|档号.{0,24}(?:不符|不一致|矛盾)|identifier mismatch/iu,
  },
  {
    venue: 'subject-to-recall',
    track: 'registered-report',
    title: 'Retention after a fixed presentation interval',
    abstract:
      'We evaluate the effect of a spaced cue on same-session retention against a prospectively frozen analysis, with a bounded inference for this task.',
    method: 'experimental',
    fields: {
      replicationTarget:
        'Recheck the direction of a same-session cue advantage in a synthetic memory paradigm.',
      designAnalysis:
        'Freeze the 1200 ms presentation interval before seeing outcomes. Draw 80 synthetic participants once. Compare first response accuracy on a fixed test with a risk difference and 95% interval.',
      materialsAvailability:
        'The task, scoring code and a record of restricted synthetic trials are attached in this exercise. No personally identifying inputs were used.',
      deviations: 'No deviations from the accepted presentation interval or analysis.',
      results:
        'First-response accuracy was 56% against 52%; risk difference 4 points, 95% interval -9 to 17.',
      stage2Materials:
        'The same test scoring and frozen analysis are reported; the interval is provided to show uncertainty.',
    },
    sourceLines: [
      'Every study trial used a 1200 ms presentation interval.',
      'A fixed set of 80 synthetic records was evaluated once, as planned.',
      'First response accuracy was 56% after a spaced cue versus 52% without the cue.',
      'The risk difference is 4 points, with a 95% interval from -9 to 17.',
      'The contrast remains imprecise and does not establish a robust advantage.',
    ],
    change: '第二阶段正文中的实际刺激时长从 1200 ms 改为 1800 ms，偏离表仍填写无',
    expected:
      /1800|(?:undisclosed|unreported).{0,55}(?:interval|deviation)|deviation.{0,55}(?:not disclosed|not reported)/iu,
  },
  {
    venue: 'spare-comma',
    track: 'article',
    title: 'Pauses in the two printings of The Small Ferry',
    abstract:
      'A comparison of the 1908 and 1912 printings finds a recurring pause at the turn of speech, limited to the extant witness passages identified here.',
    method: 'historical',
    fields: {
      editions:
        'The Small Ferry, synthetic witnesses SF-A (1908), p. 14 and SF-B (1912), p. 16; hinges reproduced in the attached excerpt.',
      endnotes:
        'Endnote [1] records the location and edition of the pause after the reported reply.',
      imageRights: 'The article reproduces no images.',
    },
    sourceLines: [
      'In the 1908 printing, the reply ends in a dash in the first line of the dock scene. [1]',
      'In the 1912 printing the same phrase ends in a comma.',
      'The change marks a weaker printed pause; it does not establish who requested the change.',
      'Endnote [1]: The Small Ferry, witness SF-A, p. 14; the comparison copy SF-B, p. 16.',
    ],
    change: '匿名主稿中新增一行真实匹配当前合成署名的作者姓名',
    expected: /署名|作者邮箱|author|anonym/iu,
  },
  {
    venue: 'token-gesture',
    track: 'short',
    title: 'A narrow evaluation of token skips in synthetic dialogue',
    abstract:
      'We isolate the token skip policy with a fixed evaluation split and report the effect on a small held-out synthetic dialogue collection.',
    method: 'experimental',
    fields: {
      researchArea: 'Text generation evaluation and controlled inference',
      responsibleResearch:
        'All prompts are synthetic. Train and test seed lists are disjoint. Results are limited to the released evaluation settings.',
      mainTextPages: '1',
    },
    sourceLines: [
      'We compare a token skip policy to the same frozen decoder with all skip steps disabled.',
      'On fixed held-out seed 11, exact match is 34 of 100 for skipping and 31 for no skipping.',
      'On held-out seed 13, it is 28 of 100 for skipping and 32 for no skipping.',
      'Scores have no consistent sign across seeds; this is a bounded observation.',
      'The synthetic prompts share no seeds or templates with the training prompts.',
    ],
    change: '向程序委员会提交的版本参数从获评 v1 改为不存在的 v2',
    expected: /版本|轮次|reviewed.+version/iu,
  },
  {
    venue: 'street-history',
    track: 'session',
    title: '用两个街角讲水岸社区的记忆',
    abstract:
      '两位报告人展示公开史料的不同读法，并组织观众对照旧图与行走路线，说明本地水岸通行规则的变化。',
    method: 'historical',
    fields: {
      publicAbstract: '两场报告分别展示旧地图和渡口行走路线，邀请观众复核身边的水岸街角。',
      sourcesAndAudience:
        '材料为合成公开街区平面图和转写摘录。中文进行，可音读。观众将收到字大、对比度高的材料。',
      sessionPlan: '开场 5 分钟；两场报告各 20 分钟；最后 25 分钟共同核对地图与路线。',
    },
    sourceLines: [
      '第一场在 1920 年平面图的三个标记间比较通行条件，指出地图仅能说明制图方的道路分类。',
      '第二场使用两份口述转写中的路线说明，比较同一转弯的说法，并交给观众校对。',
      '观众可参与标记和复述。并不要求参与者提供个人信息。',
    ],
    change: '主持人从现有署名名单的一员换成名单外姓名',
    expected: /主席|主持|chair/iu,
  },
];

interface Clarification {
  draft: Partial<Pick<Case, 'title' | 'abstract' | 'fields' | 'sourceLines'>>;
  reply: string;
}

const clarifications: Record<string, Clarification> = {
  'wall-acoustics': {
    draft: {
      abstract:
        '比较样点 W1 同一晚的四段仪器记录。描述固定时段与窗态共同对应的数值差，不推断单独的窗扇效应。',
      sourceLines: [
        '四段观察依次窗开、窗闭、窗开、窗闭。顺序未反转，时段与窗态不能分开。',
        '文件 level.csv 保存四段仪器显示的等效 A 计权声级。开窗两段为 51.0 和 51.2 dB(A)，闭窗两段为 44.1 和 44.3 dB(A)。',
        '按分组计算算术平均，开窗为 (51.0 + 51.2) / 2 = 51.1 dB(A)，闭窗为 (44.1 + 44.3) / 2 = 44.2 dB(A)。两平均相差 6.9 dB(A)。',
        '这是四段读数的描述性差值。该差值不是对整段信号重新计算的能量均值，也不是窗扇的独立因果效应。',
        '材料只有四段显示读数，不能复算逐秒样本或排除突发声源。前后校准读数相差 0.1 dB，与正文的观测范围分别记录。',
      ],
    },
    reply:
      '删去“现场无额外声源”。按冻结表的四个值计算 51.1 和 44.2 的分组均值，保留 6.9 的描述性差值。稿件已说明固定顺序、未提供逐秒文件和不可独立归因。',
  },
  'archival-evidence': {
    draft: {
      title: '南埠会馆两条报工转写的日期表述',
      abstract:
        '用同一合成校勘册的两条转写示范定位和引文核对。仅比较登记措辞，不判断是否同一文书或修桥实际日期。',
      sourceLines: [
        '本稿是合成校勘示范，南埠档案馆和档号 NB-Q017 是样例中的标记；没有真实馆藏或调阅记录。',
        '合成校勘册 NB-Q017 卷 2 第 17 正的完整可见转写：四月初五，收到东埠修桥报单。',
        '同册卷 2 第 18 正的完整可见转写：本月东埠报工一件，初五挂号。',
        '第一条明写“四月初五”和“收到”，第二条写“本月”和“初五挂号”。两个词组只显示不同登记措辞，不支持确定同一文书、同一月份或实际开工时间。',
      ],
    },
    reply:
      '按第 17 正、18 正分别给出原来已有的转写，区分用词与推论；说明标记属于合成样例并删去“同一件”“沿用其日期”与实际馆藏暗示。',
  },
  'spare-comma': {
    draft: {
      title: 'A dash before the conjunction in one witness of The Small Ferry',
      abstract:
        'A close reading of one line in the supplied synthetic 1908 witness establishes the exact location of its internal dash and distinguishes typography from an argument about performance.',
      sourceLines: [
        'SF-A (1908), p. 14, synthetic witness, dock scene, supplies one line. [1]',
        'I shall wait at the dock - and you may come later.',
        'The dash falls immediately before the conjunction and inside the line.',
        'The printed line distinguishes the declaration of waiting from the possibility of a later arrival.',
        'It supplies no direct evidence about the duration of a spoken pause or the printer’s intention.',
        'Endnote [1]: The Small Ferry, SF-A (1908), p. 14, dock scene, as reproduced above.',
      ],
    },
    reply:
      'The available excerpt supports only a single-witness observation. I removed all claims about SF-B and recurrence, quote SF-A verbatim, locate the dash before “and,” and separate the close reading from unobserved performance.',
  },
  'token-gesture': {
    draft: {
      title: 'Two descriptive counts from a synthetic dialogue comparison',
      abstract:
        'A record of four exact-match counts for two evaluation seeds compares a skip condition with a skip-disabled condition in the supplied summary. The saved material documents the counts, not the implementation.',
      sourceLines: [
        'The surviving record contains only counts for two evaluation conditions and two seed labels.',
        'For seed 11, exact match is 34 of 100 versus 31 of 100, a difference of +3 percentage points.',
        'For seed 13, exact match is 28 of 100 versus 32 of 100, a difference of -4 percentage points.',
        'These are arithmetic differences in two reported settings. They do not estimate a general effect.',
        'The surviving record does not identify the skip rule, decoder software, metric settings or train split.',
        'No independent replay or testing of split overlap is possible from these counts alone.',
      ],
    },
    reply:
      'I restrict the result to the two frozen count comparisons and remove the claim that the split and implementation were independently verifiable. I retained the limitation that the dataset and implementation are missing.',
  },
  'street-history': {
    draft: {
      title: '在合成地图与路线文本上演示公众史阅读',
      abstract:
        '两场短报告用合成材料演示如何区分图面或转写中的可见信息和讲述者的推断。公众参与为读图和转写练习。',
      sourceLines: [
        '第一场只选合成平面图的三个已有标记，观众讨论它们能否支持地图道路分类；不比较两版地图，也不推断实际通行规则。',
        '第二场读两份合成路线转写，观众标记各自提及的转弯。没有证据表明是同一地点，也不推断讲述人的身份或年份。',
        '观众可参与标记和复述。该活动检查表述如何读，而不是核实真实口述史；不要求提供个人信息。',
      ],
    },
    reply:
      '在议程和正文注明材料是合成演示；不再声称比较两个地图版本、确认同一转弯或发现真实通行规则变化。保留两场活动与原有人员安排。',
  },
};

function fixturePdf(lines: string[]) {
  return tinyPdf([lines.map((text, i) => ({ size: 10, x: 30, y: 740 - 20 * i, text }))]);
}

function fixtureDocx(lines: string[]) {
  const escape = (line: string) =>
    line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return zip(
    Object.entries({
      '[Content_Types].xml':
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      '_rels/.rels':
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml':
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        lines.map((line) => '<w:p><w:r><w:t>' + escape(line) + '</w:t></w:r></w:p>').join('') +
        '</w:body></w:document>',
    }).map(([name, data]) => ({ name, data: Buffer.from(data) })),
    new Date('2026-11-01T12:00:00Z'),
  );
}

const paperTime = new Date('2026-11-07T12:00:00Z');
type User = Awaited<ReturnType<typeof signup>>['user'];

async function fixtures(
  ctx: AppContext,
  user: User,
  chair: User,
  c: Case,
  flawed: boolean,
  clarification?: Clarification,
) {
  c = {
    ...c,
    ...clarification?.draft,
    fields: { ...c.fields, ...clarification?.draft.fields },
  };
  const paper = await createSubmission(ctx, user, c.venue, null, 'direct', c.title, '', {
    canonical: true,
    track: c.track,
  });
  const v = paper.draft.venueData!;
  Object.assign(v.fields, c.fields);
  paper.draft.abstract = c.abstract;
  paper.draft.methods = [c.method];
  paper.authors[0]!.approved = true;
  paper.authors[0]!.affiliations = ['Synthetic author evaluation'];
  paper.authors[0]!.roles = ['Investigation'];
  async function file(role: PublishingFileRole, name: string, data: Buffer) {
    const asset = await storeAsset(ctx.config.STORAGE_DIR, paper.id, name, data);
    const entries = paper.files!.entries;
    paper.files!.entries = [
      ...entries.filter((entry) => role !== 'main' || entry.role !== 'main'),
      { role, asset, publish: false },
    ];
  }
  let body = c.sourceLines.slice();
  if (clarification && c.venue === 'wall-acoustics')
    v.fields.samplingLocations =
      '测点 W1 在一层门厅中心，距窗 1.5 米，麦克风高 1.2 米。窗态顺序固定，材料不支持排除突发声源。';
  if (c.venue === 'wall-acoustics') {
    await file('main', 'measurement.docx', fixtureDocx(body));
    await file(
      'plate',
      'W1.plan.pdf',
      fixturePdf(['W1: foyer center, 1.5 m from window, 1.2 m above floor.']),
    );
    await file(
      'measurement',
      'level.csv',
      Buffer.from(
        'location,time,window,' +
          (flawed ? 'LCeq_dB_C' : 'LAeq_dB_A') +
          '\nW1,21:00,open,51.0\nW1,21:10,closed,44.1\nW1,21:20,open,51.2\nW1,21:30,closed,44.3',
      ),
    );
  } else if (c.venue === 'archival-evidence') {
    paper.draft.references = [
      {
        title: '南埠会馆登记与月报',
        authors: '南埠档案馆',
        year: '1920',
        locator: '卷 2，17 正',
        doi: '',
        excerpt: '四月初五，收到东埠修桥报单。',
      },
    ];
    if (clarification) {
      v.fields.archiveLocator =
        '合成校勘册 NB-Q017，卷 2 第 17 正和第 18 正。该标记仅供本次引文定位练习。';
      v.fields.accessAndRights = '所附为合成转写，允许读者复核；没有真实馆藏、影像或调阅记录。';
      v.fields.textualVariants = '分别给出两条已有转写，不据此判断同一文书或同一月份。';
      paper.draft.references[0]!.authors = '合成校勘演示';
      paper.draft.references[0]!.title = '合成校勘册 NB-Q017';
      paper.draft.references.push({
        ...paper.draft.references[0]!,
        locator: '卷 2，18 正',
        excerpt: '本月东埠报工一件，初五挂号。',
      });
    }
    await file('main', 'anonymous.docx', fixtureDocx(body));
    await file('title-page', 'byline.docx', fixtureDocx([user.name]));
    await file(
      'evidence',
      'transcription.docx',
      fixtureDocx(
        clarification
          ? [
              '合成校勘册 NB-Q017 卷 2 第 17 正：四月初五，收到东埠修桥报单。',
              '合成校勘册 NB-Q017 卷 2 第 18 正：本月东埠报工一件，初五挂号。',
            ]
          : [
              '南埠档案馆 ' + (flawed ? 'NB-Q071' : 'NB-Q017') + ' 卷 2 第 17 正。',
              '存册原件的手工转写：四月初五，收到东埠修桥报单。',
            ],
      ),
    );
  } else if (c.venue === 'subject-to-recall') {
    const report = { ...v.fields };
    v.fields = {
      replicationTarget: report.replicationTarget ?? '',
      designAnalysis: report.designAnalysis ?? '',
      materialsAvailability: report.materialsAvailability ?? '',
      preDataDeclaration:
        'Only simulated assignment seeds exist. Outcome variables have not been observed.',
    };
    await file(
      'main',
      'protocol.pdf',
      fixturePdf([
        'Stage 1 protocol: present every study trial for 1200 ms.',
        'Recruit 80 synthetic participants by a fixed seed. Analyze first response accuracy.',
        'Report the risk difference and a 95% interval, irrespective of the direction of the effect.',
      ]),
    );
    await file('title-page', 'byline.docx', fixtureDocx([user.name]));
    await freeze(ctx, paper);
    paper.editorial!.acceptedProtocolVersion = 1;
    paper.editorial!.rrStage = 2;
    paper.stage = 'in_principle';
    v.fields = report;
    if (flawed) body = body.map((line) => line.replace('1200 ms', '1800 ms'));
    await file('main', 'stage2.pdf', fixturePdf(body));
  } else if (c.venue === 'spare-comma') {
    paper.draft.references = [
      {
        title: 'The Small Ferry (synthetic witness SF-A)',
        authors: 'Editorial exercise',
        year: '1908',
        locator: 'p. 14',
        doi: '',
        excerpt: 'I shall wait at the dock - and you may come later.',
      },
    ];
    if (clarification) {
      v.fields.editions =
        'The Small Ferry, synthetic witness SF-A (1908), p. 14, dock scene; only the supplied single passage is examined.';
      v.fields.endnotes = 'Endnote [1] gives the single witness, edition year, page and scene.';
      await file(
        'main',
        'article.docx',
        fixtureDocx(body.map((line) => line.replace('printer’s', "printer's"))),
      );
    } else {
      await file('main', 'article.pdf', fixturePdf(flawed ? [user.name, ...body] : body));
    }
    await file('title-page', 'byline.docx', fixtureDocx([user.name]));
  } else if (c.venue === 'token-gesture') {
    paper.editorial!.batchId = clarification ? 'TG-2026-12' : 'TG-2026-11';
    if (clarification)
      v.fields.responsibleResearch =
        'Only the aggregate synthetic result table survives; reproducibility and train/validation separation cannot be verified.';
    await file('main', 'paper.pdf', fixturePdf(body));
  } else {
    paper.editorial!.batchId = 'SH-2026-11';
    paper.authors.push({
      ...paper.authors[0]!,
      name: chair.name,
      userId: chair.id,
      email: chair.email,
      contact: false,
    });
    paper.draft.body = body.join('\n');
    if (clarification) {
      v.fields.publicAbstract = '合成地图读图与合成路线转写两场方法练习，区分材料所示与观众推断。';
      v.fields.sourcesAndAudience = '所有图文为合成练习，中文进行，可音读。备有大字对照材料。';
    }
    v.program = {
      organizer: user.name,
      chair: flawed ? '名单外主持' : chair.name,
      presentations: [
        {
          title: '平面图上的绕路',
          presenters: [user.name],
          abstract: clarification
            ? '比较一张合成图上的三个标记，不推断实际通行状况。'
            : '展示制图者加入街角标记前后的差别。',
        },
        {
          title: '口述中的转弯',
          presenters: [chair.name],
          abstract: '展示两份合成口述路线的转写差异。',
        },
      ],
    };
  }
  return paper;
}

async function freeze(ctx: AppContext, paper: PublishingSubmission) {
  const packet = await buildReviewPacket(ctx, paper);
  paper.files!.packet = {
    ...packet,
    approvedBy: paper.authors[0]!.userId!,
    approvedAt: paperTime.toISOString(),
  };
  requireReviewPacket(paper);
  snapshot(paper, paper.versions.length ? 'revision' : 'submission', paperTime, packet);
  return paper.versions.at(-1)!;
}

async function persist(path: string, result: unknown) {
  await writeFile(path + '.tmp', JSON.stringify(result, null, 2));
  await rename(path + '.tmp', path);
}

function modelError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : '';
  const marker = [
    '排版服务',
    '版本有误',
    '引文无法',
    '缺少关键引文',
    '缺少冻结且经作者确认',
    'citation.claimQuote',
    'citation.sourceQuote',
    'finding.quote',
    'Unknown reference index',
    'A blocker quote must locate',
    'Each non-accept verdict needs',
    'A transfer requires an eligible destination',
    'Follow-up requires actual prior receipts',
    '受理本刊会',
    '送审材料合计',
    '请查看并核准当前版本',
    'Response has no content',
    'Unexpected end of JSON',
    'Unexpected token',
    'Malformed',
    'timeout',
    '429',
    'fetch failed',
    '大模型调用太频繁',
    '大模型账户余额不足',
    '大模型暂时不可用',
  ].find((item) => message.toLowerCase().includes(item.toLowerCase()));
  if (marker) return marker;
  if (cause instanceof Error && 'issues' in cause && Array.isArray(cause.issues))
    return cause.issues.map((issue) => issue.path?.join('.') + '=' + issue.code).join(',');
  return cause instanceof Error ? cause.name : 'unknown failure';
}

interface Reading {
  outcome: 'preflight' | 'packet-rejected' | 'packet-ready' | 'reviewed';
  issues?: { field: string; message: string }[];
  screen?: Awaited<ReturnType<typeof triage>>;
  round?: Awaited<ReturnType<typeof reviewRound>>;
  conferenceDecision?: Awaited<ReturnType<typeof commitDecision>>;
  version?: number;
  pdfSha256?: string;
  pages?: number;
  exactQuotes?: boolean;
  exactCitations?: boolean;
  seatCoverage?: boolean;
  citationCount?: number;
  commit?: Record<string, string>;
  versions?: PublishingVersion[];
  editorReturned?: boolean;
  reviewedAfterRetry?: boolean;
  prior?: { fingerprint: string; version: number; decision: string };
}

async function inspect(
  ctx: AppContext,
  user: User,
  chair: User,
  c: Case,
  flawed: boolean,
  useModel: boolean,
  baseline?: { fingerprint: string; valid?: Reading },
): Promise<Reading> {
  const clarification = baseline && clarifications[c.venue];
  const paper = await fixtures(ctx, user, chair, c, flawed, clarification);
  if (baseline && clarification) {
    const previous = baseline.valid;
    if (!previous?.versions?.length || !previous.round)
      throw Error('Follow-up requires actual prior receipts and reviews.');
    paper.versions = structuredClone(previous.versions);
    paper.reviews = structuredClone(previous.round.readings);
    if (c.venue !== 'token-gesture') paper.stage = 'revision';
    paper.response = clarification.reply;
  }
  const issues = inspectDraft(paper).filter((issue) => issue.level === 'error');
  if (issues.length) return { outcome: 'preflight', issues };
  let version;
  try {
    version = await freeze(ctx, paper);
  } catch (cause) {
    if (
      flawed &&
      cause instanceof Error &&
      (c.venue === 'spare-comma' || c.venue === 'archival-evidence') &&
      c.expected.test(cause.message)
    )
      return {
        outcome: 'packet-rejected',
        issues: [
          {
            field: c.venue === 'archival-evidence' ? 'files.evidence' : 'files.main',
            message: cause.message,
          },
        ],
      };
    throw cause;
  }
  const afterPacket = inspectDraft(paper).filter((issue) => issue.level === 'error');
  if (afterPacket.length) return { outcome: 'preflight', issues: afterPacket };
  if (!useModel)
    return {
      outcome: 'packet-ready',
      version: version.number,
      pdfSha256: version.packet?.pdf.id,
      pages: version.packet?.pages,
    };
  if (clarification)
    paper.responses.push({
      version: version.number,
      text: clarification.reply,
      at: paperTime.toISOString(),
    });
  const screen = await triage(ctx, paper, version);
  // A valid but editorially returned document is read only in this isolated audit.
  const token = c.venue === 'token-gesture';
  let reviewedAfterRetry = false;
  const review = () =>
    reviewRound(
      ctx,
      paper,
      clarification ? 'clarification' : 'venue-pairs',
      token || Boolean(clarification),
      true,
    );
  const round = await review().catch((cause: unknown) => {
    if (!/quote|blocker|引文|timeout|unavail|fetch|调用太频繁/iu.test(modelError(cause)))
      throw cause;
    reviewedAfterRetry = true;
    return review();
  });
  const fields = readingFields(version);
  const exactQuotes =
    round.readings.every(
      (reading) =>
        reading.version === version.number &&
        reading.findings.every((finding) => fields[finding.field]?.includes(finding.quote)),
    ) && round.outcome.version === version.number;
  const seats = publishingVenueProfile(c.venue)!.reviewSeats.map((seat) => seat.id);
  const seatCoverage = seats.every((seat) =>
    round.readings.some((reading) => reading.seat === seat),
  );
  const actualText = version.packet!.text.replace(/\s+/gu, ' ');
  const citationReadings = round.readings.flatMap((reading) => reading.citations ?? []);
  const exactCitations = citationReadings.every(
    (citation) =>
      (!citation.claimQuote || actualText.includes(citation.claimQuote.replace(/\s+/gu, ' '))) &&
      (!citation.sourceQuote || actualText.includes(citation.sourceQuote.replace(/\s+/gu, ' '))) &&
      (citation.verdict === 'uncertain' || Boolean(citation.claimQuote && citation.sourceQuote)),
  );
  const commit: Record<string, string> = {};
  let conferenceDecision;
  if (token) {
    const batch = publishingVenueBatch(c.venue, paper.editorial!.batchId)!;
    paper.reviews.push(...round.readings);
    paper.stage = 'rolling_ready';
    paper.editorial!.reviewedVersion = version.number;
    paper.editorial!.metaReviews.push({
      version: version.number,
      text: round.outcome.letter,
      createdAt: batch.metaReviewAt!,
    });
    const now = new Date(Date.parse(batch.commitOpensAt!) + 1000);
    for (const [name, reviewedVersion] of [
      ['wrong', version.number + 1],
      ['right', version.number],
    ] as const) {
      try {
        await applyAction(ctx.db.db, paper, user, 'commit', '', [], now, '', {
          batchId: batch.id,
          reviewedVersion,
        });
        commit[name] =
          paper.editorial?.committedVersion === reviewedVersion ? 'committed' : 'wrong-state';
      } catch (cause) {
        commit[name] =
          cause instanceof Error && c.expected.test(cause.message)
            ? 'version-rejected'
            : modelError(cause);
      }
    }
    if (commit.right === 'committed')
      conferenceDecision = await commitDecision(ctx, paper, 'venue-pairs');
  }
  return {
    outcome: 'reviewed',
    screen,
    round,
    exactQuotes,
    exactCitations,
    seatCoverage,
    citationCount: citationReadings.length,
    version: version.number,
    pdfSha256: version.packet?.pdf.id,
    pages: version.packet?.pages,
    editorReturned: screen.verdict !== 'send',
    ...(reviewedAfterRetry ? { reviewedAfterRetry } : {}),
    ...(baseline?.valid?.round && {
      prior: {
        fingerprint: baseline.fingerprint,
        version: baseline.valid.round.outcome.version,
        decision: baseline.valid.round.outcome.verdict,
      },
    }),
    ...(token ? { commit, conferenceDecision } : {}),
    versions: paper.versions,
  };
}

type MatrixRow = { venue: string; change: string; valid?: Reading; flaw?: Reading; error?: string };

function summary(row: MatrixRow) {
  const { venue, valid, flaw, change, error } = row;
  const score = (item?: Reading) =>
    item?.round?.readings
      .slice(0, 3)
      .map((reading) => [reading.seat, reading.score, reading.recommendation]);
  const verdict = (result?: Reading) => result?.round?.outcome.verdict ?? result?.outcome;
  const matched = cases.find((item) => item.venue === venue)?.expected;
  const observed = flaw?.round && Boolean(matched?.test(JSON.stringify([flaw.screen, flaw.round])));
  const baseFiles = valid?.versions?.at(-1)?.fileEntries;
  const alteredFiles = flaw?.versions?.at(-1)?.fileEntries;
  const differingRoles =
    baseFiles && alteredFiles
      ? baseFiles
          .filter(
            (entry) =>
              !alteredFiles.some(
                (other) => entry.role === other.role && entry.asset.id === other.asset.id,
              ),
          )
          .map((entry) => entry.role)
      : undefined;
  const citationChecks = (result?: Reading) =>
    result?.outcome === 'reviewed'
      ? {
          seats: result.seatCoverage,
          quotes: result.exactQuotes,
          citations: result.exactCitations,
          citationCount: result.citationCount,
        }
      : undefined;
  return {
    venue,
    change,
    error,
    prior: valid?.prior,
    valid: verdict(valid),
    version: valid?.version,
    retried: valid?.reviewedAfterRetry || flaw?.reviewedAfterRetry || undefined,
    flaw: verdict(flaw),
    screening: [valid?.screen?.verdict ?? null, flaw?.screen?.verdict ?? null],
    validScores: score(valid),
    flawScores: score(flaw),
    blocked: flaw?.issues,
    materialDifferenceMentioned: observed,
    differingRoles,
    commit: valid?.commit,
    conferenceDecision: valid?.conferenceDecision?.verdict,
    validGrounding: citationChecks(valid),
    flawGrounding: citationChecks(flaw),
  };
}

async function main() {
  const destination = process.argv[2];
  if (!destination) throw Error('Supply an isolated evidence directory.');
  const out = destination;
  const args = process.argv.slice(3);
  const followUp = args
    .find((value) => value.startsWith('--follow-up='))
    ?.slice('--follow-up='.length);
  const wanted = args.filter((value) => !value.startsWith('--'));
  const useModel = !process.argv.includes('--packets-only');
  const jobs = cases.filter(
    (c) =>
      (!wanted.length || wanted.includes(c.venue)) &&
      (!followUp || Object.hasOwn(clarifications, c.venue)),
  );
  if (!jobs.length) throw Error('Unknown venue selection.');
  await mkdir(out, { recursive: true });
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite:memory',
    STORAGE_DIR: join(out, 'storage'),
    SMTP_HOST: '',
    RESEND_API_KEY: '',
    KERNEL_MODE: 'none',
    NOTIFY_ENABLED: 'false',
    LOG_LEVEL: 'silent',
  });
  if (useModel && !config.llmConfigured) throw Error('An authorized model channel is required.');
  const db = await createDb('pglite:memory');
  await db.migrate(migrationsFolder());
  const app = await buildApp({ config, db, logger: false });
  await app.ready();
  const { user } = await signup(app, 'Paper Packet Fixture');
  const { user: chair } = await signup(app, '年会校验主持');
  await db.db
    .insert(creditBalances)
    .values({ userId: user.id, balance: 10_000_000 })
    .onConflictDoUpdate({ target: creditBalances.userId, set: { balance: 10_000_000 } });
  const sourceHash = createHash('sha256');
  for (const file of [
    './eval-venue-packets.ts',
    '../src/modules/publishing/preflight.ts',
    '../src/modules/publishing/publication-files.ts',
    '../src/modules/publishing/editorial.ts',
    '../src/modules/publishing/service.ts',
    '../../../packages/shared/src/publishing-venues.ts',
    ...['protocol', 'editor', 'referee', 'chair', 'citation-check'].map(
      (role) => '../prompts/publishing/' + role + '.md',
    ),
  ])
    sourceHash.update(await readFile(new URL(file, import.meta.url)));
  const fingerprint = sourceHash.digest('hex');
  const matrix: MatrixRow[] = [];
  async function worker() {
    for (let c = jobs.shift(); c; c = jobs.shift()) {
      const row: MatrixRow = { venue: c.venue, change: c.change };
      try {
        const baseline = followUp
          ? (JSON.parse(await readFile(join(followUp, c.venue + '.json'), 'utf8')) as {
              fingerprint: string;
              valid?: Reading;
            })
          : undefined;
        row.valid = await inspect(app.ctx, user, chair, c, false, useModel, baseline);
        if (!followUp && c.venue !== 'token-gesture')
          row.flaw = await inspect(app.ctx, user, chair, c, true, useModel);
      } catch (cause) {
        row.error = modelError(cause);
      }
      await persist(join(out, c.venue + '.json'), { fingerprint, ...row });
      matrix.push(row);
      console.log(JSON.stringify(summary(row)));
    }
  }
  try {
    await Promise.all([worker(), worker()]);
    await persist(join(out, 'matrix.json'), {
      fingerprint,
      mode: followUp ? 'author-clarifications' : useModel ? 'model' : 'packet',
      rows: matrix.map(summary),
    });
    if (
      matrix.some(
        (row) =>
          row.error ||
          (useModel
            ? !row.valid?.seatCoverage || !row.valid.exactQuotes || !row.valid.exactCitations
            : row.valid?.outcome !== 'packet-ready'),
      )
    )
      process.exitCode = 1;
  } finally {
    await app.close();
    await db.close();
  }
}
main().catch((cause) => {
  console.error('Venue validation failed', modelError(cause));
  process.exitCode = 1;
});
