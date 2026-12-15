import { specFiles } from "./spec_files";
import { describe, expect, test } from "vitest";
import { buildWorkspace } from "../src";

const all = () =>
  buildWorkspace(specFiles());

const one = (src: string) => buildWorkspace({ "a.hex": src });

describe("systems within systems", () => {
  test("the orders example is clean", () => {
    expect(all().diagnostics).toEqual([]);
  });

  test("nested systems get full paths, parents and children", () => {
    const { model } = all();
    const orders = model.systems.find((s) => s.name === "Orders")!;
    expect(orders.children).toEqual(["Orders.Cart", "Orders.Checkout", "Orders.Fulfillment"]);
    const checkout = model.systems.find((s) => s.name === "Orders.Checkout")!;
    expect(checkout).toMatchObject({ localName: "Checkout", parent: "Orders" });
    expect(checkout.ports.map((p) => p.name)).toEqual(["Api", "Items", "Invoicing", "Placed"]);
    // The orchestrator owns only its own members, not its children's.
    expect(orders.types.map((t) => t.name)).toEqual(["OrderRef"]);
    expect(orders.ports.map((p) => p.name)).toEqual(["Api", "Invoicing", "Events"]);
  });

  test("connections inside an orchestrator are scoped and rewritten to full paths", () => {
    const conns = all().model.connections.map((c) => [c.scope ?? "", c.from, c.kind, c.to]);
    expect(conns).toContainEqual(["Orders", "Orders.Api", "call", "Orders.Cart.Commands"]);
    expect(conns).toContainEqual(["Orders", "Orders.Checkout.Invoicing", "call", "Orders.Invoicing"]);
    expect(conns).toContainEqual(["Orders", "Orders.Fulfillment.Shipped", "event", "Orders.Events"]);
    expect(conns).toContainEqual(["", "Orders.Invoicing", "call", "Billing.Api"]);
  });

  test("warns when reaching past an orchestrator's ports", () => {
    const { diagnostics } = one(`
system Outer {
  port outbound Out { method go() }
  system Inner { port inbound In { method go() } }
}
system Other { port outbound Out { method go() } }
connect Other.Out -> Outer.Inner.In
`);
    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringContaining("Outer.Inner is encapsulated by Outer")]);
  });

  test("checks delegation direction on the orchestrator's own ports", () => {
    const { diagnostics } = one(`
system Outer {
  port outbound Out { method go() }
  system Inner { port inbound In { method go() } }
  connect Out -> Inner.In
}
`);
    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringContaining("can only delegate inward if inbound")]);
  });

  test("names resolve child, then sibling, then outward", () => {
    const { diagnostics } = one(`
system Outer {
  data Shared { id: Text }
  system A {
    event Done { item: Shared }
  }
  system B {
    method react(x: A.Done) on A.Done
  }
}
`);
    // A.Done is an event, not a type: only that one error.
    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringContaining('Unknown type "A.Done"')]);
  });
});
