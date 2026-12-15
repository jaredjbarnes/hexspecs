import type { Behavior, BehaviorStep } from "@hexspec/lang";
import { useMemo } from "react";
import { allNodes, type ElkEdge, type ElkNode, routePath, textWidth, useElkLayout, wrap } from "../layout/elk";

// A behavior becomes a graph: each step a node, control flow the edges.
// ELK lays it out top-down with branches side by side; we draw it.

type Kind = "start" | "step" | "call" | "emit" | "fail" | "return" | "if" | "loop" | "end";

interface Info {
  kind: Kind;
  lines: string[];
  sub: string[];
  nav?: Record<string, string>;
}

const LINE = 18;
const SUB_LINE = 15;

function build(behavior: Behavior) {
  const info = new Map<string, Info>();
  const edges: ElkEdge[] = [];
  let n = 0;
  const id = () => `n${n++}`;
  const edge = (from: string, to: string, label?: string) =>
    edges.push({
      id: `e${edges.length}`,
      sources: [from],
      targets: [to],
      labels: label ? [{ text: label, width: textWidth(label, 12) + 10, height: 16 }] : undefined,
    });

  const node = (kind: Kind, text: string, description?: string, nav?: Record<string, string>): ElkNode => {
    const key = id();
    const lines = wrap(text, 28);
    const sub = description ? wrap(description, 34, 3) : [];
    const w = Math.min(290, Math.max(150, ...lines.map((l) => textWidth(l, 14) + 40), ...sub.map((l) => textWidth(l, 12) + 40)));
    info.set(key, { kind, lines, sub, nav });
    return { id: key, width: w, height: 24 + lines.length * LINE + (sub.length ? sub.length * SUB_LINE + 4 : 0) };
  };

  type Exit = { from: string; label?: string };
  const list = (steps: BehaviorStep[], into: ElkNode[], entries: Exit[]): Exit[] => {
    let exits = entries;
    for (const s of steps) {
      const link = (target: string) => exits.forEach((x) => edge(x.from, target, x.label));
      if (s.kind === "if") {
        const key = id();
        const lines = wrap(s.condition, 22, 3);
        info.set(key, { kind: "if", lines, sub: [] });
        into.push({ id: key, width: Math.max(180, ...lines.map((l) => textWidth(l, 14) * 1.3 + 64)), height: 46 + lines.length * LINE });
        link(key);
        const yes = list(s.then, into, [{ from: key, label: "yes" }]);
        const no = s.else ? list(s.else, into, [{ from: key, label: "no" }]) : [{ from: key, label: "no" }];
        exits = [...yes, ...no];
      } else if (s.kind === "each") {
        const key = id();
        const lines = wrap(`⟳ each ${s.label}`, 56, 2);
        info.set(key, { kind: "loop", lines, sub: [] });
        const children: ElkNode[] = [];
        list(s.body, children, []);
        into.push({ id: key, children, layoutOptions: { "elk.padding": `[top=${22 + lines.length * 16},left=20,bottom=20,right=20]` } });
        link(key);
        exits = [{ from: key }];
      } else {
        const box =
          s.kind === "step"
            ? node("step", s.text)
            : s.kind === "call"
              ? node("call", s.target, s.description, { "data-call": s.target })
              : s.kind === "emit"
                ? node("emit", `⚡ ${s.event}`, s.description, { "data-emit": s.event })
                : s.kind === "fail"
                  ? node("fail", `✕ ${s.error}`, s.description)
                  : node("return", s.description ?? "return");
        into.push(box);
        link(box.id);
        exits = s.kind === "fail" || s.kind === "return" ? [] : [{ from: box.id }];
      }
    }
    return exits;
  };

  const children: ElkNode[] = [];
  const start = node("start", behavior.target, behavior.description);
  children.push(start);
  const exits = list(behavior.steps, children, [{ from: start.id }]);
  if (exits.length) {
    const end = id();
    info.set(end, { kind: "end", lines: ["done"], sub: [] });
    children.push({ id: end, width: 70, height: 30 });
    exits.forEach((x) => edge(x.from, end, x.label));
  }

  const graph: ElkNode = {
    id: "root",
    children,
    edges,
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.spacing.nodeNode": "40",
      "elk.layered.spacing.nodeNodeBetweenLayers": "36",
      "elk.layered.spacing.edgeNodeBetweenLayers": "20",
      "elk.spacing.edgeNode": "22",
      "elk.spacing.edgeEdge": "14",
      "elk.layered.mergeEdges": "true",
      "elk.padding": "[top=24,left=24,bottom=24,right=24]",
    },
  };
  return { graph, info };
}

