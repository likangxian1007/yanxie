import { Database, User, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef } from 'react';
import { DiagramFrame, type FrameState } from './frame';
import { ACCENT_VAR, isCode, labelWidth, textWidth, useBi } from './hooks';
import type { Accent, FlowEdge, FlowNode, FlowPacket, FlowSpec, Tone } from './types';

// ---------------------------------------------------------------- 几何

interface Pt {
  x: number;
  y: number;
}
interface Box extends Pt {
  w: number;
  h: number;
}

const NODE_W = 120;
const SUB_LINE = 13.5;

function subLines(n: FlowNode, lang: 'zh' | 'en'): string[] {
  return n.sub ? n.sub[lang].split('\n') : [];
}

function nodeHeight(n: FlowNode, lang: 'zh' | 'en'): number {
  if (n.h) return n.h;
  const k = subLines(n, lang).length;
  return k === 0 ? 38 : 44 + (k - 1) * SUB_LINE;
}

/** 从矩形中心朝 q 方向与矩形边框的交点 */
function rectExit(b: Box, q: Pt): Pt {
  const dx = q.x - b.x;
  const dy = q.y - b.y;
  if (dx === 0 && dy === 0) return { x: b.x, y: b.y };
  const tx = dx === 0 ? Infinity : b.w / 2 / Math.abs(dx);
  const ty = dy === 0 ? Infinity : b.h / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: b.x + dx * t, y: b.y + dy * t };
}

function unit(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}

function quad(p0: Pt, c: Pt, p2: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * c.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * c.y + t * t * p2.y,
  };
}

interface EdgeGeom {
  d: string;
  p0: Pt;
  c: Pt;
  p2: Pt;
  len: number;
}

