// Hex geometry and the map layout. Pure functions, no React.
//
// Systems are pointy-top hexagons on an axial grid. Inbound ports sit on the
// three left edges, outbound ports on the three right edges. Inside each
// system a honeycomb of flat-top cells shows its members: data at the core,
// methods around it, broadcasts at the rim.

import { type Emission, implementedMethods, type SpecModel, type System } from "@hexspec/lang";

export interface Point {
  x: number;
  y: number;
}

export interface Axial {
  q: number;
  r: number;
}

export const SYSTEM_RADIUS = 120;
const GRID_SIZE = SYSTEM_RADIUS * 1.9;
const SQRT3 = Math.sqrt(3);

export function hexCorners(c: Point, radius: number, flatTop = false): Point[] {
  const offset = flatTop ? 0 : -30;
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((60 * i + offset) * Math.PI) / 180;
    return { x: c.x + radius * Math.cos(a), y: c.y + radius * Math.sin(a) };
  });
}

export function hexPath(c: Point, radius: number, flatTop = false): string {
  return `${hexCorners(c, radius, flatTop)
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
    .join(" ")} Z`;
}

export function axialToPixel(a: Axial): Point {
  return { x: GRID_SIZE * SQRT3 * (a.q + a.r / 2), y: GRID_SIZE * 1.5 * a.r };
}

export function pixelToAxial(p: Point): Axial {
  const q = ((SQRT3 / 3) * p.x - (1 / 3) * p.y) / GRID_SIZE;
  const r = ((2 / 3) * p.y) / GRID_SIZE;
  return axialRound(q, r);
}

function axialRound(q: number, r: number): Axial {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq + 0, r: rr + 0 };
}

