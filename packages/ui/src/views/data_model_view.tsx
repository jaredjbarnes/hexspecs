import type { SpecModel, System } from "@hexspec/lang";
import { useMemo } from "react";
import { CARDINALITY_LABEL, dataModel, type Entity, formatType } from "../layout/data_model";
import { type ElkEdge, type ElkNode, routePath, textWidth, useElkLayout } from "../layout/elk";

// Entities (data and enums) with their fields; lines leave from the field that holds the relation.
// Solid = held inside, dashed = `ref` (points by id). Faded boxes come from outside this system.

const HEAD = 34;
const ROW = 22;
const PAD_X = 14;

function rows(e: Entity): { name: string; type: string; key?: boolean }[] {
  if (e.decl.kind === "data") return e.decl.fields.map((f) => ({ name: f.name, type: formatType(f.type), key: f.key }));
  if (e.decl.kind === "enum") return e.decl.values.map((v) => ({ name: v.name, type: "" }));
  return [];
}

function build(model: SpecModel, system: System) {
  const dm = dataModel(model, system);
  const children: ElkNode[] = dm.entities.map((e) => {
    const r = rows(e);
    const title = e.local ? e.name : `${e.name}  ·  ${e.owner ?? "shared"}`;
    const w = Math.max(textWidth(title, 14) + PAD_X * 2 + 20, ...r.map((x) => textWidth(`${x.key ? "◆ " : ""}${x.name}  ${x.type}`, 12.5, true) + PAD_X * 2 + 12), 150);
    return {
      id: e.id,
      width: Math.ceil(w),
      height: HEAD + Math.max(1, r.length) * ROW + 8,
      layoutOptions: { "elk.portConstraints": "FIXED_POS" },
      // One port per field row on the right, so each line starts at its field.
      ports:
        e.decl.kind === "data"
          ? e.decl.fields.map((f, i) => ({ id: `${e.id}#${f.name}`, x: Math.ceil(w), y: HEAD + i * ROW + ROW / 2, width: 1, height: 1 }))
          : [],
    } as ElkNode;
  });
  const edges: ElkEdge[] = dm.relations.map((r, i) => {
    const text = CARDINALITY_LABEL[r.cardinality];
    return { id: `r${i}`, sources: [`${r.from}#${r.field}`], targets: [r.to], labels: [{ text, width: textWidth(text, 11.5) + 10, height: 15 }] };
  });
  const graph: ElkNode = {
    id: "root",
    children,
    edges,
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.spacing.nodeNode": "36",
      "elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "elk.spacing.edgeEdge": "12",
      "elk.edgeLabels.placement": "TAIL",
      "elk.padding": "[top=30,left=30,bottom=30,right=30]",
    },
  };
  return { graph, dm };
}

export function DataModelView({ model, system }: { model: SpecModel; system: System }) {
  const { graph, dm } = useMemo(() => build(model, system), [model, system]);
  const laid = useElkLayout(graph);
  if (dm.entities.length === 0) return <div className="diagram-loading">{system.name.split(".").pop()} declares no data.</div>;
  if (!laid) return <div className="diagram-loading">Laying out…</div>;
  const byId = new Map(dm.entities.map((e) => [e.id, e]));

  return (
    <svg className="diagram data-model" width={laid.width} height={laid.height} role="img" aria-label={`Data model of ${system.name}`}>
      <defs>
        <marker id="dm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="edge-arrow" />
        </marker>
        <marker id="dm-many" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto">
          <path d="M11,0 L0,6 L11,12 M11,6 L0,6" className="dm-crow" />
        </marker>
      </defs>
      {(laid.edges ?? []).map((e, i) => {
        const r = dm.relations[Number(e.id.slice(1))] ?? dm.relations[i];
        const many = r.cardinality === "many" || r.cardinality === "keyed";
        return (
          <g key={e.id} className={`dm-relation${r.ref ? " is-ref" : ""}`}>
            <title>{`${byId.get(r.from)?.name}.${r.field} ${r.ref ? "points to" : "holds"} ${CARDINALITY_LABEL[r.cardinality]} ${byId.get(r.to)?.name}`}</title>
            {(e.sections ?? []).map((s, j) => (
              <path key={j} d={routePath(s)} markerEnd={many ? "url(#dm-many)" : "url(#dm-arrow)"} />
            ))}
            {(e.labels ?? []).map((l, j) => (
              <text key={j} x={(l.x ?? 0) + l.width / 2} y={(l.y ?? 0) + l.height / 2} textAnchor="middle" dominantBaseline="central" className="dm-card">
                {l.text}
              </text>
            ))}
          </g>
        );
      })}
      {(laid.children ?? []).map((n) => {
        const e = byId.get(n.id)!;
        const x = n.x ?? 0;
        const y = n.y ?? 0;
        const w = n.width ?? 0;
        const h = n.height ?? 0;
        const sel = { system: e.owner ?? "", category: e.decl.kind, name: e.name };
        return (
          <g key={n.id} className={`dm-entity dm-${e.decl.kind}${e.local ? "" : " is-outside"}${e.owner ? " is-link" : ""}`} data-entity={e.owner ? JSON.stringify(sel) : undefined}>
            <rect x={x} y={y} width={w} height={h} rx={8} className="dm-box" />
            <path d={`M${x},${y + HEAD} H${x + w}`} className="dm-rule" />
            <text x={x + PAD_X} y={y + HEAD / 2} dominantBaseline="central" className="dm-title">
              <tspan className="dm-kind">{e.decl.kind === "enum" ? "E " : "D "}</tspan>
              {e.name}
              {!e.local && <tspan className="dm-owner">{`  ·  ${e.owner?.split(".").pop() ?? "shared"}`}</tspan>}
            </text>
            {rows(e).map((r, i) => (
              <text key={r.name} x={x + PAD_X} y={y + HEAD + i * ROW + ROW / 2 + 2} dominantBaseline="central" className="dm-field">
                {r.key && <tspan className="dm-key">◆ </tspan>}
                <tspan>{r.name}</tspan>
                {r.type && <tspan className="dm-type">{`  ${r.type}`}</tspan>}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
