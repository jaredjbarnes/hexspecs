import { BUILTIN_TYPES, type SpecModel, type System, type TypeDecl, type TypeRef } from "@hexspec/lang";

// A system's data model: its own data and enums as entities, plus whatever
// they point at from outside (an orchestrator's types, shared types), shown faded.

export type Cardinality = "one" | "optional" | "many" | "keyed";

export interface Entity {
  /** Unique: "<owner>.<name>", or the bare name for a top-level type. */
  id: string;
  name: string;
  /** Declaring system, or null for a top-level (shared) type. */
  owner: string | null;
  decl: TypeDecl;
  /** Declared by the system being shown (others are context). */
  local: boolean;
}

export interface Relation {
  from: string;
  field: string;
  to: string;
  cardinality: Cardinality;
  /** `ref T`: points by id. Otherwise the record is held inside. */
  ref: boolean;
}

export interface DataModel {
  entities: Entity[];
  relations: Relation[];
}

/** Find a type the way the validator does: the system, its orchestrators, `System.Type`, then top level. */
export function resolveTypeOwner(model: SpecModel, name: string, from: System | undefined): { decl: TypeDecl; owner: string | null } | undefined {
  if (name.includes(".")) {
    const i = name.lastIndexOf(".");
    const prefix = name.slice(0, i);
    const typeName = name.slice(i + 1);
    const owner = model.systems.find((s) => s.name === prefix || s.name.endsWith(`.${prefix}`));
    const decl = owner?.types.find((t) => t.name === typeName);
    if (owner && decl) return { decl, owner: owner.name };
  } else {
    for (let s = from; s; s = s.parent ? model.systems.find((x) => x.name === s!.parent) : undefined) {
      const decl = s.types.find((t) => t.name === name);
      if (decl) return { decl, owner: s.name };
    }
  }
  const top = model.types.find((t) => t.name === name.split(".").pop());
  return top ? { decl: top, owner: null } : undefined;
}

/** How many of what a field holds: list/set → many, map → keyed, T? → optional. */
export function unwrap(t: TypeRef): { target: TypeRef; cardinality: Cardinality; ref: boolean } {
  if ((t.name === "list" || t.name === "set") && t.args[0]) return { target: t.args[0], cardinality: "many", ref: !!(t.ref || t.args[0].ref) };
  if (t.name === "map" && t.args[1]) return { target: t.args[1], cardinality: "keyed", ref: !!(t.ref || t.args[1].ref) };
  return { target: t, cardinality: t.optional ? "optional" : "one", ref: !!t.ref };
}

export function dataModel(model: SpecModel, system: System): DataModel {
  const entities = new Map<string, Entity>();
  const relations: Relation[] = [];
  const idOf = (name: string, owner: string | null) => (owner ? `${owner}.${name}` : name);
  for (const decl of system.types) {
    if (decl.kind === "scalar") continue;
    entities.set(idOf(decl.name, system.name), { id: idOf(decl.name, system.name), name: decl.name, owner: system.name, decl, local: true });
  }
  for (const e of [...entities.values()]) {
    if (e.decl.kind !== "data") continue;
    for (const field of e.decl.fields) {
      const { target, cardinality, ref } = unwrap(field.type);
      if (BUILTIN_TYPES.has(target.name)) continue;
      const found = resolveTypeOwner(model, target.name, system);
      if (!found || found.decl.kind === "scalar") continue;
      const id = idOf(found.decl.name, found.owner);
      if (!entities.has(id)) entities.set(id, { id, name: found.decl.name, owner: found.owner, decl: found.decl, local: false });
      relations.push({ from: e.id, field: field.name, to: id, cardinality, ref });
    }
  }
  return { entities: [...entities.values()], relations };
}

export const CARDINALITY_LABEL: Record<Cardinality, string> = { one: "1", optional: "0..1", many: "many", keyed: "by key" };

export function formatType(t: TypeRef): string {
  const args = t.args.length ? `<${t.args.map(formatType).join(", ")}>` : "";
  return `${t.ref ? "ref " : ""}${t.name}${args}${t.optional ? "?" : ""}`;
}
