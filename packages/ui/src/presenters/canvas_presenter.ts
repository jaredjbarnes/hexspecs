import type { SpecModel } from "@hexspec/lang";
import { type IBroadcast, type ISubscription, Signal } from "@j13b/state";
import { type Axial, FOCUS_RADIUS, NEIGHBOR_RADIUS, focusLayout, layoutMap, type MemberCategory, type NodePlacement, pixelToAxial, type Point, type Scope, SYSTEM_RADIUS } from "../layout/hex";
import { type DiagramRef, diagramsFor } from "../layout/diagrams";
import type { WorkspacePresenter } from "./workspace_presenter";

/** A diagram opened from a member: one level below the focused system. */
export interface FlowLevel {
  system: string;
  category: MemberCategory;
  member: string;
  diagram: DiagramRef;
}

/** Selections are by name so they survive re-parsing. */
export type Selection =
  | { kind: "system"; system: string }
  | { kind: "member"; system: string; category: MemberCategory; name: string }
  | { kind: "port"; system: string; port: string }
  | { kind: "actor"; actor: string };

export interface Viewport {
  x: number; // screen offset of world origin
  y: number;
  scale: number;
}

const MIN_SCALE = 0.2;
const MAX_SCALE = 6;

export class CanvasPresenter {
  private _selectionSignal = new Signal<Selection | null>(null);
  /** null = the top-level map; otherwise the system being inspected (drilled into). */
  private _scopeSignal = new Signal<Scope>(null);
  private _flowSignal = new Signal<FlowLevel | null>(null);
  private _viewportSignal = new Signal<Viewport>({ x: 0, y: 0, scale: 1 });
  private _placementsSignal = new Signal<NodePlacement[]>([]);
  private _dragSignal = new Signal<{ name: string; at: Point } | null>(null);
  private _subscriptions: ISubscription<unknown>[] = [];
  private _size = { width: 800, height: 600 };
  private _fitted = false;
  private _shownNames = "";
  /** Until the user pans or zooms, keep the map fitted to the window. */
  private _userMoved = false;

  constructor(private _workspace: WorkspacePresenter) {
    const relayout = () => this._relayout();
    this._subscriptions.push(
      _workspace.modelBroadcast.subscribe(relayout) as ISubscription<unknown>,
      _workspace.layoutBroadcast.subscribe(relayout) as ISubscription<unknown>,
    );
    this._relayout();
  }

  get selectionBroadcast(): IBroadcast<Selection | null> {
    return this._selectionSignal.broadcast;
  }
  get flowBroadcast(): IBroadcast<FlowLevel | null> {
    return this._flowSignal.broadcast;
  }
  get scopeBroadcast(): IBroadcast<Scope> {
    return this._scopeSignal.broadcast;
  }
  get viewportBroadcast(): IBroadcast<Viewport> {
    return this._viewportSignal.broadcast;
  }
  get placementsBroadcast(): IBroadcast<NodePlacement[]> {
    return this._placementsSignal.broadcast;
  }
  get dragBroadcast(): IBroadcast<{ name: string; at: Point } | null> {
    return this._dragSignal.broadcast;
  }

  /**
   * Select something. Anything belonging to a system (the system, a member,
   * a port) is shown by focusing that system, so selecting drills in.
   */
  select(selection: Selection | null): void {
    if (selection && selection.kind !== "actor") this.setScope(selection.system);
    this._flowSignal.set(null);
    this._selectionSignal.set(selection);
  }

  /** A click on the map: selects, and a second click on a selected member opens its first diagram. */
  activate(selection: Selection | null): void {
    const current = this._selectionSignal.get();
    if (selection?.kind === "member" && current?.kind === "member" && current.system === selection.system && current.name === selection.name && current.category === selection.category) {
      const model = this._workspace.modelBroadcast.get();
      const system = model.systems.find((s) => s.name === selection.system);
      const first = system && diagramsFor(model, system, selection.category, selection.name)[0];
      if (first) return this.openFlow(selection.system, selection.category, selection.name, first.ref);
    }
    this.select(selection);
  }

  /** Drill from a member into one of its diagrams. */
  openFlow(system: string, category: MemberCategory, member: string, diagram: DiagramRef): void {
    this.setScope(system);
    // A diagram about the whole system (e.g. a sequence) keeps the system selected.
    this._selectionSignal.set(category === "system" ? { kind: "system", system } : { kind: "member", system, category, name: member });
    this._flowSignal.set({ system, category, member, diagram });
  }

  closeFlow(): void {
    this._flowSignal.set(null);
  }

  zoomBy(factor: number): void {
    this.zoomAt({ x: this._size.width / 2, y: this._size.height / 2 }, factor);
  }

  /** Focus a system, or null for the top-level map. */
  setScope(scope: Scope): void {
    if (this._scopeSignal.get() === scope) return;
    this._flowSignal.set(null);
    this._scopeSignal.set(scope);
    this._fitted = false;
    this._relayout();
  }

  /** Put the map back to a remembered place (back/forward, a deep link). */
  restore(scope: Scope, selection: Selection | null, flow: FlowLevel | null): void {
    this.setScope(scope);
    this._selectionSignal.set(selection);
    this._flowSignal.set(flow);
  }

  /** Drill into a system: focus it and show its details. */
  enter(system: string): void {
    this.select({ kind: "system", system });
  }