function edgeGeom(a: Box, b: Box, bend: number): EdgeGeom {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const u = unit(a, b);
  const c = { x: mid.x - u.y * bend, y: mid.y + u.x * bend };
  const s0 = rectExit(a, bend ? c : b);
  const e0 = rectExit(b, bend ? c : a);
  const us = unit(s0, bend ? c : e0);
  const ue = unit(bend ? c : s0, e0);
  const p0 = { x: s0.x + us.x * 2, y: s0.y + us.y * 2 };
  const p2 = { x: e0.x - ue.x * 3, y: e0.y - ue.y * 3 };
  const cc = bend ? c : { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
  let len = 0;
  let prev = p0;
  for (let i = 1; i <= 12; i++) {
    const p = quad(p0, cc, p2, i / 12);
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  const f = (n: number) => n.toFixed(1);
  const d = bend
    ? `M ${f(p0.x)} ${f(p0.y)} Q ${f(cc.x)} ${f(cc.y)} ${f(p2.x)} ${f(p2.y)}`
    : `M ${f(p0.x)} ${f(p0.y)} L ${f(p2.x)} ${f(p2.y)}`;
  return { d, p0, c: cc, p2, len };
}

// ---------------------------------------------------------------- 颜色

const TONE_STROKE: Record<Tone, string> = {
  user: 'var(--color-line-strong)',
  agent: 'color-mix(in srgb, var(--color-agent) 50%, var(--color-line-strong))',
  model: 'var(--color-line-strong)',
  store: 'var(--color-line-strong)',
  service: 'var(--color-line-strong)',
  neutral: 'var(--color-line-strong)',
};

const TONE_ICON: Partial<Record<Tone, LucideIcon>> = { user: User, store: Database };

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const TRANSITION = `opacity .45s ease, stroke .45s ease, fill .45s ease, transform .55s ${EASE}`;

// ---------------------------------------------------------------- 组件

/** 用数据描述的流程图：节点 + 连线 + 每步高亮与沿线移动的「包」 */
export function FlowDiagram({ spec }: { spec: FlowSpec }) {
  return (
    <DiagramFrame title={spec.title} steps={spec.steps}>
      {(s) => <FlowCanvas spec={spec} state={s} />}
    </DiagramFrame>
  );
}

function FlowCanvas({ spec, state }: { spec: FlowSpec; state: FrameState }) {
  const tr = useBi();
  const lang = tr({ zh: 'zh', en: 'en' }) as 'zh' | 'en';
  const uid = useId().replace(/[^a-zA-Z0-9]/gu, '');
  const { narrow, width, step, reduced } = state;
  const H = spec.height ?? 360;
  const NH = spec.narrowHeight ?? 640;
  const W = narrow ? Math.max(300, Math.min(360, width)) : 640;
  const kx = W / 360;
  const vbH = narrow ? NH : H;
  const cur = spec.steps[step] ?? spec.steps[0]!;

  const boxes = useMemo(() => {
    const m = new Map<string, Box>();
    for (const n of spec.nodes) {
      const h = nodeHeight(n, lang);
      if (!narrow) m.set(n.id, { x: n.x, y: n.y, w: n.w ?? NODE_W, h });
      else if (n.narrow)
        m.set(n.id, {
          x: n.narrow.x * kx,
          y: n.narrow.y,
          w: (n.narrow.w ?? n.w ?? NODE_W) * Math.min(1, kx),
          h,
        });
      else
        m.set(n.id, {
          x: n.y * kx,
          y: (n.x * NH) / 640,
          w: (n.w ?? NODE_W) * Math.min(1, kx),
          h,
        });
    }
    return m;
  }, [spec.nodes, narrow, kx, NH, lang]);

  const geoms = useMemo(() => {
    const m = new Map<string, EdgeGeom>();
    for (const e of spec.edges) {
      const a = boxes.get(e.from);
      const b = boxes.get(e.to);
      if (!a || !b) continue;
      const bend = narrow ? (e.narrowBend ?? -(e.bend ?? 0)) : (e.bend ?? 0);
      m.set(e.id, edgeGeom(a, b, bend));
    }
    return m;
  }, [spec.edges, boxes, narrow]);

  const groups = (spec.groups ?? []).map((g) => {
    if (!narrow) return { g, x: g.x, y: g.y, w: g.w, h: g.h };
    if (g.narrow)
      return { g, x: g.narrow.x * kx, y: g.narrow.y, w: g.narrow.w * kx, h: g.narrow.h };
    return { g, x: g.y * kx, y: (g.x * NH) / 640, w: g.h * kx, h: (g.w * NH) / 640 };
  });

  const activeNodes = new Set(cur.nodes);
  const activeEdges = new Set(cur.edges);
  const focus = activeNodes.size > 0 || activeEdges.size > 0;
  const tones: Accent[] = ['accent', 'success', 'warning', 'danger', 'muted'];

  return (
    <svg
      viewBox={`0 0 ${W} ${vbH}`}
      className="mx-auto block h-auto w-full select-none"
      style={{ maxWidth: narrow ? 440 : undefined, fontFamily: 'var(--font-sans)' }}
      role="img"
      aria-label={tr(spec.title)}
    >
      <defs>
        {['base', ...tones].map((t) => (
          <marker
            key={t}
            id={`${uid}-m-${t}`}
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path
              d="M 0.5 0.8 L 7 4 L 0.5 7.2 z"
              fill={t === 'base' ? 'var(--color-faint)' : ACCENT_VAR[t as Accent]}
            />
          </marker>
        ))}
      </defs>

      {groups.map(({ g, x, y, w, h }) => {
        const on = activeNodes.has(g.id);
        return (
          <g key={g.id} style={{ transition: TRANSITION }}>
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={14}
              fill="rgb(var(--c-ink) / 0.018)"
              stroke={on ? 'var(--color-accent)' : 'var(--color-line-strong)'}
              strokeOpacity={on ? 0.7 : 1}
              strokeDasharray="4 4"
              style={{ transition: TRANSITION }}
            />
            <text
              x={x + 12}
              y={y + 15}
              fontSize={11}
              fontWeight={550}
              fill={on ? 'var(--color-agent)' : 'var(--color-faint)'}
              dominantBaseline="central"
              style={{ transition: TRANSITION, letterSpacing: '0.02em' }}
            >
              {tr(g.label)}
            </text>
          </g>
        );
      })}

      {spec.edges.map((e) => {
        const g = geoms.get(e.id);
        if (!g) return null;
        const on = activeEdges.has(e.id);
        const tone = e.tone ?? 'accent';
        return (
          <path
            key={e.id}
            d={g.d}
            fill="none"
            stroke={on ? ACCENT_VAR[tone] : 'var(--color-line-strong)'}
            strokeWidth={on ? 1.6 : 1.2}
            strokeDasharray={e.dashed ? '4 4' : undefined}
            strokeLinecap="round"
            markerEnd={`url(#${uid}-m-${on ? tone : 'base'})`}
            opacity={focus && !on ? 0.55 : 1}
            style={{ transition: TRANSITION }}
          />
        );
      })}

      {spec.edges.map((e) => (
        <EdgeLabel
          key={e.id}
          edge={e}
          geom={geoms.get(e.id)}
          on={activeEdges.has(e.id)}
          dim={focus && !activeEdges.has(e.id)}
          hidden={narrow && !!e.hideNarrowLabel}
        />
      ))}

      {spec.nodes.map((n) => {
        const b = boxes.get(n.id)!;
        return (
          <NodeView
            key={n.id}
            node={n}
            box={b}
            lang={lang}
            on={activeNodes.has(n.id)}
            dim={focus && !activeNodes.has(n.id)}
          />
        );
      })}

      {(cur.packets ?? []).map((p, i) => {
        const g = geoms.get(p.edge);
        if (!g) return null;
        return <Packet key={`${step}-${i}-${narrow}`} packet={p} geom={g} reduced={reduced} />;
      })}
    </svg>
  );
}

function EdgeLabel({
  edge,
  geom,
  on,
  dim,
  hidden,
}: {
  edge: FlowEdge;
  geom?: EdgeGeom;
  on: boolean;
  dim: boolean;
  hidden?: boolean;
}) {
  const tr = useBi();
  if (!edge.label || !geom || hidden) return null;
  const text = tr(edge.label);
  const p = quad(geom.p0, geom.c, geom.p2, edge.labelAt ?? 0.5);
  const w = labelWidth(text, 11) + 10;
  return (
    <g opacity={dim ? 0.6 : 1} style={{ transition: TRANSITION }}>
      <rect
        x={p.x - w / 2}
        y={p.y - 9}
        width={w}
        height={18}
        rx={9}
        fill="var(--color-surface)"
        stroke={on ? 'color-mix(in srgb, var(--color-accent) 35%, transparent)' : 'none'}
      />
      <text
        x={p.x}
        y={p.y + 0.5}
        fontSize={11}
        textAnchor="middle"
        dominantBaseline="central"
        fill={on ? 'var(--color-agent)' : 'var(--color-muted)'}
        fontFamily={isCode(text) ? 'var(--font-mono)' : undefined}
        style={{ transition: TRANSITION }}
      >
        {text}
      </text>
    </g>
  );
}

function NodeView({
  node,
  box,
  lang,
  on,
  dim,
}: {
  node: FlowNode;
  box: Box;
  lang: 'zh' | 'en';
  on: boolean;
  dim: boolean;
}) {
  const { w, h } = box;
  const label = node.label[lang];
  const mono = isCode(label);
  const lines = subLines(node, lang);
  // 放不下时先缩字号（不小于 11px），再去掉图标
  const est = (size: number) => (mono ? label.length * size * 0.6 : textWidth(label, size));
  const subW = Math.max(0, ...lines.map((l) => textWidth(l, 11)));
  let Icon: LucideIcon | undefined = node.icon ?? TONE_ICON[node.tone];
  let size = mono ? 12.5 : 13;
  if (Icon && Math.max(est(size), subW) > w - 44) Icon = undefined;
  if (est(size) > w - 14) size = Math.max(11, (size * (w - 14)) / est(size));
  const block = 15 + lines.length * SUB_LINE + (lines.length ? 1 : 0);
  const top = -block / 2;
  const tx = Icon ? 11 : 0;
  const stroke = on ? 'var(--color-accent)' : TONE_STROKE[node.tone];
  const fill = on
    ? node.tone === 'agent'
      ? 'color-mix(in srgb, var(--color-accent) 13%, var(--color-canvas))'
      : 'color-mix(in srgb, var(--color-accent) 7%, var(--color-canvas))'
    : node.tone === 'service'
      ? 'var(--color-raised)'
      : 'var(--color-canvas)';
  return (
    <g
      transform={`translate(${box.x} ${box.y})`}
      opacity={dim ? 0.5 : 1}
      style={{ transition: TRANSITION }}
    >
      <g style={{ transform: on ? 'scale(1.025)' : 'scale(1)', transition: TRANSITION }}>
        {on && (
          <rect
            x={-w / 2 - 3.5}
            y={-h / 2 - 3.5}
            width={w + 7}
            height={h + 7}
            rx={13}
            fill="none"
            stroke="var(--color-accent)"
            strokeOpacity={0.13}
            strokeWidth={2.5}
          />
        )}
        <rect
          x={-w / 2}
          y={-h / 2}
          width={w}
          height={h}
          rx={10}
          fill={fill}
          stroke={stroke}
          strokeWidth={on ? 1.5 : 1}
          style={{ transition: TRANSITION }}
        />
        {Icon && (
          <Icon
            x={-w / 2 + 9}
            y={-7}
            width={14}
            height={14}
            strokeWidth={1.8}
            color={on ? 'var(--color-agent)' : 'var(--color-muted)'}
          />
        )}
        {node.tone === 'model' && (
          <circle cx={w / 2 - 9} cy={-h / 2 + 9} r={3} fill="var(--color-warning)" />
        )}
        <text
          x={tx}
          y={top + 7.5}
          fontSize={size}
          fontWeight={580}
          textAnchor="middle"
          dominantBaseline="central"
          fill="var(--color-fg)"
          fontFamily={mono ? 'var(--font-mono)' : undefined}
        >
          {label}
        </text>
        {lines.map((l, i) => (
          <text
            key={i}
            x={tx}
            y={top + 16 + SUB_LINE / 2 + i * SUB_LINE}
            fontSize={11}
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--color-muted)"
          >
            {l}
          </text>
        ))}
        {node.badge && (
          <Badge text={node.badge.text[lang]} tone={node.badge.tone} x={w / 2} y={-h / 2} />
        )}
      </g>
    </g>
  );
}

function Badge({ text, tone, x, y }: { text: string; tone: Accent; x: number; y: number }) {
  const w = textWidth(text, 11) + 14;
  const c = ACCENT_VAR[tone];
  return (
    <g transform={`translate(${x - w + 6} ${y - 9})`}>
      <rect
        width={w}
        height={18}
        rx={9}
        fill={`color-mix(in srgb, ${c} 14%, var(--color-canvas))`}
        stroke={`color-mix(in srgb, ${c} 45%, transparent)`}
      />
      <text
        x={w / 2}
        y={9.5}
        fontSize={11}
        fontWeight={560}
        textAnchor="middle"
        dominantBaseline="central"
        fill={c}
      >
        {text}
      </text>
    </g>
  );
}

type SmilEl = SVGElement & { beginElementAt?: (offset: number) => void };

/** 沿连线移动的小胶囊；减少动态效果时直接停在终点附近 */
function Packet({
  packet,
  geom,
  reduced,
}: {
  packet: FlowPacket;
  geom: EdgeGeom;
  reduced: boolean;
}) {
  const tr = useBi();
  const motionRef = useRef<SmilEl>(null);
  const fadeRef = useRef<SmilEl>(null);
  const text = packet.label ? tr(packet.label) : '';
  const color = ACCENT_VAR[packet.tone ?? 'accent'];
  const dur = Math.max(1.1, Math.min(2, geom.len / 170));

  useEffect(() => {
    if (reduced) return;
    const delay = (packet.delay ?? 0) / 1000 + 0.15;
    for (const el of [motionRef.current, fadeRef.current])
      if (el && typeof el.beginElementAt === 'function') el.beginElementAt(delay);
  }, [reduced, packet.delay]);

  const w = text ? labelWidth(text, 11) + 22 : 0;
  const body = text ? (
    <g>
      <rect
        x={-w / 2}
        y={-9.5}
        width={w}
        height={19}
        rx={9.5}
        fill="var(--color-canvas)"
        stroke={color}
        strokeWidth={1.2}
      />
      <circle cx={-w / 2 + 9} cy={0} r={2.6} fill={color} />
      <text
        x={4}
        y={0.5}
        fontSize={11}
        fontWeight={560}
        textAnchor="middle"
        dominantBaseline="central"
        fill={color}
        fontFamily={isCode(text) ? 'var(--font-mono)' : undefined}
      >
        {text}
      </text>
    </g>
  ) : (
    <g>
      <circle r={7} fill={color} opacity={0.18} />
      <circle r={3.8} fill={color} />
    </g>
  );

  if (reduced) {
    const p = quad(geom.p0, geom.c, geom.p2, packet.reverse ? 0.35 : 0.65);
    return <g transform={`translate(${p.x} ${p.y})`}>{body}</g>;
  }
  return (
    <g opacity={0}>
      {body}
      <animateMotion
        ref={motionRef as never}
        path={geom.d}
        dur={`${dur}s`}
        begin="indefinite"
        fill="freeze"
        calcMode="spline"
        keyPoints={packet.reverse ? '1;0' : '0;1'}
        keyTimes="0;1"
        keySplines="0.45 0 0.25 1"
      />
      <animate
        ref={fadeRef as never}
        attributeName="opacity"
        values="0;1;1;0"
        keyTimes="0;0.12;0.82;1"
        dur={`${dur}s`}
        begin="indefinite"
        fill="freeze"
      />
    </g>
  );
}
