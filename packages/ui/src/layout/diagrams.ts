// Which diagrams explain a member, and the data for an event's fan-out.
// Pure functions over the model; no React.

import { allMethods, type SequenceStep, type SpecModel, type System } from "@hexspec/lang";
import type { MemberCategory } from "./hex";

export type DiagramRef =
  | { kind: "behavior"; index: number }
  | { kind: "sequence"; index: number }
  | { kind: "machine"; index: number }
  | { kind: "fanout"; system: string; event: string }
  | { kind: "data"; system: string };

export interface DiagramLink {
  ref: DiagramRef;
  label: string;
}

/** Does `ref` (as written in the spec) name `name` of `system`? Accepts full, local and bare forms. */
function names(ref: string, system: System, name: string, from?: System): boolean {
  if (ref === `${system.name}.${name}` || ref === `${system.localName}.${name}`) return true;
  if (ref.endsWith(`.${system.localName}.${name}`)) return true;
  return from === system && ref === name;
}

function walk(steps: SequenceStep[], visit: (s: Extract<SequenceStep, { kind: "message" }>) => void) {
  for (const s of steps) {
    if (s.kind === "message") visit(s);
    else if (s.kind === "alt") s.branches.forEach((b) => walk(b.steps, visit));
    else if (s.kind === "loop") walk(s.steps, visit);
  }
}

function sequencesMentioning(model: SpecModel, system: System, name: string): DiagramLink[] {
  const out: DiagramLink[] = [];
  model.sequences.forEach((sq, index) => {
    let hit = false;
    walk(sq.steps, (m) => {
      if (names(m.to, system, name) || m.label === name) hit = true;
    });
    if (hit) out.push({ ref: { kind: "sequence", index }, label: `Sequence: ${sq.title}` });
  });
  return out;
}

const fanout = (system: System, event: string): DiagramLink => ({ ref: { kind: "fanout", system: system.name, event }, label: `Event: ${event}` });

/** The diagrams that explain one member of a system, most specific first. */
export function diagramsFor(model: SpecModel, system: System, category: MemberCategory, name: string): DiagramLink[] {
  if (category === "method") {
    const method = allMethods(system).find((m) => m.name === name);
    const out: DiagramLink[] = [];
    model.behaviors.forEach((b, index) => {
      if (names(b.target, system, name)) out.push({ ref: { kind: "behavior", index }, label: "Behavior" });
    });
    out.push(...sequencesMentioning(model, system, name));
    for (const e of method?.emits ?? []) out.push(fanout(system, e));
    for (const t of method?.triggers ?? []) {
      if (t.kind !== "event") continue;
      const owner = eventOwner(model, system, t.event);
      if (owner) out.push(fanout(owner.system, owner.event));
    }
    return out;
  }
  if (category === "event" || category === "async-event") return [fanout(system, name), ...sequencesMentioning(model, system, name)];
  if (category === "machine") {
    const index = model.machines.findIndex((m) => m.name === name);
    return index < 0 ? [] : [{ ref: { kind: "machine", index }, label: `State machine: ${name}` }];
  }
  if (category === "data" || category === "enum") {
    const out: DiagramLink[] = [{ ref: { kind: "data", system: system.name }, label: "Data model" }];
    model.machines.forEach((m, index) => {
      const owner = m.for?.split(".").slice(0, -1).join(".");
      if (owner && names(owner, system, name)) out.push({ ref: { kind: "machine", index }, label: `State machine: ${m.name}` });
    });
    return out;
  }
  return [];
}

/** Which system declares the event `ref` (as written inside `from`)? */
export function eventOwner(model: SpecModel, from: System, ref: string): { system: System; event: string } | undefined {
  const i = ref.lastIndexOf(".");
  const event = i < 0 ? ref : ref.slice(i + 1);
  const prefix = i < 0 ? undefined : ref.slice(0, i);
  const candidates = prefix == null ? [from] : model.systems.filter((s) => s.name === prefix || s.name.endsWith(`.${prefix}`) || s.localName === prefix);
  for (const s of candidates) if (s.emissions.some((e) => e.name === event && (e.kind === "event" || e.kind === "async-event"))) return { system: s, event };
  return undefined;
}

export interface FanoutEnd {
  system: string;
  label: string;
  /** Member to select when clicked, if it is a method. */
  method?: string;
  via?: string;
}

export interface Fanout {
  system: string;
  event: string;
  kind: "event" | "async-event";
  strategy?: string;
  payload: string;
  emitters: FanoutEnd[];
  subscribers: FanoutEnd[];
}

/** Who raises an event and who listens: methods, runners and ports, across every system. */
export function fanoutOf(model: SpecModel, systemName: string, event: string): Fanout | undefined {
  const system = model.systems.find((s) => s.name === systemName);
  const decl = system?.emissions.find((e) => e.name === event);
  if (!system || !decl) return undefined;
  const emitters: FanoutEnd[] = allMethods(system)
    .filter((m) => m.emits.includes(event))
    .map((m) => ({ system: system.name, label: `${system.localName}.${m.name}`, method: m.name }));
  const subscribers: FanoutEnd[] = [];
  const matches = (s: System, ref: string) => {
    const owner = eventOwner(model, s, ref);
    return owner?.system === system && owner.event === event;
  };
  for (const s of model.systems) {
    for (const m of allMethods(s)) {
      if (m.triggers.some((t) => t.kind === "event" && matches(s, t.event))) subscribers.push({ system: s.name, label: `${s.localName}.${m.name}`, method: m.name });
    }
    for (const e of s.emissions) {
      if (e.trigger?.kind === "event" && matches(s, e.trigger.event)) subscribers.push({ system: s.name, label: `${s.localName}.${e.name}` });
    }
    for (const p of s.ports) {
      if (p.subscribes.some((ref) => matches(s, ref)) && !subscribers.some((x) => x.system === s.name)) {
        subscribers.push({ system: s.name, label: `${s.localName}.${p.name}`, via: "port" });
      }
    }
  }
  const publishedOn = system.ports.filter((p) => p.publishes.includes(event)).map((p) => p.name);
  return {
    system: system.name,
    event,
    kind: decl.kind === "async-event" ? "async-event" : "event",
    strategy: decl.strategy,
    payload: (decl.payload ?? []).map((f) => `${f.name}: ${f.type.name}`).join(", "),
    emitters,
    subscribers: subscribers.map((x) => ({ ...x, via: x.via ?? (publishedOn.length ? `via ${publishedOn.join(", ")}` : undefined) })),
  };
}