  /** Back up one level: to the orchestrator around this system, or to the top-level map. */
  up(): void {
    if (this._flowSignal.get()) return this.closeFlow();
    const scope = this._scopeSignal.get();
    if (scope === null) return;
    const parent = this._workspace.modelBroadcast.get().systems.find((s) => s.name === scope)?.parent;
    if (parent) this.enter(parent);
    else {
      this.setScope(null);
      this._selectionSignal.set(null);
    }
  }

  /** Straight back to the top-level map. */
  home(): void {
    this.setScope(null);
    this._selectionSignal.set(null);
  }

  setSize(width: number, height: number): void {
    this._size = { width, height };
    if (!this._userMoved && this._placementsSignal.get().length > 0) this.fit();
  }

  panBy(dx: number, dy: number): void {
    this._userMoved = true;
    this._viewportSignal.transform((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  }

  /** Zoom around a screen point so the world point under the cursor stays put. */
  zoomAt(screen: Point, factor: number): void {
    this._userMoved = true;
    this._viewportSignal.transform((v) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
      const k = scale / v.scale;
      return { scale, x: screen.x - (screen.x - v.x) * k, y: screen.y - (screen.y - v.y) * k };
    });
  }

  fit(): void {
    this._userMoved = false;
    const nodes = this._placementsSignal.get();
    if (nodes.length === 0) return;
    // Each node pads by its own size; the focused hex also has rim cells and labels past its outline.
    const pad = (n: NodePlacement) =>
      n.kind === "focus" ? FOCUS_RADIUS * 1.22 + 30 : n.kind === "neighbor" ? NEIGHBOR_RADIUS + 24 : n.kind === "actor" || n.kind === "stub" ? 60 : SYSTEM_RADIUS * 1.2;
    const minX = Math.min(...nodes.map((n) => n.center.x - pad(n)));
    const maxX = Math.max(...nodes.map((n) => n.center.x + pad(n)));
    const minY = Math.min(...nodes.map((n) => n.center.y - pad(n)));
    const maxY = Math.max(...nodes.map((n) => n.center.y + pad(n)));
    const scale = Math.min(this._scopeSignal.get() === null ? 1.6 : 2.4, this._size.width / (maxX - minX), this._size.height / (maxY - minY));
    this._viewportSignal.set({
      scale,
      x: this._size.width / 2 - ((minX + maxX) / 2) * scale,
      y: this._size.height / 2 - ((minY + maxY) / 2) * scale,
    });
    this._fitted = true;
  }

  /** Focus a system: select it and center it on screen. */
  focus(system: string): void {
    const node = this._placementsSignal.get().find((n) => n.name === system);
    this.select({ kind: "system", system });
    if (!node) return;
    this._viewportSignal.transform((v) => ({ ...v, x: this._size.width / 2 - node.center.x * v.scale, y: this._size.height / 2 - node.center.y * v.scale }));
  }

  toWorld(screen: Point): Point {
    const v = this._viewportSignal.get();
    return { x: (screen.x - v.x) / v.scale, y: (screen.y - v.y) / v.scale };
  }

  // ─── Dragging nodes to new grid cells ──────────────────────
  dragMove(name: string, world: Point): void {
    if (this._scopeSignal.get() !== null) return;
    this._dragSignal.set({ name, at: world });
  }

  dragEnd(): void {
    const drag = this._dragSignal.get();
    this._dragSignal.set(null);
    if (!drag || this._scopeSignal.get() !== null) return; // only the top-level map is arranged by hand
    const cell: Axial = pixelToAxial(drag.at);
    const occupied = this._placementsSignal.get().some((n) => n.name !== drag.name && n.cell.q === cell.q && n.cell.r === cell.r);
    if (occupied) return;
    // Pin every node so the auto-layout doesn't reshuffle the others.
    for (const n of this._placementsSignal.get()) {
      if (n.name !== drag.name) this._workspace.pin(n.name, n.cell);
    }
    this._workspace.pin(drag.name, cell);
  }

  dispose(): void {
    for (const s of this._subscriptions) s.unsubscribe();
    this._selectionSignal.dispose();
    this._scopeSignal.dispose();
    this._flowSignal.dispose();
    this._viewportSignal.dispose();
    this._placementsSignal.dispose();
    this._dragSignal.dispose();
  }

  private _relayout(): void {
    const model: SpecModel = this._workspace.modelBroadcast.get();
    const scope = this._scopeSignal.get();
    if (scope !== null && !model.systems.some((s) => s.name === scope)) {
      this._scopeSignal.set(null);
      this._fitted = false;
    }
    const current = this._scopeSignal.get();
    this._placementsSignal.set(current === null ? layoutMap(model, this._workspace.layoutBroadcast.get()) : focusLayout(model, current));
    const sel = this._selectionSignal.get();
    if (sel && "system" in sel && !model.systems.some((s) => s.name === sel.system)) this._selectionSignal.set(null);
    // Refit when what is on screen changes (a system added, a different spec), unless the user has panned or zoomed.
    const names = this._placementsSignal.get().map((p) => p.id ?? p.name).sort().join("|");
    const changed = names !== this._shownNames;
    this._shownNames = names;
    if (this._placementsSignal.get().length > 0 && (!this._fitted || (changed && !this._userMoved))) this.fit();
  }
}
