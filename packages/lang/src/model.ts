// The Hexspec model: what a spec file *means*, independent of its syntax.
// Everything here is plain JSON-serializable data so it can be exported for
// Claude, diffed, and rendered by any view layer.

export interface Span {
  file: string;
  start: number;
  end: number;
}

export interface TypeRef {
  name: string;
  args: TypeRef[];
  optional: boolean;
  /** `ref T`: an id pointing to a T, not a T held inside. */
  ref?: boolean;
  span: Span;
}

export interface Field {
  name: string;
  type: TypeRef;
  /** `key`: identifies its record; what a `ref` resolves through. */
  key?: boolean;
  note?: string;
  span: Span;
}

export interface DataDecl {
  kind: "data";
  name: string;
  description?: string;
  fields: Field[];
  span: Span;
}

export interface EnumValue {
  name: string;
  description?: string;
}

export interface EnumDecl {
  kind: "enum";
  name: string;
  description?: string;
  values: EnumValue[];
  span: Span;
}

export interface ScalarDecl {
  kind: "scalar";
  name: string;
  description?: string;
  span: Span;
}

export type TypeDecl = DataDecl | EnumDecl | ScalarDecl;

export type Trigger =
  | { kind: "schedule"; rule: string }
  | { kind: "event"; event: string };

export interface Method {
  name: string;
  params: Field[];
  returns?: TypeRef;
  description?: string;
  requires: string[];
  ensures: string[];
  emits: string[];
  fails: string[];
  triggers: Trigger[];
  span: Span;
}

export type PortDirection = "inbound" | "outbound";

export interface Port {
  name: string;
  direction: PortDirection;
  description?: string;
  methods: Method[];
  publishes: string[];
  subscribes: string[];
  span: Span;
}

/**
 * Each emission kind maps 1:1 onto a @j13b/state primitive:
 *   signal      → Signal<T>, exposed as IBroadcast<T>
 *   derived     → DerivedSignal
 *   event       → Event<T>
 *   async-event → AsyncEvent<T> (NotificationStrategy.Sequential | Parallel)
 *   runner      → Runner<T>
 */
export type EmissionKind = "signal" | "derived" | "event" | "async-event" | "runner";

export interface Emission {
  kind: EmissionKind;
  name: string;
  type?: TypeRef;
  description?: string;
  from?: string[];
  strategy?: "sequential" | "parallel";
  payload?: Field[];
  trigger?: Trigger;
  span: Span;
}

export interface System {
  /** Full dotted path, e.g. "Orders.Checkout" for a system nested in Orders. Unique; used as the id. */
  name: string;
  /** The name as written in its declaration, e.g. "Checkout". */
  localName: string;
  /** Full name of the enclosing (orchestrating) system, if nested. */
  parent?: string;
  /** Full names of directly nested systems. */
  children: string[];
  external: boolean;
  description?: string;
  types: TypeDecl[];
  ports: Port[];
  methods: Method[];
  emissions: Emission[];
  file: string;
  span: Span;
}

export interface Connection {
  /** System.Port. Written relative to `scope`; the workspace rewrites both ends to full paths. */
  from: string;
  to: string;
  /** Full name of the system the connect statement is written inside (an orchestrator wiring its children). */
  scope?: string;
  kind: "call" | "event";
  description?: string;
  span: Span;
}

export interface Actor {
  name: string;
  description?: string;
  span: Span;
}

export interface ImportName {
  name: string;
  alias?: string;
}

export interface Import {
  names: ImportName[];
  from: string;
  span: Span;
}

// ─── Sequences ───────────────────────────────────────────────
export type MessageKind = "call" | "return" | "broadcast";

export type SequenceStep =
  | { kind: "message"; from: string; to: string; message: MessageKind; args?: string; label?: string; span: Span }
  | { kind: "note"; text: string; span: Span }
  | { kind: "alt"; branches: { label?: string; steps: SequenceStep[] }[]; span: Span }
  | { kind: "loop"; label: string; steps: SequenceStep[]; span: Span };

export interface Sequence {
  title: string;
  steps: SequenceStep[];
  span: Span;
}

// ─── Behaviors ───────────────────────────────────────────────
export type BehaviorStep =
  | { kind: "step"; text: string; span: Span }
  | { kind: "call"; target: string; description?: string; span: Span }
  | { kind: "emit"; event: string; description?: string; span: Span }
  | { kind: "fail"; error: string; description?: string; span: Span }
  | { kind: "return"; description?: string; span: Span }
  | { kind: "if"; condition: string; then: BehaviorStep[]; else?: BehaviorStep[]; span: Span }
  | { kind: "each"; label: string; body: BehaviorStep[]; span: Span };

export interface Behavior {
  target: string; // System.method
  description?: string;
  steps: BehaviorStep[];
  span: Span;
}

// ─── State machines ──────────────────────────────────────────
export interface Transition {
  from: string;
  to: string;
  on?: string;
  when?: string;
  do: string[];
  span: Span;
}

export interface Machine {
  name: string;
  for?: string;
  description?: string;
  initial?: string;
  finals: string[];
  states: { name: string; description?: string }[];
  transitions: Transition[];
  span: Span;
}

// ─── Files & workspace ───────────────────────────────────────
export interface SpecFile {
  path: string;
  imports: Import[];
  types: TypeDecl[];
  /** Every system in the file, nested ones included (parents before children). */
  systems: System[];
  actors: Actor[];
  connections: Connection[];
  sequences: Sequence[];
  behaviors: Behavior[];
  machines: Machine[];
}

export type Severity = "error" | "warning";

export interface Diagnostic {
  severity: Severity;
  message: string;
  span: Span;
  line: number;
  column: number;
}

export interface SpecModel {
  files: SpecFile[];
  systems: System[];
  types: TypeDecl[];
  actors: Actor[];
  connections: Connection[];
  sequences: Sequence[];
  behaviors: Behavior[];
  machines: Machine[];
}

export const BUILTIN_TYPES = new Set([
  "Text",
  "Number",
  "Integer",
  "Boolean",
  "Timestamp",
  "Date",
  "Duration",
  "Bytes",
  "Any",
  "Void",
  "list",
  "set",
  "map",
]);
