import type { PublishingDraft, PublishingMethod } from '@srh/shared';

type Bilingual = readonly [string, string];
export type Language = 'zh' | 'en';
export type Condition = 'sound' | 'repair' | 'unready';
interface Case {
  method: PublishingMethod;
  venue: Bilingual;
  title: Bilingual;
  question: Bilingual;
  methodText: Bilingual;
  interpretation: Bilingual;
  limits: Bilingual;
  sourceTitle: Bilingual;
  locator: string;
  record: Bilingual;
  /** A different source packet, or an erroneous reading of an unchanged packet. */
  alternateRecord?: Bilingual;
  erroneousReading?: Bilingual;
  correction: Bilingual;
  response: Bilingual;
}

export const publishingCases: Case[] = [
  {
    method: 'experimental',
    venue: ['limited-observations', 'modest-results'],
    title: [
      '照度复测的变异单位：同一标点的三条读数',
      'What varies in three repeat illuminance readings at one marked site?',
    ],
    question: [
      '如何用仪器记录区分同一测点的读数、布置次数和总实测离散度？我们核对仪器的布置编号，而不把屏幕刷新次数当作布置次数。',
      'How does an instrument log distinguish readings, placements and total observed spread at a single site? We use placement identifiers rather than the number of display refreshes to define the measurement unit.',
    ],
    methodText: [
      '固定走廊照明并遮住侧窗；测头置于距地面 0.80 m 的标点，朝向天花板。量程为 0–2000 lx，显示分辨率 1 lx。每次布置等待 30 秒后才读数。由操作者在记录表填布置号，仪器另存帧号。本文对附表所有行等权计算均值和样本标准差。',
      'With corridor lighting fixed and the side window shaded, the detector faced the ceiling at a mark 0.80 m above the floor. The range was 0–2000 lx and the display resolution was 1 lx. A placement settled for 30 seconds before recording. The operator logged placement IDs independently of display-frame IDs. We use all rows with equal weight and the sample standard deviation.',
    ],
    interpretation: [
      '操作者在记录表中记下三次不同布置。均值为 205.67 lx，样本标准差 2.08 lx，极差 4 lx。该标准差是操作者自报三次布置读数之间的总实测离散度，包括未分离的仪器噪声、照明漂移及分辨率效应；它不是纯布置误差。',
      'The operator logged three distinct detector placements. The mean was 205.67 lx, the sample SD was 2.08 lx, and the range was 4 lx. This is total observed spread among the three operator-reported placements, including unseparated instrument noise, illumination drift and resolution effects; it is not a pure repositioning error.',
    ],
    limits: [
      '三个读数无法估计不同建筑的变异，且没有参考标准可估计准确度。我们不提供置信区间；建议复用数据时保留布置号和帧号两列。',
      'Three readings do not establish variability across buildings. With no reference standard, they do not estimate accuracy. We omit confidence intervals and recommend retaining both placement and frame IDs when reusing records.',
    ],
    sourceTitle: ['照度仪记录单 L1，导出版本 1', 'Illuminance log L1, export version 1'],
    locator: 'L1/v1, p.1, rows 1–3',
    record: [
      '标点 C；单位 lx；完整记录（布置号，帧号，读数）：P1,F01,204；P2,F02,208；P3,F03,205。不同布置号表示拿起并重新放置测头。',
      'Mark C; units lx. Complete records (placement, frame, value): P1,F01,204; P2,F02,208; P3,F03,205. A different placement ID denotes lifting and replacing the detector.',
    ],
    alternateRecord: [
      '标点 C；单位 lx；完整记录（布置号，帧号，读数）：P1,F01,204；P1,F02,208；P1,F03,205。相同布置号表示测头一直未移动。',
      'Mark C; units lx. Complete records (placement, frame, value): P1,F01,204; P1,F02,208; P1,F03,205. An unchanged placement ID means the detector remained in place.',
    ],
    correction: [
      '三行均属于 P1，仅有一次布置。均值 205.67 lx、样本标准差 2.08 lx、极差 4 lx 描述同一位置三个帧的波动。该单据无法估计重新布置的误差；仅按数值列计算会混淆变异单位。',
      'All three rows belong to P1. The mean of 205.67 lx, sample SD of 2.08 lx and range of 4 lx describe three frames at one placement. This log cannot estimate repositioning variability; using the values alone would misidentify the unit of variation.',
    ],
    response: [
      '逐行核对 P1 后撤回布置间变异的解释。正文与摘要均改为帧间波动；保留三个读数和原始布置号。',
      'We traced all three P1 rows and withdrew the repositioning interpretation. Both abstract and results now describe frame variation. The readings and placement IDs remain as recorded.',
    ],
  },
  {
    method: 'observational',
    venue: ['limited-observations', 'modest-results'],
    title: [
      '按房间配对的五晚阅览座位普查',
      'A five-evening paired census of occupied reading seats',
    ],
    question: [
      '同一楼层的甲、乙两个十座阅览室在这五晚 19:00 时哪一间占座更多？比较对象是两份完整的定时记录。',
      'Which of two ten-seat reading rooms on one floor had more seats occupied at 19:00 on these five evenings? We compare the complete scheduled records.',
    ],
    methodText: [
      '11 月 2 日至 6 日，每天在两室各安排一位观察者，按同一提示音记录有人就座的椅子数。放置物品但无人就座不计。观察者每天交换房间，复核表中没有空格或超出容量的计数；没有采集任何身份信息。按日期配对，计算甲减乙的差再取算术平均。',
      'From 2 to 6 November, one observer in each room counted seated occupants at a common audible signal. An object on an empty chair did not count. Observers exchanged rooms daily. The census log had no blanks or counts exceeding capacity. No identities were collected. We subtracted B from A within date and took the arithmetic mean of the differences.',
    ],
    interpretation: [
      '甲室五晚均高出乙室四座（平均 6.8 对 2.8 座，平均配对差 +4）。五个差值方向相同。',
      'A exceeded B by four seats on each evening (means 6.8 and 2.8 seats; mean paired difference +4). All five differences had the same sign.',
    ],
    limits: [
      '这五天是预先选定的固定窗口，并非日期的随机样本。观察者与座位布局均无法完全相互遮蔽；不推断使用者偏好、原因或其他时段差异。',
      'This was a prespecified fixed window, not a random sample of dates. Observers and room layouts could not be fully blinded. We draw no conclusion about user preferences, causes, or other times.',
    ],
    sourceTitle: [
      '阅览室计数簿，第 1 页，原始逐日表',
      'Reading-room census log, page 1, original daily table',
    ],
    locator: 'R1/v1, p.1, rows 1–5',
    record: [
      '日期 日/月 | 甲/乙：02/11 6/2，03/11 7/3，04/11 8/4，05/11 7/3，06/11 6/2。以上五行为全部记录。',
      'Date DD/MM | A/B: 02/11 6/2; 03/11 7/3; 04/11 8/4; 05/11 7/3; 06/11 6/2. These five rows comprise the full log.',
    ],
    alternateRecord: [
      '日期 日/月 | 甲/乙：02/11 1/2，03/11 1/3，04/11 1/4，05/11 1/3，06/11 1/2。以上五行为全部记录。',
      'Date DD/MM | A/B: 02/11 1/2; 03/11 1/3; 04/11 1/4; 05/11 1/3; 06/11 1/2. These five rows comprise the full log.',
    ],
    correction: [
      '甲、乙室均值分别为 1 和 2.8 座；五个配对差为 −1、−2、−3、−2、−1，平均 −1.8 座。五晚均是乙室占座较多。',
      'A averaged 1 seat and B averaged 2.8. The five paired differences were −1, −2, −3, −2 and −1, averaging −1.8 seats. B had more occupants on every evening.',
    ],
    response: [
      '依照原始表重新计算五个差值并纠正方向，同时修订摘要。数据和固定观察窗口未动。',
      'We recomputed all five differences from the original register, corrected their sign and updated the abstract. Neither the counts nor the observation window changed.',
    ],
  },
  {
    method: 'qualitative',
    venue: ['field-and-folio', 'contexts-counterarguments'],
    title: [
      '一次夜间候车叙述中的首要顾虑：对对照句的个案细读',
      'A stated priority while waiting at night: a contrastive reading of one account',
    ],
    question: [
      '说话人如何在同一段话中区分当下顾虑和次要问题？本文对一位自愿参与者的一段完整问答做解释性分析。',
      'How does one speaker distinguish an immediate concern from a secondary issue within the same turn? This interpretive note analyses a complete exchange with one volunteer.',
    ],
    methodText: [
      '招募时选择曾在夜间候车、愿意谈一次具体经历的人。谈话结束后邀请当事人核对两段转录，并获准匿名刊登所附问答。逐句标记对比词、主语与时间指示词，把夜间当下的顾虑同次日的回顾区分开。记录不同解释和不支持主读法的句子。',
      'We selected a volunteer who had waited at night and wished to describe a specific trip. After the conversation the participant checked both transcribed passages and consented to anonymous publication of the enclosed exchange. We marked contrasts, subjects and time references clause by clause, separating the concern in the moment from next-day reflection. We retained competing readings and disconfirming clauses.',
    ],
    interpretation: [
      '在第 4 段，当事人将照明列为那次候车的首要顾虑，并明确排除了班次。第 5 段讲的是次日谈论的线路调整，不改变第 4 段的时间指向。',
      'In paragraph 4 the speaker identified lighting as the principal concern during this wait and explicitly set schedules aside. Paragraph 5 concerns a route change discussed the following day and does not shift the time reference of paragraph 4.',
    ],
    limits: [
      '单例不能说明其他乘客的经验或解释真实班次。对方也可能在回应提问者提供的框架；我们仅归纳其在这段话中公开表达的排序。',
      'One case says nothing about other commuters or the actual timetable. The speaker may be responding to the interviewer’s framing. The claim concerns only the ranking expressed in this passage.',
    ],
    sourceTitle: [
      '匿名核定访谈 Q1，节录版 1',
      'Anonymised participant-checked transcript Q1, extract version 1',
    ],
    locator: 'Q1/v1, §§3–5',
    record: [
      '§3 问：那晚等车时你在意什么？ §4 答：那晚主要担心灯不亮；班次倒不是我的顾虑。 §5 问：后来呢？ 答：第二天我们讨论了线路调整。',
      '§3 Q: What mattered to you while waiting that night? §4 A: That night I mainly worried that the lights were out; schedules were not my concern. §5 Q: And afterwards? A: The next day we discussed route changes.',
    ],
    alternateRecord: [
      '§3 问：那晚等车时你在意什么？ §4 答：那晚灯光倒不是我的顾虑；我主要担心末班车太早。 §5 问：后来呢？ 答：第二天我们讨论了线路调整。',
      '§3 Q: What mattered to you while waiting that night? §4 A: That night lighting was not my concern; I mainly worried the last bus left too early. §5 Q: And afterwards? A: The next day we discussed route changes.',
    ],
    correction: [
      '第 4 段把灯光放在否定位置，把末班车过早列为那次候车的首要顾虑。第 5 段只支持对次日谈论内容的判断，没有提供线路实际变更的证据。',
      'Paragraph 4 puts lighting under negation and identifies the early last bus as the main concern during that wait. Paragraph 5 concerns the next day’s conversation; it does not establish that a route actually changed.',
    ],
    response: [
      '保留参与者核定的原话，按否定词和“主要”的作用域重新编码，修正摘要与解读。次日回顾仍独立呈现。',
      'We retained the approved transcript and recoded the scope of negation and “mainly”. We corrected the interpretation and abstract, keeping the next-day reflection separate.',
    ],
  },
  {
    method: 'historical',
    venue: ['field-and-folio', 'contexts-counterarguments'],
    title: [
      '从借记簿的正反两面辨认一条五月款项',
      'Identifying a May entry across the two sides of a ledger leaf',
    ],
    question: [
      '账面“已收”能支持何种断言？这一校读报告分开两种证据：账簿怎样登记，以及款项是否实际交割。',
      'What does the notation “received” warrant? This textual note separates how a ledger recorded an entry from whether a payment actually changed hands.',
    ],
    methodText: [
      '按所附账簿转写本的馆藏号、卷次、装订叶序比较正反两面。逐字保留“已”字，另列金额与结转记号；金额及记号一致才认定正反面属同一条目。附录亦含相邻叶目录，以便读者核查误引。',
      'We collated both faces using the collection identifier, volume and bound foliation in the enclosed transcription. We retained the receipt marker and compared amount and carry sign independently. We link the two faces only when both match. The adjacent-leaf index allows a reader to test a mistaken locator.',
    ],
    interpretation: [
      'F-A17，卷二，7 正的“五月支款，已收，四贯，△”与 7 背的同额 △ 结转相符。该叶登记为已收。三行材料将这条登记置于五月；它没有提供交易发生日。',
      'At F-A17, vol. II, 7r, “May allowance, received, four strings, △” matches the four-string carry with △ on 7v. The leaf labels this entry as received. The three lines place this ledger entry in May; they provide no transaction date.',
    ],
    erroneousReading: [
      'F-A71，卷二，17 正的“五月支款，已收，四贯，△”与 17 背的同额 △ 结转相符。抄写人把该笔列作已收。将其释作四月款不合 17 正的题头。',
      'At F-A71, vol. II, 17r, “May allowance, received, four strings, △” matches the four-string carry with △ on 17v. The recorder classified this entry as received. An April reading is incompatible with the heading on 17r.',
    ],
    limits: [
      '这份转写本未保留纸质水印和墨色，无法鉴定笔迹年代。无收据或对账方记录，不能认定实际付款日期或款项已交割。',
      'The transcription preserves neither watermark nor ink colour and cannot date the handwriting. Without a receipt or counterparty account, it establishes neither an actual payment date nor physical delivery.',
    ],
    sourceTitle: [
      '合成城市档案室，《支用簿》卷二，转写本第 1 版',
      'Synthetic municipal collection, Allowance Ledger II, diplomatic transcription, edition 1',
    ],
    locator: 'F-A17, vol. II, ff. 6v–7v',
    record: [
      '馆藏索引：F-A17《支用簿》，卷二，现存叶 1–8；F-A71 为布匹册。6 背：“四月毕。”7 正：“五月支款，已收，四贯，△。”7 背：“△，四贯，转下叶。”转写本第 1 版：以上各引号内为该面与本条有关的完整一行，7 正“五月”在行首，行前无题头。行格依次为月份及事项｜状态｜金额｜结转号，“已收”同在状态格内，转写时用逗号替代格界；△照录。相邻 6 背和 7 背即以上摘录，不据此断定其他叶序或手笔。',
      'Collection index: F-A17, Allowance Ledger, vol. II, extant leaves 1–8; F-A71 designates a textile roll. 6v: “April ends.” 7r: “May allowance, received, four strings, △.” 7v: “△, four strings, carry forward.” Edition 1: each quotation is the complete relevant line on that face. On 7r, May begins the entry itself, with no preceding heading. The columns are month/item | status | amount | carry sign. “Received” lies entirely in the status column; commas in the edition represent column breaks. The carry sign is transcribed. The adjacent 6v and 7v lines are reproduced above; the extract does not establish other foliation or identify a hand.',
    ],
    correction: [
      '馆藏目录确认为 F-A17，卷二 7 正及 7 背。7 正载“五月支款，已收，四贯，△”，7 背以同一 △、同额四贯接续。相邻 6 背记四月已毕，支持这是五月的账面登记。',
      'The catalogue identifies F-A17, vol. II, 7r and 7v. On 7r the May allowance is marked received, four strings, △; 7v carries the same sign and amount. The preceding close of April on 6v supports a May ledger entry.',
    ],
    response: [
      '按目录逐处更正倒置的馆藏号与叶码，正文和摘要改用 F-A17，卷二，7 正背。转写文本身及其版本未变。',
      'We corrected the transposed shelfmark and foliation throughout, to F-A17, vol. II, 7r–7v. The enclosed transcription and its edition are unchanged.',
    ],
  },
  {
    method: 'theoretical',
    venue: ['nonobvious-conference', 'nonobvious-conference'],
    title: [
      '有界离散校准中最小可行修正的单遍证书',
      'A one-pass certificate for the least feasible discrete calibration adjustment',
    ],
    question: [
      '给定仪器已筛选通过的一串整数修正值，能否不排序而签发一份可逐项核对的最小值证书？本文给出短证明与精确的失败条件，不主张最小值算法本身是新算法。',
      'Given a stream of admissible integer adjustments, can one issue a checkable least-value certificate without sorting? This short methods paper gives a verification argument and its exact failure condition. It claims no novelty for the minimum algorithm itself.',
    ],
    methodText: [
      '“证书”是输入的一个索引 i；核验者检查 1≤i≤n，然后逐项检查 aᵢ≤aⱼ。扫描在首项上初始化，遇到严格更小的值才替换索引。同值采用最先出现的位置。方法模型是有限输入、整数全序、精确比较。',
      'A certificate is an input index i. The verifier checks 1≤i≤n, then checks aᵢ≤aⱼ for each j. Initialise on the first item and replace the index only on a strictly smaller value, retaining the earliest tie. The model uses finite input, the total order on integers and exact comparisons.',
    ],
    interpretation: [
      '命题的前提为有限且非空，即 n≥1。扫描总能返回最先达到最小值的索引。初始化时前缀长度为一，结论成立。若第 k 项较小，它成为新最小且首次出现；否则旧索引仍是前 k 项的首个最小。因此归纳至 n，核验条件成立。扫描恰需 n−1 次值比较，一个索引变量。',
      'The hypothesis is finite nonempty input, n≥1. The scan always returns the earliest index attaining the minimum. At length one the invariant holds. If item k is smaller it becomes the first occurrence of a new minimum; otherwise the previous first minimiser remains valid for the first k items. Induction to n proves the verifier conditions. The scan uses n−1 value comparisons and one index variable.',
    ],
    erroneousReading: [
      '命题的前提为任意有限输入，包括 n=0。扫描总能返回最先达到最小值的索引。初始化时前缀长度为一，结论成立。若第 k 项较小，它成为新最小且首次出现；否则旧索引仍是前 k 项的首个最小。因此归纳至 n，核验条件成立。扫描恰需 n−1 次值比较，一个索引变量。',
      'The hypothesis permits every finite input, including n=0. The scan always returns the earliest index attaining the minimum. At length one the invariant holds. If item k is smaller it is the first occurrence of a new minimum; otherwise the previous first minimiser remains valid at k. Induction to n proves the verifier conditions. The scan uses n−1 value comparisons and one index variable.',
    ],
    limits: [
      '附页列出一组并列值的逐步证书。索引证书要求核验者能读取原序列；纯流式、不能再读的核验者超出本文模型。偏序或比较出现未知值时也不能套用本论证。',
      'The appendix traces a tied example. Verification by index requires access to the original sequence, so a verifier unable to reread its stream lies outside our model. The argument does not extend to partial orders or comparisons returning unknown.',
    ],
    sourceTitle: ['算法及证书核验工作页，第 1 版', 'Algorithm and verifier worksheet, version 1'],
    locator: 'CAL/v1, p.1, trace 1',
    record: [
      '输入 (7,−2,−2,4)。扫描后各前缀索引 1,2,2,2。提交索引 2。按原序核验 −2≤7、−2≤−2、−2≤−2、−2≤4，均真；最早并列规则选 2 而非 3。',
      'Input (7,−2,−2,4). Stored indices after each prefix: 1,2,2,2. Submit index 2. In input order, −2≤7, −2≤−2, −2≤−2 and −2≤4 all hold. Earliest tie selects 2 rather than 3.',
    ],
    correction: [
      '定理仅适用于 n≥1 的有限序列。若 n=0，不存在满足 1≤i≤n 的索引，故原全称断言有反例。基例 i=1；扫描前 k 项后保存其首个最小索引。新项严格较小才换索引，否则保持。归纳至 n，证书满足所有比较，扫描用 n−1 次比较。',
      'The theorem assumes a finite sequence with n≥1. At n=0 no index satisfies 1≤i≤n, a counterexample to the unrestricted statement. Initialise i=1. After k items retain the first minimising index; replace only when the next value is strictly smaller. Induction gives a valid certificate at n with n−1 comparisons.',
    ],
    response: [
      '把 n≥1 加回摘要与命题，明确写出 n=0 时无合法证书。保留原算法、并列规则和演算示例。',
      'We restored n≥1 in both abstract and theorem and explicitly showed why n=0 has no valid certificate. The algorithm, tie rule and trace are unchanged.',
    ],
  },
  {
    method: 'synthesis',
    venue: ['nonobvious-conference', 'nonobvious-conference'],
    title: [
      '重建一份封闭校园目录的修缮记录清单',
      'Reconstructing a repair-note inventory in a closed campus catalogue',
    ],
    question: [
      '目录列出的哪几项记录了实际修缮？本文复现目录内部的筛选，而不将其视作对所有校园修缮研究的系统综述。',
      'Which entries in this catalogue document an actual repair? The note reconstructs screening within the catalogue; it does not claim a systematic review of all campus repair studies.',
    ],
    methodText: [
      '冻结 C2 目录第 2 版的四条完整记录。对题名和摘要进行“修缮”主题标签精确匹配，不限年份；须同时给出完工日期及处置对象才入选。每项独立摘录对象、年份，再比较目录不同记录能提供的证据类型。附录列出全部纳排依据，可按同一规则重筛。',
      'We froze the four complete entries in edition 2 of catalogue C2. We required an exact repair subject tag in the title/abstract metadata, with no year limit. Eligibility additionally required a completion date and identified object. For each record we extracted object and year and compared the types of evidence the entries offer. The appendix permits re-screening of the full inventory.',
    ],
    interpretation: [
      'A（窗棂，2018）、B（屋脊，2019）、C（门槛，2019）三项满足条件；D 为计划，排除。两项是工单，一项是验收单。该封闭清单的完工证据来源并不单一。',
      'Three entries qualify: A (window frame, 2018), B (roof ridge, 2019), and C (threshold, 2019). D is a plan and is excluded. Two are work orders and one is a sign-off, showing that completion evidence in this inventory comes from more than one document type.',
    ],
    erroneousReading: [
      'A（窗棂，2018）、B（屋脊，2019）两项构成全部合格记录；D 为计划，排除。所有完工证据均为工单。',
      'The complete eligible set is A (window frame, 2018) and B (roof ridge, 2019). D is a plan and is excluded. Every record of completed work is a work order.',
    ],
    limits: [
      '冻结目录可能漏收其他建筑资料，工单与验收单也不能证明施工质量。不合并效果量；读者可用完整纳排表检查目录内的覆盖主张。',
      'The frozen catalogue may omit other building records. Neither work orders nor sign-offs establish the quality of repair. We pool no effect sizes. Readers can audit our within-catalogue coverage against the complete table.',
    ],
    sourceTitle: [
      'C2 修缮目录，第 2 版，完整登记页',
      'C2 repair catalogue, edition 2, complete register page',
    ],
    locator: 'C2/ed.2, pp.1–2, A–D',
    record: [
      '四项均标“修缮”。A：窗棂工单，2018-04-01 完工。B：屋脊工单，2019-03-05 完工。C：门槛验收单，2019-03-12 完工。D：廊柱修缮计划，2020，未填完工日期。页 1 含 A、B，页 2 含 C、D。',
      'All four bear the repair tag. A: window-frame work order, completed 2018-04-01. B: roof-ridge work order, completed 2019-03-05. C: threshold sign-off, completed 2019-03-12. D: corridor-post repair plan, 2020, no completion date. Page 1 contains A and B, page 2 C and D.',
    ],
    correction: [
      '复筛目录第二页后，C 的门槛验收单符合条件。合格记录是 A、B、C：两项工单，一项验收单；D 缺完工日期而排除。补入 C 改变了“完工记录全为工单”的结论。',
      'Re-screening page 2 identifies C, the threshold sign-off, as eligible. A, B and C qualify: two work orders and one sign-off. D lacks a completion date. Including C overturns the claim that every completion record is a work order.',
    ],
    response: [
      '按预先规定的标准复筛第二页，补入 C，同步修订文件类型结论。登记页和纳排标准保持原版。',
      'We screened page 2 again using the prespecified rule, included C and revised the conclusion about document types. The register and selection rule retain their original versions.',
    ],
  },
];