export function axialDistance(a: Axial, b: Axial): number {
  return (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
}

const DIRECTIONS: Axial[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

/** Cells in spiral order: center, then ring 1, ring 2, ... */
export function spiral(rings: number): Axial[] {
  const out: Axial[] = [{ q: 0, r: 0 }];
  for (let k = 1; k <= rings; k++) {
    let cell = { q: DIRECTIONS[4].q * k, r: DIRECTIONS[4].r * k };
    for (let side = 0; side < 6; side++) {
      for (let step = 0; step < k; step++) {
        out.push(cell);
        cell = { q: cell.q + DIRECTIONS[side].q, r: cell.r + DIRECTIONS[side].r };
      }
    }
  }
  return out;
}

const key = (a: Axial) => `${a.q},${a.r}`;

// ─── Members (honeycomb cells) ───────────────────────────────
export type MemberCategory = "system" | "data" | "enum" | "scalar" | "method" | Emission["kind"] | "machine";

export interface Member {
  category: MemberCategory;
  name: string;
}

const dedupe = (names: string[]) => [...new Set(names)];

export function systemMembers(system: System, model: SpecModel): Member[] {
  return [
    // Subsystems sit at the core of an orchestrator.
    ...system.children.map((c) => ({ category: "system" as const, name: c.slice(system.name.length + 1) })),
    ...system.types.map((t) => ({ category: t.kind, name: t.name })),
    // Only what the system implements: outbound port methods are calls it makes.
    ...dedupe(implementedMethods(system).map((m) => m.name)).map((name) => ({ category: "method" as const, name })),
    ...system.emissions.map((e) => ({ category: e.kind, name: e.name })),
    // A machine belongs to the system that owns the field it tracks (for System.Type.field).
    ...model.machines.filter((m) => m.for?.split(".").slice(0, -2).join(".") === system.name).map((m) => ({ category: "machine" as const, name: m.name })),
  ];
}

export interface Cell {
  center: Point;
  radius: number;
  member?: Member;
}

export function honeycomb(center: Point, members: Member[]): Cell[] {
  let rings = 0;
  while (1 + 3 * rings * (rings + 1) < members.length) rings++;
  const R = SYSTEM_RADIUS;
  const radius = rings === 0 ? R * 0.34 : Math.min((0.86 * R) / (SQRT3 * rings + SQRT3 / 2), (0.8 * R) / (1.5 * rings + 1));
  // Flat-top cells: neighbours sit at 30°, 90°, ... so the cluster's outline
  // is pointy-top, matching the system hexagon around it.
  return spiral(rings).map((a, i) => ({
    center: { x: center.x + radius * 1.5 * a.q * 1.04, y: center.y + radius * SQRT3 * (a.r + a.q / 2) * 1.04 },
    radius,
    member: members[i],
  }));
}

// ─── Ports ───────────────────────────────────────────────────
export interface PortAnchor {
  name: string;
  direction: "inbound" | "outbound";
  point: Point;
  /** Unit vector pointing away from the system, for labels and edge curves. */
  normal: Point;
}

/** Distribute ports along the three left (inbound) or right (outbound) edges. */
export function portAnchors(system: System, center: Point): PortAnchor[] {
  const corners = hexCorners(center, SYSTEM_RADIUS);
  // corner i is at angle 60i-30: 0 upper-right, 1 lower-right, 2 bottom,
  // 3 lower-left, 4 upper-left, 5 top.
  const right = [corners[5], corners[0], corners[1], corners[2]];
  const left = [corners[5], corners[4], corners[3], corners[2]];
  const out: PortAnchor[] = [];
  for (const direction of ["inbound", "outbound"] as const) {
    const ports = system.ports.filter((p) => p.direction === direction);
    const path = direction === "inbound" ? left : right;
    ports.forEach((p, i) => {
      // Keep ports off the top/bottom vertices: use the middle 80% of the path.
      const t = 0.1 + (0.8 * (i + 0.5)) / ports.length;
      const { point, normal } = alongPath(path, t, center);
      out.push({ name: p.name, direction, point, normal });
    });
  }
  return out;
}

function alongPath(path: Point[], t: number, center: Point): { point: Point; normal: Point } {
  const segment = Math.min(path.length - 2, Math.floor(t * (path.length - 1)));
  const local = t * (path.length - 1) - segment;
  const a = path[segment];
  const b = path[segment + 1];
  const point = { x: a.x + (b.x - a.x) * local, y: a.y + (b.y - a.y) * local };
  const mid = { x: (a.x + b.x) / 2 - center.x, y: (a.y + b.y) / 2 - center.y };
  const len = Math.hypot(mid.x, mid.y);
  return { point, normal: { x: mid.x / len, y: mid.y / len } };
}

// ─── Map layout ──────────────────────────────────────────────
export interface NodePlacement {
  /** system: a labelled hex on the top-level map. focus: the big hex being inspected. neighbor: something it connects to. */
  kind: "system" | "actor" | "focus" | "neighbor" | "stub";
  name: string;
  /** Unique key when one name appears twice (a stub is "<parent>.<port>"). Defaults to name. */
  id?: string;
  /** For a stub: the orchestrator's outbound port this system's calls leave through. */
  port?: string;
  cell: Axial;
  center: Point;
}

export interface Edge {
  from: string; // node name
  to: string;
  fromPort?: string;
  toPort?: string;
  kind: "call" | "event" | "actor";
  /** The node the edge ends at when it is not `to` itself (a port stub). */
  toNode?: string;
}

export const nodeId = (p: NodePlacement) => p.id ?? p.name;

/** The map shows the top level (scope null) or one focused system, drilled into from its parent. */
export type Scope = string | null;

const splitLast = (ref: string): [string, string] => {
  const i = ref.lastIndexOf(".");
  return [ref.slice(0, i), ref.slice(i + 1)];
};

/**
 * Which node stands for a system at this scope: itself if it lives here, the
 * enclosing system that does if it is nested deeper, or the scope's own
 * boundary. `exact` says whether port names still apply.
 */
export function visibleNode(model: SpecModel, scope: Scope, systemName: string): { node: string; exact: boolean } | null {
  if (systemName === scope) return { node: systemName, exact: true };
  for (let s = model.systems.find((x) => x.name === systemName); s; s = s.parent ? model.systems.find((x) => x.name === s!.parent) : undefined) {
    if ((s.parent ?? null) === scope) return { node: s.name, exact: s.name === systemName };
  }
  return null;
}

/** Edges at a scope: `connect` statements plus actor → system calls found in sequences (top level only). */
export function mapEdges(model: SpecModel, scope: Scope = null): Edge[] {
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const push = (e: Edge) => {
    const k = `${e.from}.${e.fromPort}>${e.to}.${e.toPort}:${e.kind}`;
    if (seen.has(k)) return;
    seen.add(k);
    edges.push(e);
  };
  for (const c of model.connections) {
    const [fs, fromPort] = splitLast(c.from);
    const [ts, toPort] = splitLast(c.to);
    const a = visibleNode(model, scope, fs);
    const b = visibleNode(model, scope, ts);
    if (!a || !b || a.node === b.node) continue;
    push({ from: a.node, to: b.node, fromPort: a.exact ? fromPort : undefined, toPort: b.exact ? toPort : undefined, kind: c.kind });
  }
  if (scope !== null) return edges;
  const actors = new Set(model.actors.map((a) => a.name));
  const visit = (steps: SpecModel["sequences"][number]["steps"]) => {
    for (const s of steps) {
      if (s.kind === "message" && s.message === "call" && actors.has(s.from)) {
        const [sysName, methodName] = splitLast(s.to);
        const sys = model.systems.find((x) => x.name === sysName);
        const node = sys && visibleNode(model, scope, sys.name);
        const port = sys?.ports.find((p) => p.direction === "inbound" && p.methods.some((m) => m.name === methodName));
        if (node) push({ from: s.from, to: node.node, toPort: node.exact ? port?.name : undefined, kind: "actor" });
      } else if (s.kind === "alt") s.branches.forEach((b) => visit(b.steps));
      else if (s.kind === "loop") visit(s.steps);
    }
  };
  model.sequences.forEach((s) => visit(s.steps));
  return edges;
}

/**
 * Place systems and actors on the grid. Pinned cells (from the layout file)
 * win; everything else is placed greedily, near the things it connects to,
 * with callees to the right of callers, actors on the left and external
 * systems pushed outward.
 */
export function layoutMap(model: SpecModel, pinned: Record<string, Axial>, scope: Scope = null): NodePlacement[] {
  const edges = mapEdges(model, scope);
  const nodes = [
    ...model.systems.filter((s) => (s.parent ?? null) === scope).map((s) => ({ kind: "system" as const, name: s.name, external: s.external })),
    ...(scope === null ? model.actors : []).map((a) => ({ kind: "actor" as const, name: a.name, external: false })),
  ];
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }

  const placed = new Map<string, Axial>();
  const taken = new Set<string>();
  for (const n of nodes) {
    const p = pinned[n.name];
    if (p && !taken.has(key(p))) {
      placed.set(n.name, p);
      taken.add(key(p));
    }
  }

  const order = nodes
    .filter((n) => !placed.has(n.name))
    .sort((a, b) => Number(a.kind === "actor") - Number(b.kind === "actor") || Number(a.external) - Number(b.external) || (degree.get(b.name) ?? 0) - (degree.get(a.name) ?? 0));

  const candidates = spiral(Math.max(2, Math.ceil(Math.sqrt(nodes.length)) + 2));
  for (const n of order) {
    let best: Axial | undefined;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      if (taken.has(key(c))) continue;
      const px = axialToPixel(c);
      let score = axialDistance(c, { q: 0, r: 0 }) * (n.external ? -0.4 : 0.6);
      if (n.kind === "actor") score += px.x / GRID_SIZE; // actors drift left
      for (const e of edges) {
        // Inside an orchestrator: its inbound boundary is on the left, outbound on the right.
        if (e.from === scope && e.to === n.name) score += (px.x / GRID_SIZE) * 0.8;
        if (e.to === scope && e.from === n.name) score -= (px.x / GRID_SIZE) * 0.8;
        const other = e.from === n.name ? e.to : e.to === n.name ? e.from : undefined;
        const at = other && placed.get(other);
        if (!at) continue;
        score += axialDistance(c, at) * 2;
        const dx = (px.x - axialToPixel(at).x) / GRID_SIZE;
        // Callee to the right of caller; caller to the left of callee.
        if (e.from === n.name && dx > 0) score += 1.5;
        if (e.to === n.name && dx < 0) score += 1.5;
      }
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) break;
    placed.set(n.name, best);
    taken.add(key(best));
  }

  return nodes
    .filter((n) => placed.has(n.name))
    .map((n) => {
      const cell = placed.get(n.name)!;
      return { kind: n.kind, name: n.name, cell, center: axialToPixel(cell) };
    });
}

