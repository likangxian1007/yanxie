import { describe, expect, it } from 'vitest';
import { slideTopBlocks, type SlideAnim } from '@srh/shared';
import type { PmNode } from './model/richtext';
import {
  planMorphNames,
  paraRanges,
  transformSlideXml,
  type MotionObject,
  type MotionSlide,
} from './pptxMotion';

// ---------------------------------------------------------------- 手写的 pptxgenjs 风格 slide XML

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

const SOLID_BG =
  '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:bgPr></p:bg>';

function slideXml(body: string, bg = SOLID_BG): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<p:sld ${NS}><p:cSld name="Slide 1">${bg}<p:spTree>` +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    `${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  );
}

function para(text: string, lvl = 0): string {
  return (
    `<a:p><a:pPr${lvl ? ` lvl="${lvl}"` : ''} indent="0" marL="0"><a:buNone/></a:pPr>` +
    (text ? `<a:r><a:rPr lang="en-US" dirty="0"/><a:t>${text}</a:t></a:r>` : '') +
    '<a:endParaRPr lang="en-US" dirty="0"/></a:p>'
  );
}

function sp(id: number, name: string, paras: string[]): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"></p:cNvPr><p:cNvSpPr/><p:nvPr></p:nvPr></p:nvSpPr>` +
    '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst></a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill>' +
    '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr>' +
    `<p:txBody><a:bodyPr wrap="square" rtlCol="0" anchor="ctr"></a:bodyPr><a:lstStyle/>${paras.join('')}</p:txBody></p:sp>`
  );
}

