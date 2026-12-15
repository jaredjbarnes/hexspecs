import { implementedMethods, type SpecModel, type System } from "@hexspec/lang";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSignalValue } from "../hooks/use_signal_value";
import {
  COMPACT_RADIUS,
  compactRadius,
  type Edge,
  FOCUS_RADIUS,
  type FocusCell,
  type FocusHoneycomb,
  focusEdges,
  focusHoneycomb,
  focusPortAnchors,
  hexPath,
  mapEdges,
  nodeId,
  NEIGHBOR_RADIUS,
  type NodePlacement,
  type Point,
  type PortAnchor,
} from "../layout/hex";
import type { CanvasPresenter, Selection } from "../presenters/canvas_presenter";
import { CATEGORY_GLYPH, CATEGORY_LABEL } from "./categories";

const ACTOR_RADIUS = 34;
/** On-screen cell radius (px) from which whole names are shown, wrapped. */
const FULL_NAME_PX = 58;

interface Props {
  canvas: CanvasPresenter;
  model: SpecModel;
  /** Double-click: show the construct in the spec source. */
  onReveal?: (selection: Selection) => void;
}

interface Hover {
  text: string;
  at: Point; // world
  r: number;
}

/**
 * The map has two kinds of view:
 *  - top level: every root system as a labelled hex, wired by their connections;
 *  - focus: one system as a big hex. One honeycomb fills it; its outer ring is
 *    the rim (inbound ports left, outbound right, events top, signals bottom),
 *    straddling the outline, and the inner rings hold everything else.
 * Clicking a subsystem or neighbor focuses that instead; clicking a selected
 * member again opens its diagram.
 */