export const COMPACT_RADIUS = 78;
export const NEIGHBOR_RADIUS = 58;
/** The big hex of a focused system. */
export const FOCUS_RADIUS = 220;

/** Top-level hexes grow a little with how much they hold. */
export function compactRadius(system: System, model: SpecModel): number {
  return 64 + Math.min(systemMembers(system, model).length, 10) * 3.6;
}

/**
 * Edges of the focused system, taken from the level it lives on: its callers
 * and callees (or its orchestrator's boundary) as neighbors, attached to its ports.
 */
export function focusEdges(model: SpecModel, scope: string): Edge[] {
  const parent = model.systems.find((s) => s.name === scope)?.parent ?? null;
  const edges = mapEdges(model, parent).filter((e) => e.from === scope || e.to === scope);
  // Callers sit on the left, callees on the right. Something on both sides gets a node on each,
  // so no line has to run back behind the big hex.
  const callers = new Set(edges.filter((e) => e.to === scope).map((e) => e.from));
  return edges.map((e) => {
    let toNode: string | undefined;
    // Calls leaving through the orchestrator's own outbound port end at that port (an interface, not a system).
    if (e.from === scope && e.to === parent && e.toPort) toNode = `${parent}.${e.toPort}`;
    else if (e.from === scope && callers.has(e.to)) toNode = `${e.to}:out`;
    return { ...e, fromPort: e.from === scope ? e.fromPort : undefined, toPort: e.to === scope ? e.toPort : undefined, toNode };
  });
}