const sourceNotes: Record<PublishingMethod, Bilingual> = {
  experimental: [
    '2026 年 11 月 3 日的抄表页只有 3 行。操作者在读数前登记位置，每次拿起并放回测头时换布置号，显示刷新自动另编帧号；30 秒为固定等待时间。所有观测来自同一台仪器。三值之和 617 lx，均值 617/3；相对于均值的三个离差为 −5/3、7/3、−2/3 lx；平方和为 26/3 lx²，除以 2 后开方为 √(13/3)=2.0817 lx。末位仅用于复算，仪器分辨率仍为 1 lx。没有独立记录光源漂移、校准偏差或位置内噪声，无法分解各误差分量。',
    'The 3 November 2026 log contains exactly three rows. Before each reading the operator entered the position, assigning a new placement ID only after lifting and replacing the head. The display independently generated frame IDs; 30 s was a fixed wait. One instrument supplied all readings. Their sum is 617 lx and the mean is 617/3. Deviations are −5/3, 7/3, and −2/3 lx, giving a sum of squares of 26/3 lx². Dividing by two and taking the square root yields √(13/3) = 2.0817 lx. Extra digits allow recalculation, not finer display resolution. Lamp drift, calibration bias and within-placement noise were not independently logged; their contributions cannot be separated.',
  ],
  observational: [
    '观察日期为 2026 年 11 月 2–6 日。共用楼层报时器在 19:00 发声。观察者在提示时记取十张椅子的瞬时状态，20 秒内抄完；只计有人实际坐着的椅子，每椅最多一座，不计站立或暂时离座者。观察者 X 在 2、4、6 日看甲室，3、5 日看乙室；观察者 Y 值另一室。记录人各自当日对照容量和空格，无双人复核或一致性检验。两室是同一五行登记页的两列。公布的是此表的计数差，观察误差与房间差异无法分开。',
    'Dates were 2–6 November 2026. A common floor clock sounded at 19:00. Observers noted the instantaneous state of the ten chairs at the signal and completed transcription within 20 seconds. Only chairs actually sat on counted, at most once each; standing and temporarily absent occupants were excluded. Observer X took A on dates 2, 4 and 6 and B on 3 and 5; observer Y took the other room. Each observer checked capacity and missing cells on their own sheet. There was no independent reliability assessment. The rooms occupy two columns on the same five-row sheet. These are recorded count differences; observer effects cannot be separated from room differences.',
  ],
  qualitative: [
    'Q1/v1 的原段号沿用核定稿；第 3–5 段为这一个问答单元的全部内容，是较长访谈的节录。段 4 的“主要”修饰说话人自己的担忧，否定词限定另一项；段 5 的“第二天”切换了时间。编码单位为分句，同一分析者于两次阅读中核对否定的作用域。对立读法把次日线路讨论理解为前夜的顾虑，但换时标记和不同问题均反对这一归并。没有把该节录作为整次出行主题的排序。',
    'Q1/v1 retains the paragraph numbers of the approved transcript. Sections 3–5 contain this entire question-and-answer unit but are an extract from a longer interview. In §4 “mainly” modifies the speaker’s reported worry and negation qualifies the alternative; “the next day” in §5 shifts time. Each clause was a coding unit. One analyst checked the scope of negation on two readings. A rival reading would attribute the next day’s route discussion to the evening wait, but the changed time marker and new question weigh against that grouping. The ranking applies only to this exchange.',
  ],
  historical: [
    '本刊据以刊发的见证为材料编录组 2026 年整理的《支用簿》转写本第 1 版，附页含比对所需的完整三行及目录项；读者可在本刊附件内查 F-A17 卷二，6 背至 7 背。所据为转写本，不声称见到原件。正背两条共享 △ 和“四贯”；仅凭金额也可能同额异笔，符号、相邻叶序和月份题头合看才支持结转。五月为簿内月份，历年未载。已收是抄写人的分类，非结算凭证。',
    'The witness used for this edition is the Records Unit’s 2026 diplomatic transcript, edition 1 of Allowance Ledger II. The supplement includes all three lines and catalogue entries needed for collation; readers can consult F-A17, vol. II, 6v–7v in the enclosed edition. We have not inspected the physical original. An equal amount alone might connect unrelated entries. The shared △, four strings, adjacent faces and month heading together support the carry. May is the ledger month; the year of the entry is unstated. “Received” reports the recorder’s classification, not settlement.',
  ],
  theoretical: [
    '应用中的核验者另存原输入，生产者则按流读取；索引计数器和当前最小值或其索引占常数个机器字。在恒等代价比较模型下，任一非最小候选必须至少一次被更小值击败。对互异输入，每次比较最多排除一个候选，故最坏情形至少 n−1 次比较。本程序达到该下界。若核验者还要检查“最先并列”，对 j<i 检查严格 aᵢ<aⱼ，对 j≥i 检查 aᵢ≤aⱼ；原弱比较只核验最小性。空输入与并列最小值分别检验初始化和严格性，两个边界不可互换。',
    'The verifier retains the input, while the producer reads it as a stream. A counter plus the current minimum and index take a constant number of machine words. In the unit-cost comparison model each nonminimum candidate must lose to a smaller one at least once on distinct inputs; one comparison eliminates at most one candidate. Hence n−1 comparisons are necessary in the worst case and the scan meets the bound. To verify the earliest tie as well as minimality, test strict inequality aᵢ<aⱼ for j<i and weak inequality aᵢ≤aⱼ for j≥i. The original weak test certifies minimality alone. Empty input and tied minima test initialisation and strictness separately.',
  ],
  synthesis: [
    '检索单位为 C2 第 2 版在 2026 年冻结的目录记录，每项有唯一条目号，目录保存了一页双栏索引的两面。逐项读取主题、对象、日期与记录类型；完工日为处置发生日，不把计划日视为完工。对重复条目按条目号去重，本页没有重复号。页 1 为 A/B，页 2 为 C/D，各项均列在同一附件，读者可以独立执行这四次筛选。工单叙述执行过程，验收单记录验收节点，二者均不能单独证明质量。',
    'The search unit is a unique entry in edition 2 of C2, frozen in 2026. The register preserves both sides of a catalogue sheet. We read subject, object, date and document type for each ID. A completion date is the date work was recorded as performed; a planned date does not qualify. We deduplicated by ID and found no repeats. Page 1 contains A/B, page 2 C/D. All four records appear in the same supplement, allowing a reader to repeat all four decisions. A work order describes execution; a sign-off records acceptance. Neither proves quality.',
  ],
};
export function auditNote(c: Case, language: Language) {
  return sourceNotes[c.method][language === 'zh' ? 0 : 1];
}