/** pptxgenjs 的表格 id = 表格序号 × 页码 + 1，会和形状撞号 */
function table(id: number): string {
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table 0"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    '<p:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></p:xfrm>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>' +
    '<a:tblGrid><a:gridCol w="914400"/></a:tblGrid><a:tr h="0"><a:tc><a:txBody><a:bodyPr/><a:lstStyle/>' +
    `${para('x')}</a:txBody><a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  );
}

const obj = (id: string, extra: Partial<MotionObject> = {}): MotionObject => ({
  id,
  type: 'text',
  ...extra,
});

function slide(objects: MotionObject[], extra: Partial<MotionSlide> = {}): MotionSlide {
  return { transition: null, anims: [], bg: null, objects, ...extra };
}

function anim(el: string, extra: Partial<SlideAnim> = {}): SlideAnim {
  return {
    id: `a-${el}`,
    el,
    kind: 'in',
    effect: 'fade',
    trigger: 'click',
    dur: 0.5,
    delay: 0,
    ...extra,
  };
}

function wellFormed(xml: string): void {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror').length).toBe(0);
}

const cTnIds = (xml: string) => [...xml.matchAll(/<p:cTn id="(\d+)"/gu)].map((m) => Number(m[1]));
const cNvPrIds = (xml: string) =>
  [...xml.matchAll(/<p:cNvPr id="(\d+)"/gu)].map((m) => Number(m[1]));

// ---------------------------------------------------------------- 测试

describe('pptxMotion：切换', () => {
  it('淡入插在 clrMapOvr 之后，带 p14:dur 和兼容的 Fallback', () => {
    const xml = transformSlideXml(
      slideXml(sp(2, 'Title', [para('标题')])),
      slide([obj('t1')], { transition: { type: 'fade', dur: 0.5 } }),
    );
    wellFormed(xml);
    const clr = xml.indexOf('</p:clrMapOvr>');
    const ac = xml.indexOf('<mc:AlternateContent');
    expect(clr).toBeGreaterThan(0);
    expect(ac).toBe(clr + '</p:clrMapOvr>'.length);
    expect(xml).toContain(
      'Requires="p14"><p:transition spd="fast" p14:dur="500"><p:fade/></p:transition>',
    );
    expect(xml).toContain(
      '<mc:Fallback><p:transition spd="fast"><p:fade/></p:transition></mc:Fallback>',
    );
    expect(xml.endsWith('</mc:AlternateContent></p:sld>')).toBe(true);
  });

  it('推入的方向与 OOXML 一致（up → u），翻转用 p14:flip 并回退为淡入', () => {
    const push = transformSlideXml(
      slideXml(''),
      slide([], { transition: { type: 'push', dur: 1, dir: 'up' } }),
    );
    expect(push).toContain(
      '<p:transition spd="slow" p14:dur="1000"><p:push dir="u"/></p:transition>',
    );
    const flip = transformSlideXml(
      slideXml(''),
      slide([], { transition: { type: 'flip', dur: 0.8, dir: 'right' } }),
    );
    wellFormed(flip);
    expect(flip).toContain('<p14:flip dir="r"/>');
    expect(flip).toContain('<mc:Fallback><p:transition spd="med"><p:fade/></p:transition>');
  });

  it('顶层对象的 cNvPr id 重新编号，不再撞号', () => {
    const xml = transformSlideXml(
      slideXml(sp(2, 'A', [para('a')]) + sp(3, 'B', [para('b')]) + table(3)),
      slide([obj('a'), obj('b'), obj('tb', { type: 'table' })]),
    );
    expect(cNvPrIds(xml)).toEqual([1, 2, 3, 4]);
  });
});

describe('pptxMotion：平滑', () => {
  it('前后两页配上的元素同名 !!m<k>，连续平滑沿用同一个名字', () => {
    const names = planMorphNames([
      {
        morph: false,
        elements: [{ id: 'x', name: '标题', type: 'text', text: '视觉Transformer' }],
      },
      {
        morph: true,
        elements: [{ id: 'y', name: '新标题', type: 'text', text: '视觉Transformer' }],
      },
      {
        morph: true,
        elements: [{ id: 'z', name: 'Text 0', type: 'text', text: '视觉Transformer' }],
      },
    ]);
    expect(names[0]!.get('x')).toBe('!!m0');
    expect(names[1]!.get('y')).toBe('!!m0');
    expect(names[2]!.get('z')).toBe('!!m0');

    const xml = transformSlideXml(
      slideXml(sp(2, '新标题', [para('视觉 Transformer')]) + sp(3, '其他', [para('x')])),
      slide([obj('y', { rename: names[1]!.get('y')! }), obj('o')], {
        transition: { type: 'morph', dur: 1 },
      }),
    );
    wellFormed(xml);
    expect(xml).toContain('<p:cNvPr id="2" name="!!m0">');
    expect(xml).toContain('name="其他"');
    expect(xml).toContain(
      'Requires="p159"><p:transition spd="slow" p14:dur="1000"><p159:morph option="byObject"/>',
    );
    expect(xml).toContain(
      'xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main"',
    );
  });
});

describe('pptxMotion：动画', () => {
  it('单击淡入：mainSeq 里一个单击步骤，先设可见再淡入，cTn id 依次递增', () => {
    const xml = transformSlideXml(
      slideXml(sp(5, 'A', [para('a')]) + sp(9, 'B', [para('b')])),
      slide([obj('a'), obj('b')], { anims: [anim('b')] }),
    );
    wellFormed(xml);
    // 动画在切换之后、紧跟 clrMapOvr（这一页没有切换）
    expect(xml.indexOf('<p:timing>')).toBe(xml.indexOf('</p:clrMapOvr>') + '</p:clrMapOvr>'.length);
    expect(xml).toContain('nodeType="tmRoot"');
    expect(xml).toContain('<p:cTn id="2" dur="indefinite" nodeType="mainSeq">');
    expect(xml).toContain(
      '<p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>',
    );
    expect(xml).not.toContain('evt="onBegin"');
    expect(xml).toContain(
      'presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect"',
    );
    // B 重排后是 3 号
    expect(xml).toContain('<p:spTgt spid="3"/>');
    expect(xml).toContain(
      '<p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/>',
    );
    expect(xml).toContain(
      '<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="7" dur="500"/>',
    );
    expect(xml).toContain('<p:bldLst><p:bldP spid="3" grpId="0" animBg="1"/></p:bldLst>');
    const ids = cTnIds(xml);
    expect(ids).toEqual(ids.map((_, i) => i + 1));
  });

  it('第一个动画不是单击时进入页面自动播放；之后的动画分组并带开始时间', () => {
    const xml = transformSlideXml(
      slideXml(sp(2, 'A', [para('a')]) + sp(3, 'B', [para('b')])),
      slide([obj('a'), obj('b')], {
        anims: [
          anim('a', { trigger: 'with', effect: 'fly', dir: 'left', dur: 0.6 }),
          anim('b', { trigger: 'after', kind: 'out', effect: 'fade', delay: 0.2 }),
        ],
      }),
    );
    wellFormed(xml);
    expect(xml).toContain(
      '<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>',
    );
    expect(xml).toContain(
      'presetID="2" presetClass="entr" presetSubtype="2" fill="hold" grpId="0" nodeType="withEffect"',
    );
    expect(xml).toContain('<p:strVal val="1+#ppt_w/2"/>');
    // 「之后」的组从 0.6 秒开始，自身延迟 0.2 秒；退出最后隐藏
    expect(xml).toContain(
      '<p:cTn id="9" fill="hold"><p:stCondLst><p:cond delay="600"/></p:stCondLst>',
    );
    expect(xml).toContain(
      'presetClass="exit" presetSubtype="0" fill="hold" grpId="0" nodeType="afterEffect"><p:stCondLst><p:cond delay="200"/>',
    );
    expect(xml).toContain(
      '<p:cond delay="499"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="3"/></p:tgtEl>',
    );
    expect(xml).toContain('<p:strVal val="hidden"/>');
    const ids = cTnIds(xml);
    expect(ids).toEqual(ids.map((_, i) => i + 1));
  });

  it('按段落：每段一次单击，嵌套列表项跟着父项，空段落跳过，bldP build="p"', () => {
    const body = sp(2, 'Body', [para('A'), para('B'), para('B1', 1), para(''), para('C')]);
    const xml = transformSlideXml(
      slideXml(body),
      slide([obj('body')], {
        anims: [
          anim('body', { by: 'para' }),
          anim('body', { id: 'e', kind: 'emph', effect: 'pulse' }),
        ],
      }),
    );
    wellFormed(xml);
    expect(xml.match(/<p:cond delay="indefinite"\/>/gu)).toHaveLength(4);
    expect(xml).toContain('<p:spTgt spid="2"><p:txEl><p:pRg st="0" end="0"/></p:txEl></p:spTgt>');
    expect(xml).toContain('<p:pRg st="1" end="2"/>');
    expect(xml).toContain('<p:pRg st="4" end="4"/>');
    expect(xml).not.toContain('<p:pRg st="3"');
    // 段落动画 grpId 0，同一元素的强调 grpId 1，各一条 bldP
    expect(xml).toContain(
      '<p:bldLst><p:bldP spid="2" grpId="0" build="p"/><p:bldP spid="2" grpId="1" animBg="1"/></p:bldLst>',
    );
    expect(xml).toContain(
      'presetID="6" presetClass="emph" presetSubtype="0" fill="hold" grpId="1"',
    );
    expect(xml).toContain('autoRev="1"');
  });

  it('文档给出的段落范围优先（与 slideTopBlocks 计数一致）', () => {
    const p = (text: string): PmNode => ({
      type: 'paragraph',
      content: text ? [{ type: 'text', text }] : [],
    });
    const li = (...content: PmNode[]): PmNode => ({ type: 'listItem', content });
    const doc: PmNode = {
      type: 'doc',
      content: [
        p('A'),
        {
          type: 'bulletList',
          content: [li(p('B'), { type: 'bulletList', content: [li(p('B1'))] }), li(p('C'))],
        },
        p(''),
        p('D'),
      ],
    };
    const ranges = paraRanges(doc);
    expect(ranges).toEqual([
      [0, 0],
      [1, 2],
      [3, 3],
      [5, 5],
    ]);
    expect(ranges).toHaveLength(slideTopBlocks(doc));
    expect(paraRanges({ type: 'doc', content: [{ type: 'heading', content: [] }] })).toBeNull();
  });

  it('形状数量对不上时只做切换，不写动画', () => {
    const xml = transformSlideXml(
      slideXml(sp(2, 'A', [para('a')])),
      slide([obj('a'), obj('b')], { transition: { type: 'fade', dur: 0.5 }, anims: [anim('a')] }),
    );
    expect(xml).toContain('<p:fade/>');
    expect(xml).not.toContain('<p:timing>');
  });
});

describe('pptxMotion：渐变', () => {
  const grad = {
    type: 'gradient' as const,
    angle: 90,
    stops: [
      { pos: 1, color: '#445566' },
      { pos: 0, color: '#112233' },
    ],
  };

  it('背景渐变替换 p:bg 的纯色', () => {
    const xml = transformSlideXml(slideXml(''), slide([], { bg: grad }));
    wellFormed(xml);
    expect(xml).toContain(
      '<p:bg><p:bgPr><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="112233"/></a:gs>' +
        '<a:gs pos="100000"><a:srgbClr val="445566"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>' +
        '<a:effectLst/></p:bgPr></p:bg>',
    );
    expect(xml).not.toContain('FFFFFF');
  });

  it('形状渐变只换填充，不动线条颜色', () => {
    const xml = transformSlideXml(
      slideXml(sp(2, 'A', [para('a')])),
      slide([obj('a', { type: 'shape', fill: grad })]),
    );
    wellFormed(xml);
    expect(xml).toContain('</a:prstGeom><a:gradFill rotWithShape="1">');
    expect(xml).not.toContain('00FF00');
    expect(xml).toContain(
      '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>',
    );
  });
});