/** The focused system at the origin; whatever calls into it on the left, whatever it calls on the right. */
export function focusLayout(model: SpecModel, scope: string): NodePlacement[] {
  const out: NodePlacement[] = [{ kind: "focus", name: scope, cell: { q: 0, r: 0 }, center: { x: 0, y: 0 } }];
  // The orchestrator is drawn once on the left, as the caller. What the focused system
  // calls through it is unknown from here: each such outbound port is its own stub on the right.
  const left: string[] = [];
  const right: { name: string; port?: string; id?: string }[] = [];
  const seen = new Set<string>();
  for (const e of focusEdges(model, scope)) {
    const other = e.from === scope ? e.to : e.from;
    const key = e.toNode ?? other;
    if (seen.has(key)) continue;
    seen.add(key);
    if (e.toNode?.endsWith(":out")) right.push({ name: other, id: e.toNode });
    else if (e.toNode) right.push({ name: other, port: e.toNode.slice(other.length + 1) });
    else if (e.to === scope) left.push(other);
    else right.push({ name: other });
  }
  const column = (items: { name: string; port?: string; id?: string }[], x: number) =>
    items.forEach(({ name, port, id }, i) => {
      const y = (i - (items.length - 1) / 2) * NEIGHBOR_RADIUS * (port ? 1.9 : 2.6);
      if (port) return out.push({ kind: "stub", name, id: `${name}.${port}`, port, cell: { q: 0, r: 0 }, center: { x, y } });
      const actor = model.actors.some((a) => a.name === name);
      out.push({ kind: actor ? "actor" : "neighbor", name, id, cell: { q: 0, r: 0 }, center: { x, y } });
    });
  const reach = FOCUS_RADIUS * 0.866 + 170;
  column(left.map((name) => ({ name })), -reach);
  column(right, reach);
  return out;
}

// ─── Focus honeycomb ─────────────────────────────────────────
// One honeycomb fills the focused system's hex. Its outer ring is the rim:
// left side = inbound ports, right = outbound ports, top = event broadcasts,
// bottom = signals. The hex outline runs through the rim cells' centres, so
// they straddle the line. Inner rings hold everything else. Rings are added,
// and every cell shrinks, until each side has a slot for each of its items.