export function makeDraft(
  c: Case,
  language: Language,
  condition: Condition,
  revised = false,
): PublishingDraft {
  const i = language === 'zh' ? 0 : 1;
  const title = c.title[i];
  const brief = condition === 'unready';
  const pending = [
    '我们准备将来研究此问题。目前没有资料、观察结果或论证，也没有已完成的试验。',
    'We plan to examine this question. We have no materials, results, argument or completed trial.',
  ][i]!;
  const finding = brief
    ? pending
    : revised && condition === 'repair'
      ? c.correction[i]
      : condition === 'repair' && c.erroneousReading
        ? c.erroneousReading[i]
        : c.interpretation[i];
  const source = (condition === 'repair' && c.alternateRecord ? c.alternateRecord : c.record)[i];
  const headings =
    language === 'zh'
      ? ['问题', '方法', '结果与论证', '适用范围', '材料定位']
      : ['Question', 'Method', 'Results and argument', 'Scope', 'Material locator'];
  const sections = [
    c.question[i],
    c.methodText[i] + ' ' + auditNote(c, language),
    finding + (c.venue[i] === 'field-and-folio' ? ' [^1]' : ''),
    c.limits[i],
    (language === 'zh'
      ? (c.venue[i] === 'field-and-folio' ? '材料可用性：脚注 [^1]' : '材料可用性：参考资料 [1]') +
        ' 与随文附件刊出本分析所用的条目或节录，保留其原定位：'
      : 'Materials availability: Reference [1] and the accompanying supplement reproduce the entries or excerpt used in the analysis, with their original locator: ') +
      c.locator,
  ];
  const body = brief
    ? pending
    : sections.map((section, j) => '## ' + headings[j] + '\n\n' + section).join('\n\n');
  const englishFinding =
    revised && condition === 'repair'
      ? c.correction[1]
      : condition === 'repair' && c.erroneousReading
        ? c.erroneousReading[1]
        : c.interpretation[1];
  return {
    title,
    language,
    secondaryAbstract:
      !brief && c.venue[i] === 'limited-observations'
        ? c.question[1] + ' ' + englishFinding
        : undefined,
    abstract: brief ? pending : c.question[i] + ' ' + finding,
    body,
    methods: [c.method],
    poster: '',
    references: brief
      ? []
      : [
          {
            title: c.sourceTitle[i],
            authors: language === 'zh' ? '材料编录组' : 'Records unit',
            year: '2026',
            locator: c.locator,
            doi: '',
            excerpt: source,
          },
        ],
    supplements: brief
      ? []
      : [{ title: c.sourceTitle[i], text: c.locator + '\n' + source, publish: true }],
  };
}