export function HexCanvas({ canvas, model, onReveal }: Props) {
  const viewport = useSignalValue(canvas.viewportBroadcast);
  const placements = useSignalValue(canvas.placementsBroadcast);
  const selection = useSignalValue(canvas.selectionBroadcast);
  const drag = useSignalValue(canvas.dragBroadcast);
  const scope = useSignalValue(canvas.scopeBroadcast);
  const hostRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  // Resize, wheel zoom (non-passive to prevent page scroll), Backspace/Escape to go up.
  useEffect(() => {
    const host = hostRef.current!;
    const ro = new ResizeObserver(() => canvas.setSize(host.clientWidth, host.clientHeight));
    ro.observe(host);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = host.getBoundingClientRect();
      canvas.zoomAt({ x: e.clientX - rect.left, y: e.clientY - rect.top }, Math.exp(-e.deltaY * 0.0015));
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, .monaco-editor, [contenteditable]")) return;
      if (e.key === "Backspace" || e.key === "Escape") canvas.up();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      ro.disconnect();
      host.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, [canvas]);

  const systemsByName = useMemo(() => new Map(model.systems.map((s) => [s.name, s])), [model]);

  // Positions after applying an in-progress drag.
  const centers = useMemo(() => {
    const m = new Map<string, Point>();
    for (const p of placements) m.set(nodeId(p), drag?.name === p.name ? drag.at : p.center);
    return m;
  }, [placements, drag]);

  const radii = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of placements) {
      const sys = systemsByName.get(p.name);
      if (p.kind === "stub") {
        m.set(nodeId(p), STUB_W / 2);
        continue;
      }
      m.set(nodeId(p), p.kind === "focus" ? FOCUS_RADIUS : p.kind === "neighbor" ? NEIGHBOR_RADIUS : p.kind === "actor" ? ACTOR_RADIUS : sys ? compactRadius(sys, model) : COMPACT_RADIUS);
    }
    return m;
  }, [placements, systemsByName, model]);

  const focus = placements.find((p) => p.kind === "focus");
  const focusSystem = focus ? systemsByName.get(focus.name) : undefined;
  const comb = useMemo(() => (focus && focusSystem ? focusHoneycomb(focusSystem, model, focus.center) : null), [focus, focusSystem, model]);

  // Only the focused system shows its ports.
  const anchors = useMemo(() => {
    const m = new Map<string, PortAnchor[]>();
    if (comb && focusSystem) m.set(focusSystem.name, focusPortAnchors(comb));
    return m;
  }, [comb, focusSystem]);

  const edges = useMemo(
    () => (scope === null ? mapEdges(model, null).map((e) => ({ ...e, fromPort: undefined, toPort: undefined })) : focusEdges(model, scope)),
    [model, scope],
  );

  // ─── Pointer handling: pan the background, drag nodes (top level only) ──
  const gesture = useRef<{ kind: "pan" | "node"; name?: string; last: Point; moved: boolean; onClick?: () => void } | null>(null);

  const local = (e: React.PointerEvent): Point => {
    const rect = hostRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const target = (e.target as Element).closest("[data-node]") as HTMLElement | null;
    const clickable = (e.target as Element).closest("[data-select]") as HTMLElement | null;
    const sel = clickable ? (JSON.parse(clickable.dataset.select!) as Selection) : null;
    gesture.current = {
      kind: target ? "node" : "pan",
      name: target?.dataset.node,
      last: local(e),
      moved: false,
      // Clicking empty space at a focus level keeps the focus, just shows the system's details.
      onClick: () => canvas.activate(sel ?? (scope ? { kind: "system", system: scope } : null)),
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const p = local(e);
    const dx = p.x - g.last.x;
    const dy = p.y - g.last.y;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    g.last = p;
    setHover(null);
    if (g.kind === "pan" || scope !== null) canvas.panBy(dx, dy);
    else if (g.name) canvas.dragMove(g.name, canvas.toWorld(p));
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (!g.moved) g.onClick?.();
    else if (g.kind === "node") canvas.dragEnd();
  };

  return (
    <div
      ref={hostRef}
      className={`hex-canvas${scope ? " is-focused" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={(e) => {
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-select]") as HTMLElement | null;
        if (el && onReveal) onReveal(JSON.parse(el.dataset.select!) as Selection);
      }}
    >
      <svg width="100%" height="100%" role="img" aria-label="System map">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="edge-arrow" />
          </marker>
        </defs>
        <g transform={`translate(${viewport.x},${viewport.y}) scale(${viewport.scale})`}>
          {drag && <path d={hexPath(drag.at, COMPACT_RADIUS)} className="drop-target" />}
          <g className="edges">
            {edges.map((e, i) => (
              <EdgePath key={`${e.from}-${e.to}-${i}`} edge={e} centers={centers} radii={radii} anchors={anchors} selection={selection} />
            ))}
          </g>
          {placements.map((p) => {
            const center = centers.get(nodeId(p))!;
            if (p.kind === "stub") return <PortStub key={nodeId(p)} placement={p} center={center} selected={selection?.kind === "port" && selection.system === p.name && selection.port === p.port} />;
            if (p.kind === "actor") return <ActorNode key={p.name} placement={p} center={center} selected={selection?.kind === "actor" && selection.actor === p.name} />;
            const system = systemsByName.get(p.name);
            if (!system) return null;
            if (p.kind === "focus" && comb)
              return <FocusNode key={p.name} system={system} center={center} comb={comb} selection={selection} scale={viewport.scale} onHover={setHover} />;
            return (
              <CompactNode
                key={nodeId(p)}
                system={system}
                center={center}
                radius={radii.get(p.name)!}
                neighbor={p.kind === "neighbor"}
                isParent={p.kind === "neighbor" && systemsByName.get(scope ?? "")?.parent === system.name}
                draggable={scope === null}
                dragging={drag?.name === p.name}
              />
            );
          })}
        </g>
      </svg>
      {hover && (
        <div
          className="hex-tooltip"
          style={{ left: viewport.x + hover.at.x * viewport.scale, top: viewport.y + (hover.at.y - hover.r * 0.9) * viewport.scale }}
          role="tooltip"
        >
          {hover.text}
        </div>
      )}
      <div className="hex-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => canvas.zoomBy(1 / 1.25)} aria-label="Zoom out">
          −
        </button>
        <span>{Math.round(viewport.scale * 100)}%</span>
        <button type="button" onClick={() => canvas.zoomBy(1.25)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => canvas.fit()} title="Fit to window">
          Fit
        </button>
      </div>
      {placements.length === 0 && (
        <div className="hex-canvas-empty">
          No systems yet. Add a <code>system</code> block to a .hex file.
        </div>
      )}
      {scope === null ? (
        <div className="hex-hint">Click a system to open it</div>
      ) : (
        <div className="hex-legend">
          <span className="hex-legend-item">
            <Swatch className="cell cell-port-inbound" /> inbound
          </span>
          <span className="hex-legend-item">
            <Swatch className="cell cell-port-outbound" /> outbound
          </span>
          {(["system", "data", "method", "event", "signal", "runner", "machine"] as const).map((c) => (
            <span key={c} className="hex-legend-item">
              <Swatch className={`cell cell-${c}`} />
              {CATEGORY_LABEL[c]}
            </span>
          ))}
          <span className="hex-legend-note">click a selected cell again to open its diagram</span>
        </div>
      )}
    </div>
  );
}

function Swatch({ className }: { className: string }) {
  return (
    <svg width="14" height="14" viewBox="-8 -8 16 16" aria-hidden="true">
      <path d={hexPath({ x: 0, y: 0 }, 7, true)} className={className} />
    </svg>
  );
}

/** A system as a labelled hex: the top-level map, and the neighbors around a focused system. */
function CompactNode(props: { system: System; center: Point; radius: number; neighbor: boolean; isParent: boolean; draggable: boolean; dragging: boolean }) {
  const { system, center, radius, neighbor, isParent, draggable, dragging } = props;
  const sel: Selection = { kind: "system", system: system.name };
  const methods = implementedMethods(system).length;
  const events = system.emissions.filter((e) => e.kind === "event" || e.kind === "async-event").length;
  const summary = [
    system.children.length && `${system.children.length} system${system.children.length > 1 ? "s" : ""}`,
    methods && `${methods} method${methods > 1 ? "s" : ""}`,
    events && `${events} event${events > 1 ? "s" : ""}`,
  ].filter(Boolean) as string[];
  const label = isParent ? `↑ ${system.localName}` : neighbor && system.parent ? system.localName : system.name;
  const fontSize = neighbor ? 15 : Math.min(20, radius * 0.24);
  return (
    <g
      className={`compact${neighbor ? " is-neighbor" : ""}${system.external ? " is-external" : ""}${system.children.length ? " is-orchestrator" : ""}${dragging ? " is-dragging" : ""}`}
      data-node={draggable ? system.name : undefined}
      data-select={JSON.stringify(sel)}
    >
      <path d={hexPath(center, radius)} className="compact-hex">
        <title>{`${system.external ? "external " : ""}system ${system.name}${system.description ? `\n${system.description}` : ""}\nClick to open`}</title>
      </path>
      {system.children.length > 0 && <path d={hexPath(center, radius - 8)} className="compact-inner" />}
      <text x={center.x} y={center.y - (neighbor ? 0 : 7)} className="compact-name" textAnchor="middle" dominantBaseline="central" style={{ fontSize }}>
        {abbreviate(label, neighbor ? 14 : 18)}
      </text>
      {!neighbor && summary.length > 0 && (
        <text x={center.x} y={center.y + 16} className="compact-summary" textAnchor="middle">
          {summary.slice(0, 2).join(" · ")}
        </text>
      )}
      {system.external && !neighbor && (
        <text x={center.x} y={center.y + radius + 18} className="system-tag" textAnchor="middle">
          external
        </text>
      )}
    </g>
  );
}

/** The system being inspected: one honeycomb, rim straddling the outline. */
function FocusNode(props: { system: System; center: Point; comb: FocusHoneycomb; selection: Selection | null; scale: number; onHover: (h: Hover | null) => void }) {
  const { system, center, comb, selection, scale, onHover } = props;
  const selected = selection?.kind === "system" && selection.system === system.name;
  const sysSel: Selection = { kind: "system", system: system.name };
  const r = comb.radius;

  const hoverProps = (text: string, cell: FocusCell) => ({
    onPointerEnter: () => onHover({ text, at: cell.center, r }),
    onPointerLeave: () => onHover(null),
  });

  return (
    <g className={`system focus${system.external ? " is-external" : ""}${selected ? " is-selected" : ""}`}>
      <path d={hexPath(center, FOCUS_RADIUS)} className="system-hex" data-select={JSON.stringify(sysSel)}>
        <title>{`${system.external ? "external " : ""}system ${system.name}${system.description ? `\n${system.description}` : ""}`}</title>
      </path>
      <text x={center.x} y={center.y - FOCUS_RADIUS - r - 16} className="system-name" textAnchor="middle">
        {system.localName}
      </text>
      {system.description && (
        <text x={center.x} y={center.y + FOCUS_RADIUS + r + 26} className="system-tag" textAnchor="middle">
          {abbreviate(system.description, 70)}
        </text>
      )}
      {comb.cells.map((cell, i) => {
        if (cell.port) {
          const { name, direction } = cell.port;
          const portSel: Selection = { kind: "port", system: system.name, port: name };
          const isSel = selection?.kind === "port" && selection.system === system.name && selection.port === name;
          return (
            <g key={`port-${name}`} className={`cell-group port-cell${isSel ? " is-selected" : ""}`} data-select={JSON.stringify(portSel)} {...hoverProps(`${direction} port ${name}`, cell)}>
              <path d={hexPath(cell.center, r * 0.95, true)} className={`cell cell-port-${direction}`} />
              <CellLabel center={cell.center} r={r} scale={scale} glyph={direction === "inbound" ? "→ in" : "out →"} name={name} dark />
            </g>
          );
        }
        const m = cell.member;
        if (!m) return <path key={`empty-${i}`} d={hexPath(cell.center, r * 0.95, true)} className="cell cell-empty" data-select={JSON.stringify(sysSel)} />;
        // A subsystem cell drills into that system; any other cell shows the member.
        const memberSel: Selection =
          m.category === "system" ? { kind: "system", system: `${system.name}.${m.name}` } : { kind: "member", system: system.name, category: m.category, name: m.name };
        const isSel = selection?.kind === "member" && selection.system === system.name && selection.name === m.name && selection.category === m.category;
        const text = m.category === "system" ? `system ${m.name} · click to open` : `${CATEGORY_LABEL[m.category]} ${m.name}${isSel ? " · click again for its diagram" : ""}`;
        return (
          <g
            key={`${m.category}-${m.name}`}
            className={`cell-group${isSel ? " is-selected" : ""}${m.category === "system" ? " is-subsystem" : ""}`}
            data-select={JSON.stringify(memberSel)}
            {...hoverProps(text, cell)}
          >
            <path d={hexPath(cell.center, r * 0.95, true)} className={`cell cell-${m.category}`} />
            <CellLabel center={cell.center} r={r} scale={scale} glyph={CATEGORY_GLYPH[m.category]} name={m.name} />
          </g>
        );
      })}
    </g>
  );
}

/**
 * A cell's label: always the type glyph; the name truncated to fit, or whole
 * and wrapped once the cell is big enough on screen. Hover shows the full name.
 */
function CellLabel({ center, r, scale, glyph, name, dark }: { center: Point; r: number; scale: number; glyph: string; name: string; dark?: boolean }) {
  const screen = r * scale;
  const cls = dark ? "cell-text is-dark" : "cell-text";
  if (screen < 16) {
    return (
      <text x={center.x} y={center.y} className={cls} textAnchor="middle" dominantBaseline="central" style={{ fontSize: r * 0.7 }}>
        {glyph.length > 2 ? glyph.replace(/[^→]/g, "").slice(0, 1) || glyph.slice(0, 1) : glyph}
      </text>
    );
  }
  const font = Math.max(r * 0.2, Math.min(r * 0.3, 13 / scale));
  const width = r * 1.6;
  const perLine = Math.max(3, Math.floor(width / (font * 0.6)));
  const lines = screen >= FULL_NAME_PX ? wrapName(name, perLine).slice(0, 3) : [abbreviate(name, perLine)];
  const lh = font * 1.15;
  const top = center.y - ((lines.length - 1) * lh) / 2 + font * 0.45;
  return (
    <g className={cls}>
      <text x={center.x} y={top - font * 1.15} textAnchor="middle" dominantBaseline="central" className="cell-glyph-small" style={{ fontSize: font * 0.95 }}>
        {glyph}
      </text>
      <text x={center.x} y={top} textAnchor="middle" dominantBaseline="central" className="cell-name" style={{ fontSize: font }}>
        {lines.map((l, i) => (
          <tspan key={i} x={center.x} dy={i === 0 ? 0 : lh}>
            {l}
          </tspan>
        ))}
      </text>
    </g>
  );
}

/** Break a name into lines at camelCase/underscore boundaries, then by length. */
function wrapName(name: string, perLine: number): string[] {
  const parts = name.split(/(?<=[a-z0-9])(?=[A-Z])|_/);
  const lines: string[] = [];
  let line = "";
  for (const p of parts) {
    if (line && (line + p).length > perLine) {
      lines.push(line);
      line = p;
    } else line += p;
    while (line.length > perLine) {
      lines.push(line.slice(0, perLine));
      line = line.slice(perLine);
    }
  }
  if (line) lines.push(line);
  return lines;
}

const STUB_W = 132;
const STUB_H = 46;

/**
 * An outbound port of the orchestrator around this system: an interface whose
 * implementation is unknown from here. Drawn as an open socket, not a system.
 */
function PortStub({ placement, center, selected }: { placement: NodePlacement; center: Point; selected: boolean }) {
  const sel: Selection = { kind: "port", system: placement.name, port: placement.port! };
  const x = center.x - STUB_W / 2;
  const y = center.y - STUB_H / 2;
  const owner = placement.name.split(".").pop();
  return (
    <g className={`port-stub${selected ? " is-selected" : ""}`} data-select={JSON.stringify(sel)}>
      <title>{`${placement.name}.${placement.port}: an outbound port of ${owner}; whatever implements it is outside this view`}</title>
      <path className="port-stub-shape" d={`M${x},${y} H${x + STUB_W - 16} L${x + STUB_W},${center.y} L${x + STUB_W - 16},${y + STUB_H} H${x} Z`} />
      <text x={center.x - 6} y={center.y - 6} textAnchor="middle" className="port-stub-name">
        {placement.port}
      </text>
      <text x={center.x - 6} y={center.y + 11} textAnchor="middle" className="port-stub-owner">
        out of {owner}
      </text>
    </g>
  );
}

function ActorNode({ placement, center, selected }: { placement: NodePlacement; center: Point; selected: boolean }) {
  const sel: Selection = { kind: "actor", actor: placement.name };
  return (
    <g className={`actor${selected ? " is-selected" : ""}`} data-node={placement.name} data-select={JSON.stringify(sel)}>
      <circle cx={center.x} cy={center.y} r={ACTOR_RADIUS} className="actor-circle" />
      <circle cx={center.x} cy={center.y - 8} r={7} className="actor-glyph" />
      <path d={`M${center.x - 13},${center.y + 16} Q${center.x},${center.y - 6} ${center.x + 13},${center.y + 16}`} className="actor-glyph" />
      <text x={center.x} y={center.y + ACTOR_RADIUS + 18} textAnchor="middle" className="system-name">
        {placement.name}
      </text>
    </g>
  );
}

function EdgePath(props: { edge: Edge; centers: Map<string, Point>; radii: Map<string, number>; anchors: Map<string, PortAnchor[]>; selection: Selection | null }) {
  const { edge, centers, radii, anchors, selection } = props;
  const fromC = centers.get(edge.from);
  const toKey = edge.toNode ?? edge.to;
  const toC = centers.get(toKey);
  if (!fromC || !toC) return null;

  const end = (name: string, port: string | undefined, c: Point, toward: Point): { p: Point; n: Point } => {
    const a = port ? anchors.get(name)?.find((x) => x.name === port) : undefined;
    if (a) return { p: { x: a.point.x + a.normal.x * 4, y: a.point.y }, n: a.normal };
    const d = Math.hypot(toward.x - c.x, toward.y - c.y) || 1;
    const n = { x: (toward.x - c.x) / d, y: (toward.y - c.y) / d };
    const r = (radii.get(name) ?? COMPACT_RADIUS) * 0.92;
    return { p: { x: c.x + n.x * r, y: c.y + n.y * r }, n };
  };
  const a = end(edge.from, edge.fromPort, fromC, toC);
  const toStub = edge.toNode != null && !edge.toNode.endsWith(":out");
  const b = toStub ? { p: { x: toC.x - STUB_W / 2 - 3, y: toC.y }, n: { x: -1, y: 0 } } : end(toKey, edge.toPort, toC, fromC);
  const pull = Math.max(60, Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y) * 0.4);
  const d = `M${a.p.x},${a.p.y} C${a.p.x + a.n.x * pull},${a.p.y + a.n.y * pull} ${b.p.x + b.n.x * pull},${b.p.y + b.n.y * pull} ${b.p.x},${b.p.y}`;
  const touches = selection != null && "system" in selection && (selection.system === edge.from || selection.system === edge.to);
  return (
    <path d={d} className={`edge edge-${edge.kind}${touches ? " is-related" : ""}`} markerEnd="url(#arrow)">
      <title>{`${edge.from}${edge.fromPort ? `.${edge.fromPort}` : ""} ${edge.kind === "event" ? "~>" : "->"} ${edge.to}${edge.toPort ? `.${edge.toPort}` : ""}`}</title>
    </path>
  );
}

function abbreviate(s: string, max: number) {
  return s.length <= max ? s : `${s.slice(0, Math.max(1, max - 1))}…`;
}
