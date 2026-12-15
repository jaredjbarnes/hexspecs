import { allMethods, type Span, type SpecModel, type System, type TypeDecl, type TypeRef } from "@hexspec/lang";
import type { Selection } from "../presenters/canvas_presenter";

export interface ResolvedType {
  decl: TypeDecl;
  /** The owning system, or undefined for a shared top-level type. */
  system?: System;
}

/** Resolve a type name as seen from inside `from` (local, then `System.Type`, then shared). */
export function resolveType(model: SpecModel, name: string, from?: System): ResolvedType | undefined {
  const byName = (n: string) => model.systems.find((s) => s.name === n);
  const ancestors: System[] = [];
  for (let a = from; a; a = a.parent ? byName(a.parent) : undefined) ancestors.push(a);
  const dot = name.lastIndexOf(".");
  if (dot > 0) {
    const prefix = name.slice(0, dot);
    // Relative to each enclosing system (child, sibling, ...), then absolute.
    const system = ancestors.map((a) => byName(`${a.name}.${prefix}`)).find(Boolean) ?? byName(prefix);
    const decl = system?.types.find((t) => t.name === name.slice(dot + 1));
    return decl && { decl, system };
  }
  for (const a of ancestors) {
    const local = a.types.find((t) => t.name === name);
    if (local) return { decl: local, system: a };
  }
  const shared = model.types.find((t) => t.name === name);
  return shared && { decl: shared };
}

export interface Usage {
  label: string;
  system: System;
  selection: Selection;
  span: Span;
}

/** Every method, broadcast and data record that mentions `target`. */
export function usagesOf(model: SpecModel, target: TypeDecl): Usage[] {
  const out: Usage[] = [];
  const refers = (ref: TypeRef | undefined, from: System): boolean =>
    ref != null && (resolveType(model, ref.name, from)?.decl === target || ref.args.some((a) => refers(a, from)));

  for (const system of model.systems) {
    for (const t of system.types) {
      if (t !== target && t.kind === "data" && t.fields.some((f) => refers(f.type, system)))
        out.push({ label: `data ${system.name}.${t.name}`, system, span: t.span, selection: { kind: "member", system: system.name, category: "data", name: t.name } });
    }
    for (const m of allMethods(system)) {
      if (m.params.some((p) => refers(p.type, system)) || refers(m.returns, system))
        out.push({ label: `method ${system.name}.${m.name}`, system, span: m.span, selection: { kind: "member", system: system.name, category: "method", name: m.name } });
    }
    for (const e of system.emissions) {
      if (refers(e.type, system) || e.payload?.some((f) => refers(f.type, system)))
        out.push({ label: `${e.kind} ${system.name}.${e.name}`, system, span: e.span, selection: { kind: "member", system: system.name, category: e.kind, name: e.name } });
    }
  }
  return out;
}

/** Where a selected construct is written in the spec. */
export function spanOfSelection(model: SpecModel, selection: Selection): Span | undefined {
  if (selection.kind === "actor") return model.actors.find((a) => a.name === selection.actor)?.span;
  const system = model.systems.find((s) => s.name === selection.system);
  if (!system) return undefined;
  if (selection.kind === "system") return system.span;
  if (selection.kind === "port") return system.ports.find((p) => p.name === selection.port)?.span;
  const name = selection.name;
  if (selection.category === "system") return model.systems.find((s) => s.name === `${system.name}.${name}`)?.span;
  if (selection.category === "machine") return model.machines.find((m) => m.name === name)?.span;
  if (selection.category === "method") return allMethods(system).find((m) => m.name === name)?.span;
  return system.types.find((t) => t.name === name)?.span ?? system.emissions.find((e) => e.name === name)?.span;
}
