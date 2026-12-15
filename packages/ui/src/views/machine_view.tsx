import type { Machine } from "@hexspec/lang";
import { useMemo } from "react";
import { type ElkEdge, type ElkNode, routePath, textWidth, useElkLayout } from "../layout/elk";

// States are nodes and transitions are labelled edges; ELK lays them out left → right.

const STATE_H = 44;
const START = "__initial__";

function build(m: Machine) {
  const names: string[] = [];
  const add = (n?: string) => n && !names.includes(n) && names.push(n);
  add(m.initial);
  m.states.forEach((s) => add(s.name));
  m.transitions.forEach((t) => {
    add(t.from);
    add(t.to);
  });
  m.finals.forEach(add);

  const children: ElkNode[] = names.map((n) => ({ id: n, width: Math.max(110, textWidth(n, 14) + 44), height: STATE_H }));
  const edges: ElkEdge[] = m.transitions.map((t, i) => {
    const lines = [t.on ?? "", t.when ? `[${t.when}]` : "", t.do.length ? `/ ${t.do.join(", ")}` : ""].filter((l) => l !== "");
    return {
      id: `t${i}`,
      sources: [t.from],
      targets: [t.to],
      labels: [{ text: lines.join("\n"), width: Math.max(...lines.map((l) => textWidth(l, 12, true))) + 12, height: lines.length * 15 + 4 }],
    };
  });
  if (m.initial) {
    children.unshift({ id: START, width: 16, height: 16 });
    edges.unshift({ id: "start", sources: [START], targets: [m.initial] });
  }
  return {
    id: "root",
    children,
    edges,
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "SPLINES",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.edgeLabels.placement": "CENTER",
      "elk.spacing.nodeNode": "48",
      "elk.layered.spacing.nodeNodeBetweenLayers": "70",
      "elk.spacing.edgeLabel": "6",
      "elk.spacing.edgeEdge": "18",
      "elk.padding": "[top=30,left=30,bottom=30,right=30]",
    },
  } satisfies ElkNode;
}

/** ELK spline sections come back as cubic control points after the start. */
function splinePath(s: NonNullable<ElkEdge["sections"]>[number]): string {
  const pts = [...(s.bendPoints ?? []), s.endPoint];
  if (pts.length % 3 !== 0) return routePath(s, 0);
  let d = `M${s.startPoint.x},${s.startPoint.y}`;
  for (let i = 0; i < pts.length; i += 3) d += ` C${pts[i].x},${pts[i].y} ${pts[i + 1].x},${pts[i + 1].y} ${pts[i + 2].x},${pts[i + 2].y}`;
  return d;
}

export function MachineView({ machine }: { machine: Machine }) {
  const graph = useMemo(() => build(machine), [machine]);
  const laid = useElkLayout(graph);
  if (!laid) return <div className="diagram-loading">Laying out…</div>;
  const describe = new Map(machine.states.map((s) => [s.name, s.description]));

  return (
    <svg className="diagram machine" width={laid.width} height={laid.height} role="img" aria-label={`State machine ${machine.name}`}>
      <defs>
        <marker id="sm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="edge-arrow" />
        </marker>
      </defs>
      {(laid.edges ?? []).map((e) => (
        <g key={e.id} className="sm-transition">
          {(e.sections ?? []).map((s, i) => (
            <path key={i} d={splinePath(s)} markerEnd="url(#sm-arrow)" fill="none" />
          ))}
        </g>
      ))}
      {(laid.children ?? []).map((n) => {
        const x = n.x ?? 0;
        const y = n.y ?? 0;
        const w = n.width ?? 0;
        const h = n.height ?? 0;
        if (n.id === START) {
          return (
            <g key={n.id} className="sm-initial">
              <circle cx={x + w / 2} cy={y + h / 2} r={8} />
            </g>
          );
        }
        const final = machine.finals.includes(n.id);
        return (
          <g key={n.id} className={`sm-state${final ? " is-final" : ""}${machine.initial === n.id ? " is-initial" : ""}`}>
            <title>{describe.get(n.id) ?? n.id}</title>
            <rect x={x} y={y} width={w} height={h} rx={h / 2} />
            {final && <rect x={x + 4} y={y + 4} width={w - 8} height={h - 8} rx={(h - 8) / 2} className="sm-final-ring" />}
            <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="central">
              {n.id}
            </text>
          </g>
        );
      })}
      {(laid.edges ?? []).flatMap((e) =>
        (e.labels ?? []).map((l, i) => {
          const lines = l.text.split("\n");
          return (
            <text key={`${e.id}-${i}`} className="sm-label" x={(l.x ?? 0) + l.width / 2} y={(l.y ?? 0) + 2 + 15 / 2} textAnchor="middle" dominantBaseline="central">
              {lines.map((t, j) => (
                <tspan key={j} x={(l.x ?? 0) + l.width / 2} dy={j === 0 ? 0 : 15} className={j > 0 ? "sm-guard" : undefined}>
                  {t}
                </tspan>
              ))}
            </text>
          );
        }),
      )}
    </svg>
  );
}
