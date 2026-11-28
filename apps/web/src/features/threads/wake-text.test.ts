import { describe, expect, it } from 'vitest';
import type { AgentStep } from '@srh/shared';
import { isInternalStep, plainText, unescapeXml, wakeLines, wakeSummary } from './wake-text';

/** 和服务端 renderMessage 拼出来的一样（apps/server/src/agents/runtime/wake.ts） */
const MESSAGE =
  '<message from="human" trust="principal" id="msg_01M8XYZ" author="LEE KA HO" author-id="usr_1" ' +
  'sent-at="2026-11-27T10:00:00+08:00" where="timeline">你能看到我租用的云主机吗</message>';

const NUDGE =
  '<system-note>工具之外写的文字没有人能看到。这一轮还没有对外可见的工具调用：请用 reply / post_message / update_status / react / no_reply_needed 之一结束本轮。</system-note>';

const note = (over: Partial<AgentStep>): AgentStep => ({
  id: 'st_1',
  sessionId: 'agt_1',
  turnId: 't1',
  index: 0,
  kind: 'note',
  name: null,
  content: '',
  data: {},
  createdAt: '2026-11-27T02:00:00Z',
  ...over,
});

describe('wakeSummary', () => {
  it('成员消息只留正文，不露出 <message> 头和属性', () => {
    const text = `<wake reason="mention" current-time="2026-11-27T10:00:01+08:00">\n${MESSAGE}\n</wake>`;
    const out = wakeSummary(text);
    expect(out).toBe('你能看到我租用的云主机吗');
    expect(out).not.toMatch(/<|trust=|msg_01M8|author=/u);
  });

  it('优先用服务端记好的 summary，非消息项照样翻成人话', () => {
    const text =
      `<wake reason="mention" current-time="x">\n${MESSAGE}\n` +
      '<subagent-finished id="sub_1" name="lit-a" status="done" tool-calls="3" trust="relay"><task>t</task>' +
      '<result>r</result><system-note>内部说明</system-note></subagent-finished>\n</wake>';
    expect(wakeSummary(text, { summary: '你能看到\n我租用的云主机吗' })).toBe(
      '你能看到 我租用的云主机吗；子 agent lit-a 交回了结论',
    );
  });

  it('子 agent 交回时不露出信封标签', () => {
    const text =
      '<wake reason="subagent" current-time="x"><subagent-finished id="sub_1" name="lit-a" status="done" tool-calls="3" trust="relay"><task>t</task></subagent-finished></wake>';
    expect(wakeSummary(text)).toBe('子 agent lit-a 交回了结论');
  });

  it('内部块（system-note、指令展开、附件清单、线程状态）都不出现，转义还原', () => {
    const text =
      '<wake reason="mention" current-time="x">\n' +
      '<message from="human" trust="principal" id="msg_2" author="A" where="thread" thread="thr_1">' +
      'a &lt;b&gt; &amp; c\n<attachments>\n- x.png（image/png，3 KB，id=fil_1，路径 a/x.png）图片：用 view_image 查看\n</attachments></message>\n' +
      '<command-expansion for="msg_2">\n技能全文\n</command-expansion>\n' +
      '<system-note>服务刚才重启</system-note>\n</wake>\n' +
      '<thread-state minutes-since-member="0" replies-since-member="0" />';
    const out = wakeSummary(text);
    expect(out).toBe('a <b> & c（1 个附件）');
    expect(out).not.toMatch(/技能全文|重启|view_image|thread-state/u);
  });

  it('协调者转交：显示被引用的原话', () => {
    const text =
      '<wake reason="relay" current-time="x">\n<message from="system" trust="relay" role="initiator">' +
      '<coordinator-relay reason="spawn"><cited id="msg_3" author="user" name="B" at="x" where="timeline">帮我查文献</cited>' +
      '<note>按这个做</note></coordinator-relay></message>\n</wake>';
    expect(wakeSummary(text)).toBe('帮我查文献');
  });

  it('被截断、没有闭合标签时也不漏标签和截断说明', () => {
    const text =
      '<wake reason="mention" current-time="x">\n<message from="human" trust="principal" id="msg_4" author="C">很长的一段' +
      '\n…（本次唤醒内容超出预算，已截断；需要时用 read_thread / read_message 读原文）';
    expect(wakeSummary(text)).toBe('很长的一段');
  });

  it('只有内部提示时按原因给一句兜底', () => {
    expect(
      wakeSummary(
        '<wake reason="resume" current-time="x">\n<system-note>服务刚才重启…</system-note>\n</wake>',
      ),
    ).toBe('服务重启后接着做');
    expect(
      wakeSummary(
        '<wake reason="mention" current-time="x">\n<system-note>某某加入了项目</system-note>\n</wake>',
      ),
    ).toBe('平台通知');
  });

  it('其他唤醒项各给一句人话', () => {
    const lines = wakeLines(
      '<wake reason="continue" current-time="x">\n' +
        '<continue by="张三">成员让你从上次停下的地方继续。</continue>\n' +
        '<thread-delivered thread="thr_1" title="文献综述" state="completed">这条线程刚交付了结果</thread-delivered>\n' +
        '<routine id="rtn_1" title="周报"><system-note>x</system-note><stored-prompt>写周报</stored-prompt></routine>\n</wake>',
    );
    expect(lines).toEqual(['张三 让它接着做', '线程「文献综述」交付了结果', '定时任务「周报」']);
  });
});

describe('isInternalStep', () => {
  it('运行时提醒（nudge / goal_reminder / data.internal）不给人看', () => {
    expect(isInternalStep(note({ name: 'nudge', content: NUDGE }))).toBe(true);
    expect(
      isInternalStep(note({ name: 'goal_reminder', content: '<system-note>提醒</system-note>' })),
    ).toBe(true);
    expect(isInternalStep(note({ name: 'x', data: { internal: true } }))).toBe(true);
    // 没有名字的旧记录：整段是 system-note
    expect(isInternalStep(note({ content: NUDGE }))).toBe(true);
  });

  it('唤醒、出错、步数用完等照常显示', () => {
    expect(isInternalStep(note({ name: 'wake', content: `<wake>${MESSAGE}</wake>` }))).toBe(false);
    expect(isInternalStep(note({ name: 'error', content: '出错：超时' }))).toBe(false);
    expect(isInternalStep(note({ name: 'round_limit', content: '本轮用满了 24 步' }))).toBe(false);
    expect(isInternalStep({ ...note({ content: NUDGE }), kind: 'text' })).toBe(false);
  });
});

describe('plainText / unescapeXml', () => {
  it('&amp;lt; 只还原一层', () => {
    expect(unescapeXml('&amp;lt;')).toBe('&lt;');
    expect(plainText('<x a="1">p&quot;q</x>')).toBe('p"q');
  });
});
