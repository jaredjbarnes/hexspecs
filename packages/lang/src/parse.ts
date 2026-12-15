import type { Node } from "clarity-pattern-parser";
import { specPattern } from "./grammar";
import type {
  Actor,
  Behavior,
  BehaviorStep,
  Connection,
  DataDecl,
  Diagnostic,
  Emission,
  EnumDecl,
  Field,
  Import,
  Machine,
  MessageKind,
  Method,
  Port,
  ScalarDecl,
  Sequence,
  SequenceStep,
  Span,
  SpecFile,
  System,
  Trigger,
  TypeDecl,
  TypeRef,
} from "./model";

export interface ParseFileResult {
  file: SpecFile | null;
  diagnostics: Diagnostic[];
}

export function lineColumn(text: string, index: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

export function diagnostic(
  text: string,
  severity: Diagnostic["severity"],
  message: string,
  span: Span,
): Diagnostic {
  return { severity, message, span, ...lineColumn(text, span.start) };
}

/** Parse one `.hex` file into its model. Syntax errors yield `file: null`. */
export function parseFile(path: string, text: string): ParseFileResult {
  if (text.trim().length === 0) return { file: emptyFile(path), diagnostics: [] };

  const result = specPattern.exec(text);
  if (result.ast == null) {
    const cursor = result.cursor;
    const leaf = cursor.leafMatch;
    const index = leaf?.node != null ? leaf.node.endIndex : (cursor.furthestError?.startIndex ?? 0);
    const hints = leaf?.pattern != null ? clean(leaf.pattern.getNextTokens()) : [];
    const near = JSON.stringify(text.slice(index, index + 24).split("\n")[0]);
    const hint = hints.length > 0 ? ` Expected one of: ${hints.slice(0, 8).join(", ")}` : "";
    return {
      file: null,
      diagnostics: [diagnostic(text, "error", `Syntax error near ${near}.${hint}`, { file: path, start: index, end: index + 1 })],
    };
  }

  return { file: new Visitor(path).file(result.ast), diagnostics: [] };
}

function clean(tokens: string[]): string[] {
  return [...new Set(tokens.map((t) => t.trim()).filter((t) => t.length > 0))];
}

function emptyFile(path: string): SpecFile {
  return { path, imports: [], types: [], systems: [], actors: [], connections: [], sequences: [], behaviors: [], machines: [] };
}

// ─── Tree helpers ────────────────────────────────────────────
// Option nodes are replaced by the chosen child and repeat/group nodes are
// anonymous, so most lookups search descendants, stopping at nested
// constructs that own their own copy of the same names.

function walk(node: Node, visit: (n: Node) => boolean | void): void {
  for (const c of node.children) {
    if (visit(c) === false) continue;
    walk(c, visit);
  }
}

/** All descendants named `name`, not descending into matches or into `stop` nodes. */
function all(node: Node, name: string, stop: ReadonlySet<string> = EMPTY): Node[] {
  const out: Node[] = [];
  walk(node, (n) => {
    if (n.name === name) {
      out.push(n);
      return false;
    }
    if (stop.has(n.name)) return false;
  });
  return out;
}

function one(node: Node, name: string, stop?: ReadonlySet<string>): Node | undefined {
  return all(node, name, stop)[0];
}

function has(node: Node, name: string): boolean {
  return node.children.some((c) => c.name === name);
}

const EMPTY: ReadonlySet<string> = new Set();
const BLOCKS = new Set(["field-block", "port-body", "params", "payload", "method-clauses", "port-clauses", "seq-block", "beh-block"]);

function prose(node: Node | undefined): string | undefined {
  if (node == null) return undefined;
  const raw = node.value.slice(1, -1);
  return raw.replace(/\\(.)/g, (_, c: string) => ({ n: "\n", t: "\t" })[c] ?? c);
}

/** The node's own `description` (a direct child), not one from a nested member. */
function description(node: Node): string | undefined {
  const d = node.children.find((c) => c.name === "description" || c.name === "field-note");
  return prose(d && one(d, "prose"));
}

function names(node: Node | undefined): string[] {
  return node == null ? [] : all(node, "qualified-name").map((n) => n.value);
}

class Visitor {
  constructor(private path: string) {}

  span(node: Node): Span {
    return { file: this.path, start: node.startIndex, end: node.endIndex };
  }

  file(ast: Node): SpecFile {
    const file = emptyFile(this.path);
    const items = one(ast, "top-items");
    for (const item of items?.children ?? []) {
      switch (item.name) {
        case "import-stmt":
          file.imports.push(this.import(item));
          break;
        case "system":
          this.system(item, file);
          break;
        case "data":
        case "enum":
        case "scalar":
          file.types.push(this.typeDecl(item));
          break;
        case "actor":
          file.actors.push(this.actor(item));
          break;
        case "connect":
          file.connections.push(this.connect(item));
          break;
        case "sequence":
          file.sequences.push(this.sequence(item));
          break;
        case "behavior":
          file.behaviors.push(this.behavior(item));
          break;
        case "machine":
          file.machines.push(this.machine(item));
          break;
      }
    }
    return file;
  }

  import(node: Node): Import {
    return {
      names: all(node, "import-name").map((n) => {
        const alias = one(n, "identifier");
        return { name: one(n, "qualified-name")!.value, ...(alias ? { alias: alias.value } : {}) };
      }),
      from: prose(node.children.find((c) => c.name === "prose"))!,
      span: this.span(node),
    };
  }

  type(node: Node): TypeRef {
    const args = one(node, "type-args");
    return {
      name: one(node, "qualified-name", new Set(["type-args"]))!.value,
      args: args ? all(args, "type").map((t) => this.type(t)) : [],
      optional: has(node, "optional-mark"),
      ...(has(node, "ref-mark") ? { ref: true } : {}),
      span: this.span(node),
    };
  }

  field(node: Node): Field {
    return {
      name: one(node, "identifier")!.value,
      type: this.type(one(node, "type")!),
      ...(has(node, "key-mark") ? { key: true } : {}),
      note: description(node),
      span: this.span(node),
    };
  }

  fields(node: Node | undefined): Field[] {
    return node == null ? [] : all(node, "field").map((f) => this.field(f));
  }

  typeDecl(node: Node): TypeDecl {
    const name = one(node, "identifier", BLOCKS)!.value;
    const base = { name, description: description(node), span: this.span(node) };
    if (node.name === "data") {
      return { kind: "data", ...base, fields: this.fields(one(node, "field-block")) } satisfies DataDecl;
    }
    if (node.name === "enum") {
      const values = all(node, "enum-value").map((v) => ({ name: one(v, "identifier")!.value, description: description(v) }));
      return { kind: "enum", ...base, values } satisfies EnumDecl;
    }
    return { kind: "scalar", ...base } satisfies ScalarDecl;
  }

  trigger(node: Node): Trigger {
    const schedule = one(node, "schedule");
    if (schedule) return { kind: "schedule", rule: prose(one(schedule, "prose"))! };
    return { kind: "event", event: one(node, "qualified-name")!.value };
  }

  method(node: Node): Method {
    const clauses = one(node, "method-clauses");
    const clause = (name: string) => (clauses ? all(clauses, name) : []);
    const returns = one(node, "returns");
    return {
      name: one(node, "identifier", BLOCKS)!.value,
      params: (one(node, "params") ? all(one(node, "params")!, "param") : []).map((p) => this.field(p)),
      returns: returns ? this.type(one(returns, "type")!) : undefined,
      description: description(node),
      requires: clause("requires").map((c) => prose(one(c, "prose"))!),
      ensures: clause("ensures").map((c) => prose(one(c, "prose"))!),
      emits: clause("emits").flatMap((c) => names(c)),
      fails: clause("fails").flatMap((c) => names(c)),
      triggers: clause("trigger").map((c) => this.trigger(c)),
      span: this.span(node),
    };
  }

  port(node: Node): Port {
    const clauses = one(node, "port-clauses");
    const body = one(node, "port-body");
    return {
      name: one(node, "identifier", BLOCKS)!.value,
      direction: has(node, "inbound") ? "inbound" : "outbound",
      description: description(node),
      methods: body ? all(body, "method").map((m) => this.method(m)) : [],
      publishes: clauses ? all(clauses, "publishes").flatMap((c) => names(c)) : [],
      subscribes: clauses ? all(clauses, "subscribes").flatMap((c) => names(c)) : [],
      span: this.span(node),
    };
  }

  emission(node: Node): Emission {
    const kind = node.name as Emission["kind"];
    const type = node.children.find((c) => c.name === "type");
    const payload = one(node, "payload");
    const trigger = one(node, "trigger");
    const fromList = kind === "derived" ? node.children.find((c) => c.name === "name-list") : undefined;
    const strategy = node.children.find((c) => c.name === "sequential" || c.name === "parallel") ?? one(node, "sequential") ?? one(node, "parallel");
    return {
      kind,
      name: one(node, "identifier", BLOCKS)!.value,
      type: type ? this.type(type) : undefined,
      description: description(node),
      ...(fromList ? { from: names(fromList) } : {}),
      ...(kind === "async-event" ? { strategy: (strategy?.name as "sequential" | "parallel") ?? "sequential" } : {}),
      ...(payload ? { payload: this.fields(payload) } : {}),
      ...(trigger ? { trigger: this.trigger(trigger) } : {}),
      span: this.span(node),
    };
  }

  /** Adds the system and, depth-first, every system nested in it to `file`. */
  system(node: Node, file: SpecFile, parent?: System): System {
    const localName = one(node, "identifier", BLOCKS)!.value;
    const system: System = {
      name: parent ? `${parent.name}.${localName}` : localName,
      localName,
      ...(parent ? { parent: parent.name } : {}),
      children: [],
      external: has(node, "external"),
      description: description(node),
      types: [],
      ports: [],
      methods: [],
      emissions: [],
      file: this.path,
      span: this.span(node),
    };
    file.systems.push(system);
    for (const m of one(node, "system-members")?.children ?? []) {
      switch (m.name) {
        case "system":
          system.children.push(this.system(m, file, system).name);
          break;
        case "connect":
          file.connections.push({ ...this.connect(m), scope: system.name });
          break;
        case "data":
        case "enum":
        case "scalar":
          system.types.push(this.typeDecl(m));
          break;
        case "port":
          system.ports.push(this.port(m));
          break;
        case "method":
          system.methods.push(this.method(m));
          break;
        case "signal":
        case "derived":
        case "event":
        case "async-event":
        case "runner":
          system.emissions.push(this.emission(m));
          break;
      }
    }
    return system;
  }

  actor(node: Node): Actor {
    return { name: one(node, "identifier")!.value, description: description(node), span: this.span(node) };
  }

  connect(node: Node): Connection {
    const [from, to] = node.children.filter((c) => c.name === "qualified-name").map((c) => c.value);
    return { from, to, kind: has(node, "~>") ? "event" : "call", description: description(node), span: this.span(node) };
  }

  // ─── Sequences ─────────────────────────────────────────────
  seqSteps(block: Node | undefined): SequenceStep[] {
    const stmts = block && block.children.find((c) => c.name === "seq-stmts");
    return (stmts?.children ?? []).filter((c) => c.name !== "ws").map((s) => this.seqStep(s));
  }

  seqStep(node: Node): SequenceStep {
    const span = this.span(node);
    switch (node.name) {
      case "note":
        return { kind: "note", text: prose(one(node, "prose"))!, span };
      case "loop":
        return { kind: "loop", label: prose(one(node, "prose", BLOCKS))!, steps: this.seqSteps(one(node, "seq-block")), span };
      case "alt": {
        const branches = [{ label: prose(one(node, "prose", BLOCKS)), steps: this.seqSteps(one(node, "seq-block")) }];
        for (const e of all(node, "else-branch", new Set(["seq-block"]))) {
          branches.push({ label: description(e), steps: this.seqSteps(one(e, "seq-block")) });
        }
        return { kind: "alt", branches, span };
      }
      default: {
        const from = node.children.find((c) => c.name === "qualified-name")!.value;
        const target = one(node, "msg-target")!;
        const arrow = node.children.find((c) => c.name === "-->" || c.name === "->" || c.name === "~>")?.name ?? one(node, "->", new Set(["msg-target"]))?.name;
        const message: MessageKind = arrow === "-->" ? "return" : arrow === "~>" ? "broadcast" : "call";
        const args = one(target, "call-args");
        const labelNode = one(node, "prose", new Set(["msg-target"])) ?? one(node, "type", new Set(["msg-target"]));
        return {
          kind: "message",
          from,
          to: one(target, "qualified-name")!.value,
          message,
          ...(args ? { args: args.value.slice(1, -1).trim() } : {}),
          ...(labelNode ? { label: labelNode.name === "prose" ? prose(labelNode) : labelNode.value } : {}),
          span,
        };
      }
    }
  }

  sequence(node: Node): Sequence {
    return { title: prose(one(node, "prose", BLOCKS))!, steps: this.seqSteps(one(node, "seq-block")), span: this.span(node) };
  }

  // ─── Behaviors ─────────────────────────────────────────────
  behSteps(block: Node | undefined): BehaviorStep[] {
    const stmts = block && block.children.find((c) => c.name === "beh-stmts");
    return (stmts?.children ?? []).filter((c) => c.name !== "ws").map((s) => this.behStep(s));
  }

  behStep(node: Node): BehaviorStep {
    const span = this.span(node);
    switch (node.name) {
      case "step":
        return { kind: "step", text: prose(one(node, "prose"))!, span };
      case "call":
        return { kind: "call", target: one(node, "qualified-name")!.value, description: description(node), span };
      case "emit":
        return { kind: "emit", event: one(node, "qualified-name")!.value, description: description(node), span };
      case "fail":
        return { kind: "fail", error: one(node, "qualified-name")!.value, description: description(node), span };
      case "return":
        return { kind: "return", description: description(node), span };
      case "each":
        return { kind: "each", label: prose(one(node, "prose", BLOCKS))!, body: this.behSteps(one(node, "beh-block")), span };
      default: {
        // if
        const elseNode = node.children.find((c) => c.name === "else-if");
        let elseSteps: BehaviorStep[] | undefined;
        if (elseNode) {
          const nestedIf = elseNode.children.find((c) => c.name === "if");
          elseSteps = nestedIf ? [this.behStep(nestedIf)] : this.behSteps(elseNode.children.find((c) => c.name === "beh-block"));
        }
        return {
          kind: "if",
          condition: prose(node.children.find((c) => c.name === "prose"))!,
          then: this.behSteps(node.children.find((c) => c.name === "beh-block")),
          ...(elseSteps ? { else: elseSteps } : {}),
          span,
        };
      }
    }
  }

  behavior(node: Node): Behavior {
    return {
      target: one(node, "qualified-name", BLOCKS)!.value,
      description: description(node),
      steps: this.behSteps(one(node, "beh-block")),
      span: this.span(node),
    };
  }

  // ─── Machines ──────────────────────────────────────────────
  machine(node: Node): Machine {
    const forClause = one(node, "for-clause");
    const machine: Machine = {
      name: node.children.find((c) => c.name === "identifier")!.value,
      ...(forClause ? { for: one(forClause, "qualified-name")!.value } : {}),
      description: description(node),
      finals: [],
      states: [],
      transitions: [],
      span: this.span(node),
    };
    for (const s of one(node, "machine-stmts")?.children ?? []) {
      switch (s.name) {
        case "initial":
          machine.initial = one(s, "identifier")!.value;
          break;
        case "final":
          machine.finals.push(...names(s));
          break;
        case "state":
          machine.states.push({ name: one(s, "identifier")!.value, description: description(s) });
          break;
        case "transition": {
          const [from, to] = s.children.filter((c) => c.name === "identifier").map((c) => c.value);
          const on = one(s, "on-clause");
          const when = one(s, "when-clause");
          const doClause = one(s, "do-clause");
          machine.transitions.push({
            from,
            to,
            ...(on ? { on: one(on, "qualified-name")!.value } : {}),
            ...(when ? { when: prose(one(when, "prose")) } : {}),
            do: names(doClause),
            span: this.span(s),
          });
          break;
        }
      }
    }
    return machine;
  }
}
