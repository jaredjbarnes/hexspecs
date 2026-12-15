import {
  BUILTIN_TYPES,
  type Connection,
  type Diagnostic,
  type Emission,
  type Method,
  type Port,
  type Span,
  type SpecFile,
  type SpecModel,
  type System,
  type TypeDecl,
  type TypeRef,
} from "./model";
import { diagnostic, parseFile } from "./parse";

export interface WorkspaceResult {
  model: SpecModel;
  diagnostics: Diagnostic[];
  /** Files that failed to parse (their last good model is not included). */
  failed: string[];
}

/** Resolve `./shared.hex` relative to `/spec/billing.hex` → `/spec/shared.hex`. */
export function resolvePath(from: string, target: string): string {
  if (!target.startsWith(".")) return normalize(target);
  const dir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  return normalize(dir ? `${dir}/${target}` : target);
}

function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  const joined = out.join("/");
  return path.startsWith("/") ? `/${joined}` : joined;
}

/** A top-level name visible in a file: a type, a system, or an actor. */
type Symbol =
  | { kind: "type"; decl: TypeDecl; file: string }
  | { kind: "system"; system: System }
  | { kind: "actor"; name: string };

/** Split "A.B.c" into ["A.B", "c"]; a bare name has no prefix. */
function splitLast(ref: string): [string | undefined, string] {
  const i = ref.lastIndexOf(".");
  return i < 0 ? [undefined, ref] : [ref.slice(0, i), ref.slice(i + 1)];
}

/**
 * Parse and validate a set of spec files. Keys are file paths
 * (forward slashes); values are file contents.
 */
