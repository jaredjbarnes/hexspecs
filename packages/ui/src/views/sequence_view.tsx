import type { Sequence, SequenceStep } from "@hexspec/lang";

const COL = 190;
const ROW = 54;
const HEAD = 56;
const MARGIN = 40;

type Row =
  | { kind: "message"; step: Extract<SequenceStep, { kind: "message" }>; y: number; depth: number }
  | { kind: "note"; text: string; y: number; depth: number };

interface Frame {
  label: string;
  tag: string;
  y0: number;
  y1: number;
  depth: number;
  dividers: { y: number; label?: string }[];
}

/** Participants are systems/actors in order of first appearance; `~>` targets are events, not participants. */
function participants(seq: Sequence): string[] {
  const out: string[] = [];
  const add = (n: string) => !out.includes(n) && out.push(n);
  const walk = (steps: SequenceStep[]) => {
    for (const s of steps) {
      if (s.kind === "message") {
        add(s.from);
        if (s.message !== "broadcast") add(s.to.split(".")[0]);
      } else if (s.kind === "alt") s.branches.forEach((b) => walk(b.steps));
      else if (s.kind === "loop") walk(s.steps);
    }
  };
  walk(seq.steps);
  return out;
}

function flatten(steps: SequenceStep[]) {
  const rows: Row[] = [];
  const frames: Frame[] = [];
  let y = HEAD + 30;
  const walk = (list: SequenceStep[], depth: number) => {
    for (const s of list) {
      if (s.kind === "message") {
        rows.push({ kind: "message", step: s, y, depth });
        y += ROW;
      } else if (s.kind === "note") {
        rows.push({ kind: "note", text: s.text, y, depth });
        y += ROW;
      } else {
        const frame: Frame = { label: s.kind === "alt" ? (s.branches[0].label ?? "") : s.label, tag: s.kind, y0: y - 10, y1: 0, depth, dividers: [] };
        frames.push(frame);
        y += 22;
        if (s.kind === "alt") {
          s.branches.forEach((b, i) => {
            if (i > 0) {
              frame.dividers.push({ y: y - 14, label: b.label });
              y += 16;
            }
            walk(b.steps, depth + 1);
          });
        } else walk(s.steps, depth + 1);
        frame.y1 = y - 14;
        y += 14;
      }
    }
  };
  walk(steps, 0);
  return { rows, frames, height: y + 30 };
}

function messageLabel(s: Extract<SequenceStep, { kind: "message" }>): string {
  if (s.message === "broadcast") return `~> ${s.to}`;
  if (s.message === "return") return s.label ?? "";
  return `${s.to.includes(".") ? s.to.split(".").slice(1).join(".") : s.to}(${s.args ?? ""})`;
}

const CHAR = 7.4; // 12.5px monospace

/** Each gap between neighbouring lifelines is wide enough for the labels that span it. */
function columns(names: string[], rows: Row[]): number[] {
  const gaps = names.map(() => COL);
  for (const r of rows) {
    if (r.kind !== "message") continue;
    const s = r.step;
    const a = names.indexOf(s.from);
    const need = messageLabel(s).length * CHAR + 36;
    if (s.message === "broadcast" || s.to.split(".")[0] === s.from) {
      gaps[a] = Math.max(gaps[a], need + 30);
      continue;
    }
    const b = names.indexOf(s.to.split(".")[0]);
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const have = gaps.slice(lo, hi).reduce((x, y) => x + y, 0);
    if (have < need) for (let i = lo; i < hi; i++) gaps[i] += (need - have) / (hi - lo);
  }
  const xs: number[] = [];
  let x = MARGIN + COL / 2;
  for (let i = 0; i < names.length; i++) {
    xs.push(x);
    x += gaps[i];
  }
  return xs;
}

export function SequenceView({ sequence }: { sequence: Sequence }) {
  const names = participants(sequence);
  const { rows, frames, height } = flatten(sequence.steps);
  const xs = columns(names, rows);
  const x = (n: string) => xs[names.indexOf(n)];
  const width = (xs[xs.length - 1] ?? 0) + COL / 2 + MARGIN + 60;

  return (
    <svg className="diagram sequence" width={width} height={height} role="img" aria-label={`Sequence: ${sequence.title}`}>
      <defs>
        <marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="edge-arrow" />
        </marker>
        <marker id="seq-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M0,0 L10,5 L0,10" className="edge-open" />
        </marker>
      </defs>
      {frames.map((f, i) => {
        const inset = f.depth * 10;
        const fx = MARGIN / 2 + inset;
        const fw = width - MARGIN - inset * 2 - 60;
        return (
          <g key={i} className="seq-frame">
            <rect x={fx} y={f.y0} width={fw} height={f.y1 - f.y0} rx={6} />
            <path d={`M${fx},${f.y0 + 18} h${48} l8,-8 v-10`} className="seq-frame-tab" />
            <text x={fx + 6} y={f.y0 + 13} className="seq-frame-tag">
              {f.tag}
            </text>
            <text x={fx + 64} y={f.y0 + 13} className="seq-frame-label">
              [{f.label}]
            </text>
            {f.dividers.map((d, j) => (
              <g key={j}>
                <line x1={fx} x2={fx + fw} y1={d.y} y2={d.y} className="seq-divider" />
                <text x={fx + 64} y={d.y + 13} className="seq-frame-label">
                  [{d.label ?? "else"}]
                </text>
              </g>
            ))}
          </g>
        );
      })}
      {names.map((n) => (
        <g key={n} className="lifeline is-link" data-participant={n}>
          <line x1={x(n)} x2={x(n)} y1={HEAD} y2={height - 20} />
          <rect x={x(n) - COL / 2 + 16} y={12} width={COL - 32} height={HEAD - 20} rx={8} />
          <text x={x(n)} y={12 + (HEAD - 20) / 2} textAnchor="middle" dominantBaseline="central">
            {n}
          </text>
        </g>
      ))}
      {rows.map((r, i) => {
        if (r.kind === "note") {
          const nx = MARGIN + COL / 2 - 10;
          return (
            <g key={i} className="seq-note">
              <rect x={nx} y={r.y - 15} width={Math.max(COL, width - nx - MARGIN - 40)} height={30} rx={6} />
              <text x={nx + 10} y={r.y} dominantBaseline="central">
                {r.text}
              </text>
            </g>
          );
        }
        const s = r.step;
        const from = x(s.from);
        const label = messageLabel(s);
        if (s.message === "broadcast") {
          const to = from + Math.max(COL * 0.7, label.length * CHAR + 24);
          return (
            <g key={i} className="seq-msg seq-broadcast">
              <line x1={from} x2={to} y1={r.y} y2={r.y} markerEnd="url(#seq-open)" />
              <circle cx={to + 8} cy={r.y} r={5} />
              <text x={from + 8} y={r.y - 7}>
                {label}
              </text>
            </g>
          );
        }
        const target = x(s.to.split(".")[0]);
        if (target === from) {
          return (
            <g key={i} className={`seq-msg seq-${s.message}`}>
              <path d={`M${from},${r.y - 8} h36 v16 h-34`} markerEnd="url(#seq-arrow)" fill="none" />
              <text x={from + 42} y={r.y}>
                {label}
              </text>
            </g>
          );
        }
        const dir = Math.sign(target - from);
        return (
          <g key={i} className={`seq-msg seq-${s.message}`}>
            <line x1={from} x2={target - dir * 2} y1={r.y} y2={r.y} markerEnd={s.message === "return" ? "url(#seq-open)" : "url(#seq-arrow)"} />
            <text x={(from + target) / 2} y={r.y - 9} textAnchor="middle">
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
