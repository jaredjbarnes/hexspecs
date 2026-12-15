# The Hexspec language

A `.hex` file describes **what** a system is and does, never **how**. Contracts,
conditions and steps are prose in double quotes. Grammar sources live in
`packages/lang/src/grammars/*.cpat` (clarity-pattern-parser).

Comments start with `#`. Whitespace and newlines are free-form.

## Files and imports

```
import { Money, CustomerId as CustId, Billing } from "./shared.hex"
```

Any top-level name can be imported: types, systems, actors. A system's own data
can be referenced from elsewhere as `System.Type` (e.g. `Billing.Invoice`)
once the system is visible (declared in the file or imported).

## Types

| Form | Meaning |
|---|---|
| `scalar CustomerId "UUID"` | An opaque value type |
| `data Money "desc" { amount: Integer "note"  currency: Text }` | A record |
| `enum InvoiceStatus { draft, issued, paid }` | A closed set of values |

Built-ins: `Text Number Integer Boolean Timestamp Date Duration Bytes Any Void`,
generics `list<T> set<T> map<K, V>`, and `T?` for optional.

### Relationships between data

A field whose type is another `data` or `enum` is a relationship. How many it
holds comes from the type: `T` one, `T?` zero or one, `list<T>`/`set<T>` many,
`map<K, T>` many by key.

| Form | Meaning |
|---|---|
| `lines: list<Line>` | **Holds**: the lines live inside the order |
| `customer: ref Customer` | **Points to**: stored as the customer's id, not a copy |
| `key id: CustomerId` | The field that identifies the record; what a `ref` resolves through |

```
data Order {
  key id: OrderId
  customer: ref Customer "who placed it"
  lines: list<Line>
}
```

`ref T` must name a `data` type, and that type should mark a `key` (a warning
otherwise). Every system's data opens as a **Data model** diagram: its own types,
plus faded boxes for types it uses from outside; solid lines hold, dashed lines point.

Types declared at top level are a **shared kernel**. Types declared inside a
system are the data that system **protects**: only its own methods change them.

## Systems

```
[external] system Billing "description" {
  data / enum / scalar ...              # protected data
  port inbound Api "desc" { method ... }   # what others may call
  port outbound Payments { method ... }    # what this system needs from others
  port outbound Notifications publishes InvoicePaid, InvoiceIssued
  port inbound Inbox subscribes Other.SomeEvent
  method internalThing(...)             # not reachable through a port
  <emissions>
}
```

### Methods and contracts

```
method payInvoice(id: InvoiceId) -> Invoice "description"
  requires "precondition in prose"      # repeatable
  ensures  "postcondition in prose"     # repeatable
  emits InvoicePaid, PaymentFailed      # events of this system
  fails InvoiceNotFound, AlreadyPaid    # named failure cases
  on Billing.InvoicePaid                # triggered by an event
  on schedule "daily 02:00 UTC"         # triggered by a recurrence (@j13b/scheduler)
```

### Emissions: what a system broadcasts

| Keyword | @j13b/state primitive |
|---|---|
| `signal name: T "desc"` | `Signal<T>`, exposed as `IBroadcast<T>` |
| `derived name: T from a, b "desc"` | `DerivedSignal<T>` / `derive(a, b, fn)` |
| `event Name "desc" { field: T }` | `Event<Payload>` |
| `async event Name [sequential\|parallel] { ... }` | `AsyncEvent<Payload>` with `NotificationStrategy` |
| `runner name: T "desc" [on schedule "..."]` | `Runner<T>` |

## Topology

```
actor Customer "desc"
connect Billing.Payments -> Stripe.Charges        # calls: outbound → inbound
connect Billing.Notifications ~> Email.Inbox      # events cross this port
```

## Sequences

```
sequence "Pay an invoice" {
  Customer -> Billing.payInvoice(id)     # call
  Stripe --> Billing: ChargeResult       # return
  Billing ~> InvoicePaid                 # broadcast
  note "free text"
  alt "condition" { ... } else "other" { ... }
  loop "for each line" { ... }
}
```

## Behaviors (a method as a prose flowchart)

```
behavior Billing.payInvoice "desc" {
  step "load the invoice"
  if "invoice is missing" { fail InvoiceNotFound } else { ... }
  each "line item" { ... }
  call Payments.charge "why"
  emit InvoicePaid
  return "the updated invoice"
}
```

## State machines

```
machine InvoiceLifecycle for Billing.Invoice.status "desc" {
  initial draft
  state issued "desc"
  draft -> issued on issueInvoice
  issued -> void on voidInvoice when "no payments" do notifyCustomer
  final paid, void
}
```

When `for` names an enum field, the validator checks states against the enum.


## Systems within systems (orchestrators)

A system that is too complex to be one unit owns smaller systems and wires them
together. Outside systems only see the outer system's ports.

```
system Orders {
  port inbound Api { method checkout(order: OrderRef) -> Checkout.Receipt }
  port outbound Invoicing { method issueInvoice(...) -> Billing.Invoice }

  system Checkout { port inbound Api { ... }  port outbound Invoicing { ... } }
  system Cart { ... }

  connect Api -> Checkout.Api                 # outer inbound delegates to a child
  connect Checkout.Invoicing -> Invoicing     # a child feeds the outer outbound port
}
connect Orders.Invoicing -> Billing.Api
```

- Full names are dotted: `Orders.Checkout`, `Orders.Checkout.Receipt`.
- Inside a system, names resolve child → sibling → outward → file scope, so
  `Checkout.Receipt` works anywhere inside Orders. Unqualified types also look
  in enclosing systems (an orchestrator can own types its children share).
- `connect` inside a system is relative to it; a bare port name is its own port.
- Connecting straight to a nested system from outside its orchestrator is a
  warning: connect to the orchestrator's ports and let it delegate.
- A port may `publish` an event raised by one of its children (`Fulfillment.OrderShipped`).
- In the UI: the top level shows root systems; click a hex to open it, click a
  ⬡ subsystem cell to drill further, Up / Backspace / the breadcrumb to go back.