export function buildWorkspace(sources: Record<string, string>): WorkspaceResult {
  const diagnostics: Diagnostic[] = [];
  const files: SpecFile[] = [];
  const failed: string[] = [];
  const paths = Object.keys(sources).map(normalize);
  const textOf = (file: string) => sources[file] ?? sources[Object.keys(sources).find((k) => normalize(k) === file) ?? ""] ?? "";

  for (const path of Object.keys(sources)) {
    const result = parseFile(normalize(path), sources[path]);
    diagnostics.push(...result.diagnostics);
    if (result.file) files.push(result.file);
    else failed.push(normalize(path));
  }

  const report = (severity: Diagnostic["severity"], message: string, span: Span) =>
    diagnostics.push(diagnostic(textOf(span.file), severity, message, span));

  // Every system by full dotted name ("Orders.Checkout").
  const byName = new Map<string, System>();
  for (const f of files) for (const s of f.systems) byName.set(s.name, s);
  const parentOf = (s: System) => (s.parent ? byName.get(s.parent) : undefined);

  // ─── Symbol tables (top-level names only; nested systems are reached by path) ──
  const declared = new Map<string, Map<string, Symbol>>();
  for (const f of files) {
    const table = new Map<string, Symbol>();
    const add = (name: string, sym: Symbol, span: Span) => {
      if (table.has(name)) report("error", `"${name}" is declared more than once in this file`, span);
      table.set(name, sym);
    };
    for (const t of f.types) add(t.name, { kind: "type", decl: t, file: f.path }, t.span);
    for (const s of f.systems) if (!s.parent) add(s.name, { kind: "system", system: s }, s.span);
    for (const a of f.actors) add(a.name, { kind: "actor", name: a.name }, a.span);
    declared.set(f.path, table);
  }

  /** "Orders.Checkout.Cart" or "Orders.Cart" looked up through a file's top-level table. */
  const lookupQualified = (table: Map<string, Symbol>, name: string): Symbol | undefined => {
    const [head, ...rest] = name.split(".");
    const sym = table.get(head);
    if (rest.length === 0 || sym?.kind !== "system") return rest.length === 0 ? sym : undefined;
    const whole = byName.get(`${sym.system.name}.${rest.join(".")}`);
    if (whole) return { kind: "system", system: whole };
    const owner = rest.length === 1 ? sym.system : byName.get(`${sym.system.name}.${rest.slice(0, -1).join(".")}`);
    const decl = owner?.types.find((t) => t.name === rest[rest.length - 1]);
    return decl && owner ? { kind: "type", decl, file: owner.file } : undefined;
  };

  const scopes = new Map<string, Map<string, Symbol>>();
  for (const f of files) {
    const scope = new Map(declared.get(f.path));
    for (const imp of f.imports) {
      const target = resolvePath(f.path, imp.from);
      const exported = declared.get(target);
      if (exported == null) {
        if (!paths.includes(target)) report("error", `Cannot find file "${imp.from}"`, imp.span);
        continue; // target exists but failed to parse: its own diagnostic explains why
      }
      for (const n of imp.names) {
        const sym = lookupQualified(exported, n.name);
        if (sym == null) report("error", `"${n.name}" is not declared in "${imp.from}"`, imp.span);
        else scope.set(n.alias ?? n.name.split(".").pop()!, sym);
      }
    }
    scopes.set(f.path, scope);
  }

  // ─── Validation ────────────────────────────────────────────
  for (const f of files) {
    const scope = scopes.get(f.path)!;

    /**
     * Resolve a system reference as written inside `from`: a child of `from`,
     * then a sibling, then outward through each enclosing system, then the
     * file's top-level names (declared or imported).
     */
    const resolveSystem = (ref: string, from?: System): System | undefined => {
      for (let a = from; a; a = parentOf(a)) {
        const s = byName.get(`${a.name}.${ref}`);
        if (s) return s;
      }
      const sym = lookupQualified(scope, ref);
      return sym?.kind === "system" ? sym.system : undefined;
    };

    /** Types: the system's own, then its orchestrators', then `System.Type`, then file scope. */
    const resolveType = (name: string, local?: System): TypeDecl | undefined => {
      if (!name.includes(".")) {
        for (let a = local; a; a = parentOf(a)) {
          const own = a.types.find((t) => t.name === name);
          if (own) return own;
        }
      } else {
        const [prefix, typeName] = splitLast(name);
        const owner = resolveSystem(prefix!, local);
        const decl = owner?.types.find((t) => t.name === typeName);
        if (decl) return decl;
      }
      const sym = lookupQualified(scope, name);
      return sym?.kind === "type" ? sym.decl : undefined;
    };

    const checkType = (t: TypeRef, local?: System) => {
      const visible = BUILTIN_TYPES.has(t.name) || resolveType(t.name, local) != null;
      if (!visible) report("error", `Unknown type "${t.name}". Declare it, import it, or use a built-in type.`, t.span);
      if (t.ref && visible) {
        const target = resolveType(t.name, local);
        if (target?.kind !== "data") report("error", `"ref ${t.name}" must point to a data type`, t.span);
        else if (!target.fields.some((fl) => fl.key)) report("warning", `${t.name} has no key field, so "ref ${t.name}" has nothing to point at. Mark one with "key".`, t.span);
      }
      for (const a of t.args) checkType(a, local);
    };

    const checkEventRef = (ref: string, local: System, span: Span) => {
      const [prefix, evName] = splitLast(ref);
      const target = prefix == null ? local : resolveSystem(prefix, local);
      if (target == null) return report("error", `Unknown system "${prefix}" in "${ref}"`, span);
      if (!isEvent(target.emissions.find((x) => x.name === evName))) {
        report("error", `"${ref}" is not an event declared in ${target.name}`, span);
      }
    };

    for (const t of f.types) if (t.kind === "data") for (const fl of t.fields) checkType(fl.type);

    for (const s of f.systems) {
      const memberNames = new Map<string, Span>();
      const member = (name: string, span: Span) => {
        if (memberNames.has(name)) report("error", `"${name}" is declared more than once in system ${s.name}`, span);
        memberNames.set(name, span);
      };
      for (const t of s.types) member(t.name, t.span);
      for (const e of s.emissions) member(e.name, e.span);
      for (const p of s.ports) member(p.name, p.span);
      for (const c of s.children) member(byName.get(c)!.localName, byName.get(c)!.span);

      for (const t of s.types) if (t.kind === "data") for (const fl of t.fields) checkType(fl.type, s);
      for (const e of s.emissions) {
        if (e.type) checkType(e.type, s);
        for (const fl of e.payload ?? []) checkType(fl.type, s);
        for (const src of e.from ?? []) {
          const upstream = s.emissions.find((x) => x.name === src);
          if (upstream == null || (upstream.kind !== "signal" && upstream.kind !== "derived")) {
            report("error", `derived "${e.name}" reads from "${src}", which is not a signal in ${s.name}`, e.span);
          }
        }
        if (e.trigger?.kind === "event") checkEventRef(e.trigger.event, s, e.span);
      }

      for (const m of allMethods(s)) {
        for (const p of m.params) checkType(p.type, s);
        if (m.returns) checkType(m.returns, s);
        for (const ev of m.emits) {
          if (!isEvent(s.emissions.find((x) => x.name === ev))) {
            report("error", `method ${m.name} emits "${ev}", which is not an event declared in ${s.name}`, m.span);
          }
        }
        for (const t of m.triggers) if (t.kind === "event") checkEventRef(t.event, s, m.span);
      }

      for (const p of s.ports) {
        for (const ev of p.publishes) {
          // An orchestrator may republish an event raised by one of its children.
          const own = isEvent(s.emissions.find((x) => x.name === ev));
          const [prefix, evName] = splitLast(ev);
          const child = prefix != null ? resolveSystem(prefix, s) : undefined;
          const delegated = child?.parent === s.name && isEvent(child.emissions.find((x) => x.name === evName));
          if (!own && !delegated) {
            report("error", `port ${p.name} publishes "${ev}", which is not an event declared in ${s.name} or one of its systems`, p.span);
          }
        }
        for (const ev of p.subscribes) checkEventRef(ev, s, p.span);
        if (p.direction === "inbound" && p.publishes.length > 0) {
          report("warning", `inbound port ${p.name} publishes events; publishing usually belongs on an outbound port`, p.span);
        }
      }
    }

    // ─── Connections (top level, or inside an orchestrator) ────────────────
    const endpoint = (ref: string, c: Connection): { system: System; port: Port } | undefined => {
      const where = c.scope ? byName.get(c.scope) : undefined;
      const [prefix, portName] = splitLast(ref);
      const sys = prefix == null ? where : resolveSystem(prefix, where);
      if (sys == null) {
        report("error", prefix == null ? `"${ref}" needs a system: write System.Port` : `Unknown system "${prefix}"`, c.span);
        return undefined;
      }
      const port = sys.ports.find((p) => p.name === portName);
      if (port == null) {
        report("error", `System ${sys.name} has no port "${portName}"`, c.span);
        return undefined;
      }
      return { system: sys, port };
    };

    for (const c of f.connections) {
      const from = endpoint(c.from, c);
      const to = endpoint(c.to, c);
      for (const end of [from, to]) {
        if (!end) continue;
        const s = end.system;
        if (s.name === c.scope || s.parent === c.scope) continue;
        const here = c.scope ? `inside ${c.scope}` : "at the top level";
        if (c.scope == null || s.name.startsWith(`${c.scope}.`)) {
          const owner = s.name.split(".").slice(0, (c.scope?.split(".").length ?? 0) + 1).join(".");
          report("warning", `${s.name} is encapsulated by ${owner}; ${here}, connect to ${owner}'s ports and let it delegate inside`, c.span);
        } else {
          report("warning", `${s.name} is outside ${c.scope}; wire it where both systems are visible, through ${c.scope}'s ports`, c.span);
        }
      }
      // An orchestrator's own ports face inward: inbound delegates to a child, children feed outbound.
      if (from) {
        const boundary = from.system.name === c.scope;
        const expected = boundary ? "inbound" : "outbound";
        if (from.port.direction !== expected)
          report("warning", boundary ? `inside ${c.scope}, its own port ${from.port.name} can only delegate inward if inbound` : `connection starts at inbound port ${c.from}; connections run from an outbound port`, c.span);
      }
      if (to) {
        const boundary = to.system.name === c.scope;
        const expected = boundary ? "outbound" : "inbound";
        if (to.port.direction !== expected)
          report("warning", boundary ? `inside ${c.scope}, children can only feed its outbound ports; ${to.port.name} is inbound` : `connection ends at outbound port ${c.to}; connections end at an inbound port`, c.span);
      }
      if (c.kind === "event" && from && from.port.publishes.length === 0 && from.system.name !== c.scope) {
        report("warning", `${c.from} publishes no events, so "~>" carries nothing`, c.span);
      }
      // From here on the model carries full paths.
      if (from) c.from = `${from.system.name}.${from.port.name}`;
      if (to) c.to = `${to.system.name}.${to.port.name}`;
    }

    // ─── Sequences, behaviors, machines ───────────────────────────────────
    // A nested system may appear in a flow by its own name when no other system shares it
    // (e.g. "Loop" for Agent.Chat.Loop), so sequences need not spell full paths on every lifeline.
    const localCount = new Map<string, number>();
    for (const sys of byName.values()) if (sys.parent) localCount.set(sys.localName, (localCount.get(sys.localName) ?? 0) + 1);
    const uniqueLocal = (name: string) => localCount.get(name) === 1;
    const participant = (name: string) => scope.has(name) || resolveSystem(name) != null || uniqueLocal(name);
    const walkSeq = (steps: SpecFile["sequences"][number]["steps"]) => {
      for (const st of steps) {
        if (st.kind === "message") {
          if (!participant(st.from)) report("warning", `Unknown participant "${st.from}"`, st.span);
          const toSys = participant(st.to) ? st.to : (splitLast(st.to)[0] ?? st.to);
          if (st.message !== "broadcast" && !participant(toSys)) report("warning", `Unknown participant "${toSys}"`, st.span);
        } else if (st.kind === "alt") st.branches.forEach((b) => walkSeq(b.steps));
        else if (st.kind === "loop") walkSeq(st.steps);
      }
    };
    for (const sq of f.sequences) walkSeq(sq.steps);

    for (const b of f.behaviors) {
      const [sysName, methodName] = splitLast(b.target);
      const sys = sysName ? resolveSystem(sysName) : undefined;
      if (sys == null) {
        report("error", `Unknown system "${sysName ?? b.target}"`, b.span);
        continue;
      }
      if (!allMethods(sys).some((m) => m.name === methodName)) report("error", `System ${sys.name} has no method "${methodName}"`, b.span);
    }

    for (const m of f.machines) {
      const states = new Set([m.initial, ...m.finals, ...m.states.map((s) => s.name), ...m.transitions.flatMap((t) => [t.from, t.to])].filter(Boolean) as string[]);
      if (m.initial == null) report("warning", `machine ${m.name} has no initial state`, m.span);
      if (m.for) {
        const parts = m.for.split(".");
        const [typeName, fieldName] = parts.slice(-2);
        const sys = parts.length >= 3 ? resolveSystem(parts.slice(0, -2).join(".")) : undefined;
        const data = sys?.types.find((t) => t.name === typeName);
        const field = data?.kind === "data" ? data.fields.find((fl) => fl.name === fieldName) : undefined;
        if (field == null) report("error", `machine ${m.name} is for "${m.for}", which is not a field`, m.span);
        else {
          const en = resolveType(field.type.name, sys);
          if (en?.kind === "enum") {
            const values = new Set(en.values.map((v) => v.name));
            for (const st of states) if (!values.has(st)) report("warning", `state "${st}" is not a value of enum ${en.name}`, m.span);
            for (const v of values) if (!states.has(v)) report("warning", `enum value "${v}" has no state in machine ${m.name}`, m.span);
          }
        }
        if (sys) {
          for (const t of m.transitions) {
            if (t.on && !allMethods(sys).some((x) => x.name === t.on) && !isEvent(sys.emissions.find((x) => x.name === t.on))) {
              report("warning", `transition trigger "${t.on}" is not a method or event of ${sys.name}`, t.span);
            }
          }
        }
      }
    }
  }

  const model: SpecModel = {
    files,
    systems: files.flatMap((f) => f.systems),
    types: files.flatMap((f) => f.types),
    actors: files.flatMap((f) => f.actors),
    connections: files.flatMap((f) => f.connections),
    sequences: files.flatMap((f) => f.sequences),
    behaviors: files.flatMap((f) => f.behaviors),
    machines: files.flatMap((f) => f.machines),
  };

  diagnostics.sort((a, b) => a.span.file.localeCompare(b.span.file) || a.span.start - b.span.start);
  return { model, diagnostics, failed };
}

/** The methods a system implements: its inbound ports' and its own (not what it calls through outbound ports). */
export function implementedMethods(s: System): Method[] {
  return [...s.ports.filter((p) => p.direction === "inbound").flatMap((p) => p.methods), ...s.methods];
}

export function allMethods(s: System): Method[] {
  return [...s.ports.flatMap((p) => p.methods), ...s.methods];
}

function isEvent(e: Emission | undefined): boolean {
  return e != null && (e.kind === "event" || e.kind === "async-event");
}