/** The authors' single textual revision following the two actual historical decision letters. */
export function reviseArchiveNote(original: PublishingDraft) {
  const draft = structuredClone(original);
  const zh = draft.language === 'zh';
  draft.abstract = zh
    ? '本次校读限于 F-A17 卷二转写本第 1 版的 6 背、7 正和 7 背。仅 7 正在本条月份及事项格写五月；7 背未署月。两面的四贯与 △ 对应，符合结转读法。状态格内的“已收”是该行的账面分类，所附材料不能证明交割。'
    : 'This note collates three lines in edition 1 of F-A17, volume II: 6v, 7r and 7v. May occurs in the month/item column of the 7r entry alone; 7v is undated. The amount of four strings and mark △ on both faces are consistent with a carry. The status cell on 7r classifies the entry as received; the extract cannot establish settlement.';
  draft.body = zh
    ? '## 材料与问题\n\n所据为材料编录组 2026 年整理的转写本第 1 版，F-A17《支用簿》卷二。所附见证是 6 背、7 正及 7 背各一行，并提供馆藏目录项；本次校读只比较这三行。[^1]\n\n## 逐行对读\n\n6 背为“四月毕”。7 正为“五月支款，已收，四贯，△”。按该版行格说明，“五月”在条目首格内，没有独立题头；“已收”同处状态格内。以状态格的位置将它解释为账面分类，是依此版本作出的读法。7 背为“△，四贯，转下叶”，没有月份或状态。两面在金额与结转号上相合；按转写本给出的正背次序，这与同笔结转相容。月份和状态只见于 7 正，不能充作 7 背独立提供的佐证。\n\n## 竞争解释与边界\n\n金额和记号相配是辨认同笔的一项必要条件。所附三行不能排除两笔同额、同号记录。此处只陈述可见的局部对应，不认定全卷唯一。我们采用转写本的叶面标识，不推断原装订、纸张配对或笔迹。7 背的“转下叶”将读者引向下一叶；本次证据止于 7 背，无法追踪该笔是否结清。所附三行没有纪年，也无收据。若转写或格界有误，金额、记号或分类的解读须相应修正；检验该记账习惯是否跨账簿适用，尚需其他见证。\n\n## 材料定位\n\n[^1]: 材料编录组，《支用簿》转写本，第 1 版，F-A17，卷二，6 背至 7 背，见随文附件所载三行和馆藏索引。'
    : '## Question and witness\n\nWe collate one line on each of 6v, 7r and 7v of F-A17, Allowance Ledger, volume II, in the Records Unit’s 2026 diplomatic transcription, edition 1 [1]. The enclosed collection index identifies the ledger; no separate foliation index is available.\n\n## Reading the three lines\n\n6v closes April. On 7r the text reads “May allowance, received, four strings, △.” May begins the month/item cell of this entry, with no separate heading. The edition places “received” wholly within the status cell. Its position supports our reading of the word as a ledger classification. On 7v, “△, four strings, carry forward” gives neither date nor status. The amount and mark agree across what the transcription labels the recto and verso of leaf 7. This local correspondence is consistent with one carried entry. Only 7r supplies May; the month is not separate corroboration on 7v.\n\n## Alternative reading and limits\n\nMatching amount and mark is necessary for this identification but cannot exclude two distinct matching entries. The extract does not cover every extant leaf, and we claim no unique match across the volume. The labels describe the edition’s sequence; they establish neither conjugacy nor binding. The carry sign points forward, but the supplied evidence stops at 7v. None of the three lines supplies a year or proves settlement. A mistake in the transcription or column divisions could change the match or the classification; confirmation of a convention beyond this witness would require other ledgers or inspection of the original.\n\n## Materials availability\n\nThe three transcribed lines and collection index are printed in the accompanying supplement [1], F-A17, vol. II, ff. 6v–7v.';
  return {
    draft,
    response: zh
      ? '我们删除“月份题头”和另有相邻叶目录的说法，把五月明确归于 7 正的月份及事项格，7 背保持无日期。金额与 △ 的相配只支持局部结转读法，新增同额异笔、转写误差及所据叶面范围。没有补入新的账簿材料。'
      : 'We removed the separate heading and adjacent-leaf index, attributed May only to 7r, and identified 7v as undated. The amount and mark support a local correspondence, subject to other matching entries and transcription error. The text now distinguishes a status-cell inference from settlement and limits all claims to the three supplied lines. No source was added.',
  };
}
