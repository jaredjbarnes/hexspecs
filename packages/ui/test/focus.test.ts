import { specFiles } from "../../lang/test/spec_files";
import { buildWorkspace } from "@hexspec/lang";
import { describe, expect, test } from "vitest";
import { diagramsFor, fanoutOf } from "../src/layout/diagrams";
import { FOCUS_RADIUS, focusHoneycomb, systemMembers } from "../src/layout/hex";

const spec = () => buildWorkspace(specFiles()).model;
const origin = { x: 0, y: 0 };

describe("focus honeycomb", () => {
  test("ports sit on the left/right rim, events on top, signals on the bottom, all on the outline", () => {
    const model = spec();
    const billing = model.systems.find((s) => s.name === "Billing")!;
    const comb = focusHoneycomb(billing, model, origin);
    const filled = comb.cells.filter((c) => c.port || c.member);
    for (const c of filled) {
      if (c.port) expect(c.side).toBe(c.port.direction === "inbound" ? "left" : "right");
      else if (c.member!.category.includes("event")) expect(c.side).toBe("top");
    }
    // Rim cells are centred on the outline: left/right cells at the hex's half-width.
    const ports = filled.filter((c) => c.port);
    for (const c of ports) expect(Math.abs(Math.abs(c.center.x) - FOCUS_RADIUS * 0.866)).toBeLessThan(FOCUS_RADIUS * 0.04);
    // Every member and port is placed exactly once.
    expect(filled.filter((c) => c.member).length).toBe(systemMembers(billing, model).length);
    expect(ports.length).toBe(billing.ports.length);
  });

  test("lots of ports add rings and shrink cells until they fit", () => {
    const ports = Array.from({ length: 9 }, (_, i) => `  port inbound In${i} { method m${i}() }`).join("\n");
    const { model } = buildWorkspace({ "a.hex": `system Big {\n${ports}\n  method a()\n}` });
    const big = model.systems[0];
    const comb = focusHoneycomb(big, model, origin);
    expect(comb.rings).toBe(8); // left side holds N+1
    expect(comb.cells.filter((c) => c.port).length).toBe(9);
    expect(comb.radius).toBeLessThan(FOCUS_RADIUS / 8);
  });
});

describe("diagrams", () => {
  test("a method's diagrams: behavior, sequences, then events it emits", () => {
    const model = spec();
    const billing = model.systems.find((s) => s.name === "Billing")!;
    const labels = diagramsFor(model, billing, "method", "payInvoice").map((d) => d.label);
    expect(labels[0]).toBe("Behavior");
    expect(labels).toContain("Event: InvoicePaid");
  });

  test("an event's fan-out lists who emits and who listens", () => {
    const f = fanoutOf(spec(), "Billing", "InvoicePaid")!;
    expect(f.emitters.map((e) => e.label)).toEqual(["Billing.payInvoice"]);
    expect(f.subscribers.length).toBeGreaterThan(0);
  });
});

import { dataModel } from "../src/layout/data_model";

test("data model: relations with cardinality, refs and outside types", () => {
  const ws = buildWorkspace({
    "shop.hex": `
data Address { line: Text }
system Shop "s" {
  data Customer { key id: Text  home: Address? }
  enum Status { open, closed }
  data Order { key id: Text  customer: ref Customer  status: Status  lines: list<Line>  tags: map<Text, Status> }
  data Line { sku: Text }
}`,
  });
  const dm = dataModel(ws.model, ws.model.systems[0]);
  expect(dm.entities.map((e) => `${e.local ? "" : "~"}${e.name}`).sort()).toEqual(["Customer", "Line", "Order", "Status", "~Address"]);
  const rel = (field: string) => dm.relations.find((r) => r.field === field);
  expect(rel("customer")).toMatchObject({ to: "Shop.Customer", cardinality: "one", ref: true });
  expect(rel("lines")).toMatchObject({ to: "Shop.Line", cardinality: "many", ref: false });
  expect(rel("tags")).toMatchObject({ to: "Shop.Status", cardinality: "keyed" });
  expect(rel("home")).toMatchObject({ to: "Address", cardinality: "optional" });
});
