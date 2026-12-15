import type { DiagramRef } from "../layout/diagrams";
import type { MemberCategory, Scope } from "../layout/hex";
import type { Mode } from "./app_presenter";
import type { FlowLevel, Selection } from "./canvas_presenter";

/** Where you are in the app: everything back/forward and links need. */
export interface Place {
  mode: Mode;
  scope: Scope;
  selection: Selection | null;
  flow: FlowLevel | null;
}

/** The browser history, behind an interface so tests can fake it. */
export interface HistoryLike {
  current(): string;
  push(hash: string): void;
  replace(hash: string): void;
  onPop(callback: () => void): () => void;
}

export const browserHistory: HistoryLike = {
  current: () => window.location.hash,
  push: (hash) => window.history.pushState(null, "", hash),
  replace: (hash) => window.history.replaceState(null, "", hash),
  onPop: (callback) => {
    window.addEventListener("popstate", callback);
    return () => window.removeEventListener("popstate", callback);
  },
};

/**
 * Places as readable hashes:
 *   #/view                               top-level map
 *   #/view/Agent.Chat                    inside a system
 *   #/view/Agent.Chat?member=method:run  a member selected
 *   #/view/Agent.Chat.Loop?member=method:run&diagram=behavior:0   its diagram
 *   #/edit/Agent.Chat.Shell              editing a system
 */
export function toHash(place: Place): string {
  const params = new URLSearchParams();
  const sel = place.selection;
  if (sel?.kind === "member") params.set("member", `${sel.category}:${sel.name}`);
  else if (sel?.kind === "port") params.set("port", sel.port);
  else if (sel?.kind === "actor") params.set("actor", sel.actor);
  else if (sel?.kind === "system" && sel.system !== place.scope) params.set("system", sel.system);
  if (place.flow) {
    const d = place.flow.diagram;
    params.set("diagram", d.kind === "fanout" ? `fanout:${d.system}:${d.event}` : d.kind === "data" ? `data:${d.system}` : `${d.kind}:${d.index}`);
    if (place.flow.category === "system") params.set("about", place.flow.member);
  }
  const query = params.toString();
  return `#/${place.mode}${place.scope ? `/${place.scope}` : ""}${query ? `?${query}` : ""}`;
}

export function fromHash(hash: string): Place | null {
  const m = /^#\/(view|edit)(?:\/([^?]*))?(?:\?(.*))?$/.exec(hash);
  if (!m) return null;
  const mode = m[1] as Mode;
  const scope = m[2] ? decodeURIComponent(m[2]) : null;
  const params = new URLSearchParams(m[3] ?? "");
  let selection: Selection | null = scope ? { kind: "system", system: scope } : null;
  const member = params.get("member");
  if (member && scope) {
    const i = member.indexOf(":");
    selection = { kind: "member", system: scope, category: member.slice(0, i) as MemberCategory, name: member.slice(i + 1) };
  } else if (params.get("port") && scope) selection = { kind: "port", system: scope, port: params.get("port")! };
  else if (params.get("actor")) selection = { kind: "actor", actor: params.get("actor")! };
  else if (params.get("system")) selection = { kind: "system", system: params.get("system")! };

  let flow: FlowLevel | null = null;
  const diagram = params.get("diagram");
  if (diagram && scope) {
    const [kind, ...rest] = diagram.split(":");
    let ref: DiagramRef | null = null;
    if (kind === "fanout" && rest.length >= 2) ref = { kind: "fanout", system: rest[0], event: rest.slice(1).join(":") };
    else if (kind === "data" && rest.length >= 1) ref = { kind: "data", system: rest.join(":") };
    else if (kind === "behavior" || kind === "sequence" || kind === "machine") ref = { kind, index: Number(rest[0]) };
    const about = params.get("about");
    if (ref && selection?.kind === "member") flow = { system: scope, category: selection.category, member: selection.name, diagram: ref };
    else if (ref && about) flow = { system: scope, category: "system", member: about, diagram: ref };
  }
  return { mode, scope, selection, flow };
}

/**
 * Keeps the URL in step with where you are, so the browser's back/forward
 * buttons step through drill-downs and links reopen the same place.
 * Moving to a new level or diagram, or switching View/Edit, adds a history
 * entry; picking a different cell on the same level just updates the URL.
 */
export class Router {
  private _subscriptions: { unsubscribe(): void }[] = [];
  private _stopPop: () => void;
  private _applying = false;
  private _queued = false;
  private _last: Place | null = null;

  constructor(
    private _read: () => Place,
    private _apply: (place: Place) => void,
    changes: { subscribe(callback: () => void): { unsubscribe(): void } }[],
    private _history: HistoryLike = browserHistory,
  ) {
    for (const b of changes) this._subscriptions.push(b.subscribe(() => this._schedule()));
    this._stopPop = _history.onPop(() => this._restore());
  }

  /** Call once the spec is loaded: opens the place in the URL, if any. */
  start(): void {
    const place = fromHash(this._history.current());
    if (place) this._applyPlace(place);
    this._last = this._read();
    this._history.replace(toHash(this._last));
  }

  dispose(): void {
    for (const s of this._subscriptions) s.unsubscribe();
    this._subscriptions = [];
    this._stopPop();
  }

  // Several signals change in one action (scope, then selection); record once.
  private _schedule(): void {
    if (this._applying || this._queued || this._last === null) return;
    this._queued = true;
    queueMicrotask(() => {
      this._queued = false;
      this._record();
    });
  }

  private _record(): void {
    const place = this._read();
    const hash = toHash(place);
    if (hash === this._history.current()) return;
    const prev = this._last;
    const newLevel = !prev || prev.mode !== place.mode || prev.scope !== place.scope || toHash({ ...prev, selection: null, mode: "view" }) !== toHash({ ...place, selection: null, mode: "view" });
    if (newLevel) this._history.push(hash);
    else this._history.replace(hash);
    this._last = place;
  }

  private _restore(): void {
    const place = fromHash(this._history.current());
    if (place) this._applyPlace(place);
    this._last = this._read();
  }

  private _applyPlace(place: Place): void {
    this._applying = true;
    try {
      this._apply(place);
    } finally {
      this._applying = false;
    }
  }
}
