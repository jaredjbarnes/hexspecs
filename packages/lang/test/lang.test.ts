import { billingFiles } from "./spec_files";
import { describe, expect, test } from "vitest";
import { buildWorkspace, parseFile } from "../src";

const example = () => buildWorkspace(billingFiles());

describe("example spec", () => {
  test("has no diagnostics", () => {
    expect(example().diagnostics).toEqual([]);
  });

  test("builds systems, ports, methods and emissions", () => {
    const billing = example().model.systems.find((s) => s.name === "Billing")!;
    expect(billing.description).toBe("Owns invoices and payment attempts");
    expect(billing.types.map((t) => t.name)).toEqual(["Invoice", "LineItem", "ChargeResult", "ReconcileReport", "InvoiceStatus"]);

    const api = billing.ports.find((p) => p.name === "Api")!;
    expect(api.direction).toBe("inbound");
    const issue = api.methods[0];
    expect(issue.name).toBe("issueInvoice");
    expect(issue.params.map((p) => `${p.name}:${p.type.name}`)).toEqual(["customer:CustomerId", "lines:list"]);
    expect(issue.params[1].type.args[0].name).toBe("LineItem");
    expect(issue.requires).toEqual(["customer exists and is active", "lines is not empty"]);
    expect(issue.emits).toEqual(["InvoiceIssued"]);
    expect(issue.fails).toEqual(["CustomerNotFound", "EmptyInvoice"]);
    expect(api.methods[1].description).toBe("Charge the customer for an issued invoice");

    expect(billing.ports.find((p) => p.name === "Notifications")!.publishes).toEqual(["InvoiceIssued", "InvoicePaid"]);

    const kinds = Object.fromEntries(billing.emissions.map((e) => [e.name, e.kind]));
    expect(kinds).toEqual({
      openInvoices: "signal",
      outstandingTotal: "derived",
      InvoiceIssued: "event",
      InvoicePaid: "async-event",
      PaymentFailed: "event",
      nightlyReconcile: "runner",
    });
    const paid = billing.emissions.find((e) => e.name === "InvoicePaid")!;
    expect(paid.strategy).toBe("parallel");
    expect(paid.payload?.map((f) => f.name)).toEqual(["invoice"]);
    expect(billing.emissions.find((e) => e.name === "outstandingTotal")!.from).toEqual(["openInvoices"]);
    expect(billing.emissions.find((e) => e.name === "nightlyReconcile")!.trigger).toEqual({ kind: "schedule", rule: "daily 02:00 UTC" });
  });

  test("builds topology, flows and machines", () => {
    const { model } = example();
    expect(model.connections.map((c) => [c.from, c.kind, c.to])).toEqual([
      ["Billing.Payments", "call", "Stripe.Charges"],
      ["Billing.Notifications", "event", "Email.Inbox"],
      ["Billing.Notifications", "event", "Ledger.Postings"],
    ]);
    expect(model.systems.find((s) => s.name === "Stripe")!.external).toBe(true);

    const seq = model.sequences[0];
    expect(seq.title).toBe("Pay an invoice");
    expect(seq.steps[0]).toMatchObject({ kind: "message", from: "User", to: "Billing.payInvoice", message: "call", args: "id" });
    const alt = seq.steps[2];
    expect(alt.kind).toBe("alt");
    if (alt.kind === "alt") {
      expect(alt.branches.map((b) => b.label)).toEqual(["charge succeeds", "card declined"]);
      expect(alt.branches[0].steps[0]).toMatchObject({ message: "return", label: "ChargeResult" });
      expect(alt.branches[0].steps[1]).toMatchObject({ message: "broadcast", to: "InvoicePaid" });
    }

    const beh = model.behaviors[0];
    expect(beh.target).toBe("Billing.payInvoice");
    expect(beh.steps.map((s) => s.kind)).toEqual(["step", "if", "if", "call", "if", "return"]);
    const last = beh.steps[4];
    if (last.kind === "if") expect(last.else?.[0]).toMatchObject({ kind: "emit", event: "PaymentFailed" });

    const m = model.machines[0];
    expect(m.initial).toBe("draft");
    expect(m.finals).toEqual(["paid", "void"]);
    expect(m.transitions[2]).toMatchObject({ from: "issued", to: "void", on: "voidInvoice", when: "no payments recorded" });
  });
});

describe("imports and diagnostics", () => {
  test("missing import is reported", () => {
    const r = buildWorkspace({ "a.hex": 'import { Money } from "./nope.hex"' });
    expect(r.diagnostics[0].message).toMatch(/Cannot find file/);
  });

  test("unknown type is reported with position", () => {
    const r = buildWorkspace({ "a.hex": "system A {\n  signal x: Mystery\n}" });
    expect(r.diagnostics[0]).toMatchObject({ severity: "error", line: 2 });
    expect(r.diagnostics[0].message).toMatch(/Unknown type "Mystery"/);
  });

  test("aliased and qualified imports resolve", () => {
    const r = buildWorkspace({
      "shared.hex": "scalar Id\nsystem Core {\n  data Thing { id: Id }\n}",
      "app.hex": 'import { Id as Key, Core } from "./shared.hex"\nsystem App {\n  signal current: Core.Thing\n  signal key: Key\n}',
    });
    expect(r.diagnostics).toEqual([]);
  });

  test("emitting an undeclared event is an error", () => {
    const r = buildWorkspace({ "a.hex": "system A {\n  method go() emits Nope\n}" });
    expect(r.diagnostics[0].message).toMatch(/emits "Nope"/);
  });

  test("syntax errors carry line numbers", () => {
    const r = parseFile("a.hex", "system A {\n  signal : Text\n}");
    expect(r.file).toBeNull();
    expect(r.diagnostics[0].line).toBe(2);
  });
});
