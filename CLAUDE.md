# Hexspec

A spec language + viewer for hexagonal architectures. The `.hex` files are the
**source of truth**; implementations are made to match them.

- `packages/lang` — grammar (`src/grammars/*.cpat`, clarity-pattern-parser),
  visitor → `SpecModel` (`src/model.ts`), validator (`src/workspace.ts`).
- `packages/ui` — React + `@j13b/ui` + `@j13b/state` presenters. A Vite plugin
  (`spec_server.ts`) serves `HEXSPEC_DIR` (default `spec/`), writes UI edits
  back, and live-pushes file changes to the browser.
- Language reference: `docs/language.md`.
- `spec/` models `@j13b/agent-harness` (Agent → Chat → Shell → Tools/FileStore) and must
  stay free of diagnostics (`packages/lang/test/harness_check.test.ts`). The small billing
  example used by most tests lives in `examples/billing/`.
- The URL hash is the route (`#/view/Agent.Chat?member=method:run&diagram=behavior:0`):
  browser back/forward step through drill-downs; `presenters/router.ts`.
- Editor highlighting is derived from the grammar (`packages/lang/src/highlight.ts`):
  keywords/operators are read from the .cpat literals automatically; when adding a
  new named construct, add it to `CONTEXT` there so its names get a colour.

Commands: `npm run dev` (UI on Vite), `npm test`, `npm run typecheck`.

## Editing specs

- One top-level system per file (`spec/agent.hex`, `spec/web.hex`, …), with the
  connects, flows and machines that belong to it. Shared types go in `shared.hex`.
  Nested systems stay inside their orchestrator's file. Import what you reference.
- Edit `.hex` files directly; the running UI updates on save.
- The UI is navigated entirely through the map (systems → members → diagrams).
  View/Edit switches between seeing a level and editing its spec text: Edit at the
  top level lists the files; inside a system it shows only that system's text.
- Keep contracts as prose. Never put implementation code in a spec.
- After editing, run `npm test` or check the UI's diagnostics: unknown types,
  undeclared events and bad port references are reported with line numbers.
- Map positions live in `spec/.layout.json`; don't hand-edit unless asked.

## Implementing a spec (spec → TypeScript with @j13b)

When asked to make code match a spec, follow these mappings:

| Spec | Implementation |
|---|---|
| `system X` | A module `x/` whose root class `X` owns all of X's state (presenter pattern). |
| `system Y` nested in `X` | X is an orchestrator: `x/y/` is a sub-module X constructs and owns. Only X's ports are public; X's `connect` lines say which child each port delegates to. |
| `data`/`enum`/`scalar` in X | Types in `x/types.ts`. Only X's methods mutate them. Top-level types go in a shared module. |
| `port inbound P { methods }` | An interface `P` implemented by `X`; the only entry points other code may call. |
| `port outbound P { methods }` | An interface `P` that `X` receives in its constructor (dependency inversion). Adapters implement it. |
| `method m(...) -> T` | An `async` method. Each `requires` is checked up front; each `fails E` is a typed error `E`. `ensures` become tests. |
| `signal s: T` | `private _sSignal = new Signal<T>(...)` + `get sBroadcast(): IBroadcast<T>`. |
| `derived d: T from a, b` | `derive(this._aSignal.broadcast, this._bSignal.broadcast, fn)`. |
| `event E { payload }` | `readonly e = new Event<EPayload>()`, notified where the spec says `emits E`. |
| `async event E parallel` | `new AsyncEvent<EPayload>(NotificationStrategy.Parallel)` (default Sequential). |
| `runner r: T` | `Runner<T>`; `on schedule "…"` → a `@j13b/scheduler` template + `Dispatcher` calling it. |
| `publishes E` on an outbound port | The port interface exposes `E` as `IEventBroadcast` for subscribers. |
| `on Other.E` / `subscribes` | Subscribe in the constructor, store the `ISubscription`, unsubscribe in `dispose()`. |
| `machine M for X.T.f` | A transition table guarding writes to `f`; reject transitions the machine doesn't list. |
| `behavior X.m` | The control flow of `m`, step by step. Each `if` is a branch, each `fail` a thrown typed error. |

Every class that subscribes must hold its subscriptions (they are weak) and
implement `dispose()`.

Note: `@j13b/state@0.2.x` has no React entry; the UI uses its own
`useSignalValue` in `packages/ui/src/hooks/`.
