import type { EmissionKind } from "@hexspec/lang";
import type { MemberCategory } from "../layout/hex";

export const CATEGORY_LABEL: Record<MemberCategory, string> = {
  system: "system",
  data: "data",
  enum: "enum",
  scalar: "scalar",
  method: "method",
  signal: "signal",
  derived: "derived",
  event: "event",
  "async-event": "async event",
  runner: "runner",
  machine: "machine",
};

export const CATEGORY_GLYPH: Record<MemberCategory, string> = {
  system: "⬡",
  data: "D",
  enum: "E",
  scalar: "S",
  method: "ƒ",
  signal: "◉",
  derived: "◎",
  event: "⚡",
  "async-event": "⚡",
  runner: "▶",
  machine: "⟳",
};

/** How each emission kind is implemented with @j13b/state. */
export const EMISSION_PRIMITIVE: Record<EmissionKind, { primitive: string; summary: string }> = {
  signal: { primitive: "Signal<T> → IBroadcast<T>", summary: "Observable current state; latest value wins." },
  derived: { primitive: "DerivedSignal<T>", summary: "Computed from other signals; read-only." },
  event: { primitive: "Event<T>", summary: "Fire-and-forget; subscribers run synchronously." },
  "async-event": { primitive: "AsyncEvent<T>", summary: "Awaitable; the emitter can wait for subscribers." },
  runner: { primitive: "Runner<T>", summary: "Async job with status, progress and error." },
};