export type RimSide = "left" | "right" | "top" | "bottom" | "inside";

export interface FocusCell {
  center: Point;
  side: RimSide;
  member?: Member;
  port?: { name: string; direction: "inbound" | "outbound" };
}

export interface FocusHoneycomb {
  rings: number;
  /** Cell circumradius (flat-top cells). */
  radius: number;
  cells: FocusCell[];
}

const MAX_RINGS = 24;
const CELL_GAP = 1.04;

export function memberSide(m: Member): RimSide {
  if (m.category === "event" || m.category === "async-event") return "top";
  if (m.category === "signal" || m.category === "derived") return "bottom";
  return "inside";
}

/** Slots each side offers with N rings. */
export function rimCapacity(n: number): Record<RimSide, number> {
  return { left: n + 1, right: n + 1, top: 2 * n - 1, bottom: 2 * n - 1, inside: 1 + 3 * n * (n - 1) };
}

export function focusHoneycomb(system: System, model: SpecModel, center: Point, outline = FOCUS_RADIUS): FocusHoneycomb {
  const members = systemMembers(system, model);
  const items: Record<RimSide, FocusCell[]> = { left: [], right: [], top: [], bottom: [], inside: [] };
  for (const p of system.ports) {
    const side = p.direction === "inbound" ? "left" : "right";
    items[side].push({ center, side, port: { name: p.name, direction: p.direction } });
  }
  for (const m of members) {
    const side = memberSide(m);
    items[side].push({ center, side, member: m });
  }

  // At least 2 rings so the rim reads as a band around an interior.
  let n = 2;
  const fits = (k: number) => (Object.keys(items) as RimSide[]).every((side) => items[side].length <= rimCapacity(k)[side]);
  while (n < MAX_RINGS && !fits(n)) n++;

  const radius = outline / (SQRT3 * n * CELL_GAP);
  const pos = (a: Axial): Point => ({ x: center.x + radius * 1.5 * a.q * CELL_GAP, y: center.y + radius * SQRT3 * (a.r + a.q / 2) * CELL_GAP });

  const ring = spiral(n).filter((a) => Math.max(Math.abs(a.q), Math.abs(a.r), Math.abs(a.q + a.r)) === n).map((a) => ({ a, p: pos(a) }));
  const slots: Record<RimSide, Point[]> = {
    left: ring.filter((c) => c.a.q === -n).map((c) => c.p).sort((a, b) => a.y - b.y),
    right: ring.filter((c) => c.a.q === n).map((c) => c.p).sort((a, b) => a.y - b.y),
    top: ring.filter((c) => Math.abs(c.a.q) !== n && c.p.y < center.y).map((c) => c.p).sort((a, b) => a.x - b.x),
    bottom: ring.filter((c) => Math.abs(c.a.q) !== n && c.p.y > center.y).map((c) => c.p).sort((a, b) => a.x - b.x),
    inside: spiral(n - 1).map(pos),
  };

  const cells: FocusCell[] = [];
  for (const side of Object.keys(slots) as RimSide[]) {
    const list = items[side];
    const sl = slots[side];
    // Centre a side's items in its slots; the middle fills from the core out.
    const first = side === "inside" ? 0 : Math.floor((sl.length - list.length) / 2);
    sl.forEach((p, k) => {
      const item = list[k - first];
      cells.push(item ? { ...item, center: p } : { center: p, side });
    });
  }
  return { rings: n, radius, cells };
}

/** Where edges attach to a focused system's ports: the port cell's outer point. */
export function focusPortAnchors(comb: FocusHoneycomb): PortAnchor[] {
  return comb.cells
    .filter((c) => c.port)
    .map((c) => {
      const inbound = c.port!.direction === "inbound";
      return {
        name: c.port!.name,
        direction: c.port!.direction,
        point: { x: c.center.x + (inbound ? -comb.radius : comb.radius), y: c.center.y },
        normal: { x: inbound ? -1 : 1, y: 0 },
      };
    });
}