function Lines({ x, y, lines, className, lh = LINE }: { x: number; y: number; lines: string[]; className?: string; lh?: number }) {
  return (
    <text x={x} y={y - ((lines.length - 1) * lh) / 2} textAnchor="middle" dominantBaseline="central" className={className}>
      {lines.map((l, i) => (
        <tspan key={i} x={x} dy={i === 0 ? 0 : lh}>
          {l}
        </tspan>
      ))}
    </text>
  );
}

function Node({ n, info }: { n: ElkNode; info: Info }) {
  const x = n.x ?? 0;
  const y = n.y ?? 0;
  const w = n.width ?? 0;
  const h = n.height ?? 0;
  const cx = x + w / 2;
  switch (info.kind) {
    case "loop":
      return (
        <g className="flow-loop">
          <rect x={x} y={y} width={w} height={h} rx={12} />
          <Lines x={cx} y={y + 14 + (info.lines.length * 16) / 2} lines={info.lines} className="flow-loop-label" lh={16} />
        </g>
      );
    case "if":
      return (
        <g className="flow-node flow-if-node">
          <path className="flow-if" d={`M${cx},${y} L${x + w},${y + h / 2} L${cx},${y + h} L${x},${y + h / 2} Z`} />
          <Lines x={cx} y={y + h / 2} lines={info.lines} />
        </g>
      );
    case "end":
      return (
        <g className="flow-node flow-end">
          <rect x={x} y={y} width={w} height={h} rx={h / 2} />
          <Lines x={cx} y={y + h / 2} lines={info.lines} />
        </g>
      );
  }
  const titleY = y + 12 + (info.lines.length * LINE) / 2;
  return (
    <g className={`flow-node flow-${info.kind}${info.nav ? " is-link" : ""}`} {...info.nav}>
      {info.kind === "emit" ? (
        <path d={`M${x},${y} h${w - 14} l14,${h / 2} l-14,${h / 2} h${-(w - 14)} z`} />
      ) : (
        <rect x={x} y={y} width={w} height={h} rx={info.kind === "start" || info.kind === "return" ? Math.min(h / 2, 20) : 8} />
      )}
      {info.kind === "call" && (
        <>
          <line x1={x + 9} x2={x + 9} y1={y} y2={y + h} />
          <line x1={x + w - 9} x2={x + w - 9} y1={y} y2={y + h} />
        </>
      )}
      <Lines x={cx} y={titleY} lines={info.lines} className="flow-title" />
      {info.sub.length > 0 && <Lines x={cx} y={titleY + (info.lines.length * LINE) / 2 + 4 + (info.sub.length * SUB_LINE) / 2} lines={info.sub} className="flow-sub" lh={SUB_LINE} />}
    </g>
  );
}

export function BehaviorView({ behavior }: { behavior: Behavior }) {
  const { graph, info } = useMemo(() => build(behavior), [behavior]);
  const laid = useElkLayout(graph);
  if (!laid) return <div className="diagram-loading">Laying out…</div>;
  const nodes = allNodes(laid).filter((n) => info.has(n.id));
  const loops = nodes.filter((n) => info.get(n.id)!.kind === "loop");
  const boxes = nodes.filter((n) => info.get(n.id)!.kind !== "loop");
  return (
    <svg className="diagram behavior" width={laid.width} height={laid.height} role="img" aria-label={`Behavior of ${behavior.target}`}>
      <defs>
        <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="edge-arrow" />
        </marker>
      </defs>
      {loops.map((n) => (
        <Node key={n.id} n={n} info={info.get(n.id)!} />
      ))}
      {(laid.edges ?? []).flatMap((e) => (e.sections ?? []).map((s, i) => <path key={`${e.id}-${i}`} className="flow-link" d={routePath(s)} markerEnd="url(#flow-arrow)" />))}
      {boxes.map((n) => (
        <Node key={n.id} n={n} info={info.get(n.id)!} />
      ))}
      {(laid.edges ?? []).flatMap((e) =>
        (e.labels ?? []).map((l, i) => (
          <text key={`${e.id}-l${i}`} x={(l.x ?? 0) + l.width / 2} y={(l.y ?? 0) + l.height / 2} textAnchor="middle" dominantBaseline="central" className={`flow-branch is-${l.text}`}>
            {l.text}
          </text>
        )),
      )}
    </svg>
  );
}
