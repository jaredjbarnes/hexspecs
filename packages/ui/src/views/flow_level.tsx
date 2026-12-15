import { allMethods, type SpecModel, type System } from "@hexspec/lang";
import { useEffect } from "react";
import { useSignalValue } from "../hooks/use_signal_value";
import { type DiagramRef, diagramsFor, eventOwner, type Fanout, type FanoutEnd, fanoutOf } from "../layout/diagrams";
import type { CanvasPresenter, FlowLevel } from "../presenters/canvas_presenter";
import { BehaviorView } from "./behavior_view";
import { MachineView } from "./machine_view";
import { DataModelView } from "./data_model_view";
import { SequenceView } from "./sequence_view";
import { ZoomPan } from "./zoom_pan";

const same = (a: DiagramRef, b: DiagramRef) => JSON.stringify(a) === JSON.stringify(b);

/**
 * One level below a focused system: the diagrams that explain a member.
 * Calls, emits and participants are links that drill on to where they lead.
 */
export function FlowLevelView({ canvas, model }: { canvas: CanvasPresenter; model: SpecModel }) {
  const flow = useSignalValue(canvas.flowBroadcast);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, .monaco-editor, [contenteditable]")) return;
      if (e.key === "Backspace" || e.key === "Escape") canvas.up();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canvas]);
  if (!flow) return null;
  const system = model.systems.find((s) => s.name === flow.system);
  if (!system) return null;
  const found = flow.category === "system" ? [] : diagramsFor(model, system, flow.category, flow.member);
  const tabs = found.some((t) => same(t.ref, flow.diagram)) ? found : [{ ref: flow.diagram, label: flow.member }, ...found];

  const onClick = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest("[data-call], [data-emit], [data-participant], [data-goto], [data-entity]") as HTMLElement | null;
    if (!el) return;
    const d = el.dataset;
    if (d.call) followCall(canvas, model, behaviorSystem(model, flow) ?? system, d.call);
    else if (d.emit) followEmit(canvas, model, behaviorSystem(model, flow) ?? system, d.emit);
    else if (d.participant) {
      const target = findSystem(model, system, d.participant);
      if (target) canvas.select({ kind: "system", system: target.name });
    } else if (d.entity) {
      // Stay on the data model (of the type's own system) with that type selected.
      const t = JSON.parse(d.entity) as { system: string; category: "data" | "enum"; name: string };
      canvas.openFlow(t.system, t.category, t.name, { kind: "data", system: t.system });
    } else if (d.goto) {
      const end = JSON.parse(d.goto) as FanoutEnd;
      canvas.select(end.method ? { kind: "member", system: end.system, category: "method", name: end.method } : { kind: "system", system: end.system });
    }
  };

  return (
    <div className="flow-level">
      <div className="flow-tabs" role="tablist" aria-label={`Diagrams for ${flow.member}`}>
        {tabs.map((t) => (
          <button
            key={JSON.stringify(t.ref)}
            type="button"
            role="tab"
            aria-selected={same(t.ref, flow.diagram)}
            className={same(t.ref, flow.diagram) ? "is-active" : ""}
            onClick={() => canvas.openFlow(flow.system, flow.category, flow.member, t.ref)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: links inside the SVG are also reachable from the detail panel */}
      <div className="flow-stage" onClick={onClick}>
        <ZoomPan fitKey={JSON.stringify(flow.diagram)}>
          <Diagram model={model} diagram={flow.diagram} />
        </ZoomPan>
      </div>
      <div className="hex-hint">Click a call, event or participant to follow it · Backspace to go back</div>
    </div>
  );
}

function Diagram({ model, diagram }: { model: SpecModel; diagram: DiagramRef }) {
  switch (diagram.kind) {
    case "behavior":
      return model.behaviors[diagram.index] ? <BehaviorView behavior={model.behaviors[diagram.index]} /> : null;
    case "sequence":
      return model.sequences[diagram.index] ? <SequenceView sequence={model.sequences[diagram.index]} /> : null;
    case "machine":
      return model.machines[diagram.index] ? <MachineView machine={model.machines[diagram.index]} /> : null;
    case "fanout": {
      const f = fanoutOf(model, diagram.system, diagram.event);
      return f ? <FanoutView fanout={f} /> : null;
    }
    case "data": {
      const sys = model.systems.find((s) => s.name === diagram.system);
      return sys ? <DataModelView model={model} system={sys} /> : null;
    }
  }
}

/** Emitters on the left, the event in the middle, everyone who reacts on the right. */
function FanoutView({ fanout }: { fanout: Fanout }) {
  const ROW = 64;
  const rows = Math.max(1, fanout.emitters.length, fanout.subscribers.length);
  const h = rows * ROW + 80;
  const W = 760;
  const mid = { x: W / 2, y: h / 2 };
  const y = (i: number, n: number) => mid.y + (i - (n - 1) / 2) * ROW;
  const node = (end: FanoutEnd, x: number, yy: number, side: "l" | "r") => (
    <g key={`${side}${end.label}`} className="fan-node is-link" data-goto={JSON.stringify(end)}>
      <rect x={x - 100} y={yy - 20} width={200} height={40} rx={8} />
      <text x={x} y={end.via ? yy - 4 : yy} textAnchor="middle" dominantBaseline="central">
        {end.label}
      </text>
      {end.via && (
        <text x={x} y={yy + 11} textAnchor="middle" className="flow-sub">
          {end.via}
        </text>
      )}
    </g>
  );
  return (
    <svg className="diagram fanout" width={W} height={h} role="img" aria-label={`Who raises and who handles ${fanout.event}`}>
      <defs>
        <marker id="fan-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="edge-arrow" />
        </marker>
      </defs>
      {fanout.emitters.map((e, i) => (
        <path key={`le${i}`} className="flow-link" d={`M${210},${y(i, fanout.emitters.length)} C${280},${y(i, fanout.emitters.length)} ${280},${mid.y} ${mid.x - 92},${mid.y}`} markerEnd="url(#fan-arrow)" />
      ))}
      {fanout.subscribers.map((e, i) => (
        <path key={`re${i}`} className="flow-link event" d={`M${mid.x + 92},${mid.y} C${W - 280},${mid.y} ${W - 280},${y(i, fanout.subscribers.length)} ${W - 210},${y(i, fanout.subscribers.length)}`} markerEnd="url(#fan-arrow)" />
      ))}
      <g className="fan-event">
        <path d={`M${mid.x - 90},${mid.y - 26} h164 l16,26 l-16,26 h-164 z`} />
        <text x={mid.x} y={mid.y - 6} textAnchor="middle" dominantBaseline="central">
          ⚡ {fanout.event}
        </text>
        <text x={mid.x} y={mid.y + 12} textAnchor="middle" className="flow-sub">
          {fanout.kind === "async-event" ? `async · ${fanout.strategy ?? "sequential"}` : "event"}
        </text>
      </g>
      {fanout.payload && (
        <text x={mid.x} y={mid.y + 46} textAnchor="middle" className="flow-sub">
          {`{ ${fanout.payload} }`}
        </text>
      )}
      {fanout.emitters.length === 0 && (
        <text x={110} y={mid.y} textAnchor="middle" className="flow-sub">
          no method emits it
        </text>
      )}
      {fanout.emitters.map((e, i) => node(e, 110, y(i, fanout.emitters.length), "l"))}
      {fanout.subscribers.length === 0 && (
        <text x={W - 110} y={mid.y} textAnchor="middle" className="flow-sub">
          nobody listens yet
        </text>
      )}
      {fanout.subscribers.map((e, i) => node(e, W - 110, y(i, fanout.subscribers.length), "r"))}
    </svg>
  );
}

/** The system a behavior belongs to (calls inside it are written relative to it). */
function behaviorSystem(model: SpecModel, flow: FlowLevel): System | undefined {
  if (flow.diagram.kind !== "behavior") return undefined;
  const target = model.behaviors[flow.diagram.index]?.target ?? "";
  return findSystem(model, undefined, target.split(".").slice(0, -1).join("."));
}

/** A system as written in a diagram: full path, local name relative to `from`, or a bare local name. */
function findSystem(model: SpecModel, from: System | undefined, ref: string): System | undefined {
  if (!ref) return undefined;
  for (let s = from; s; s = s.parent ? model.systems.find((x) => x.name === s!.parent) : undefined) {
    const hit = model.systems.find((x) => x.name === `${s!.name}.${ref}` || (x.parent === s!.parent && x.localName === ref));
    if (hit) return hit;
  }
  return model.systems.find((x) => x.name === ref) ?? model.systems.find((x) => x.name.endsWith(`.${ref}`) || x.localName === ref);
}

/** `call Port.method` → follow the port's connection to the system that serves it. */
function followCall(canvas: CanvasPresenter, model: SpecModel, from: System, target: string) {
  let parts = target.split(".");
  if (parts[0] === from.localName || parts[0] === from.name) parts = parts.slice(1);
  const [head, ...rest] = parts;
  const method = rest[rest.length - 1];
  const port = from.ports.find((p) => p.name === head);
  let dest: System | undefined;
  if (port) {
    const c = model.connections.find((x) => x.kind === "call" && x.from === `${from.name}.${port.name}`);
    dest = c ? model.systems.find((s) => s.name === c.to.split(".").slice(0, -1).join(".")) : undefined;
  } else dest = findSystem(model, from, parts.slice(0, -1).join(".")) ?? findSystem(model, from, head);
  if (!dest) return;
  if (method && allMethods(dest).some((m) => m.name === method)) canvas.select({ kind: "member", system: dest.name, category: "method", name: method });
  else canvas.select({ kind: "system", system: dest.name });
}

function followEmit(canvas: CanvasPresenter, model: SpecModel, from: System, event: string) {
  const owner = eventOwner(model, from, event);
  if (owner) canvas.openFlow(owner.system.name, "event", owner.event, { kind: "fanout", system: owner.system.name, event: owner.event });
}
