import { expect, test } from "vitest";
import { buildWorkspace } from "../src";

const spec = `
system Shop "s" {
  data Customer { key id: Text  name: Text }
  data Line { sku: Text  qty: Integer }
  data Order {
    key id: Text
    customer: ref Customer "who placed it"
    lines: list<Line>
    previous: ref Order?
  }
  data Note { about: ref Line }
}
`;

test("ref and key parse, and refs are checked", () => {
  const ws = buildWorkspace({ "shop.hex": spec });
  const order = ws.model.systems[0].types.find((t) => t.name === "Order");
  expect(order?.kind).toBe("data");
  if (order?.kind !== "data") return;
  expect(order.fields[0]).toMatchObject({ name: "id", key: true });
  expect(order.fields[1].type).toMatchObject({ name: "Customer", ref: true, optional: false });
  expect(order.fields[2].type.ref).toBeUndefined();
  expect(order.fields[3].type).toMatchObject({ name: "Order", ref: true, optional: true });
  // Line has no key, so a ref to it warns.
  expect(ws.diagnostics.map((d) => d.message)).toEqual([`Line has no key field, so "ref Line" has nothing to point at. Mark one with "key".`]);
});

test("a field may still be called key or ref", () => {
  const ws = buildWorkspace({ "a.hex": `system A "a" { data D { key: Text  ref: Text } }` });
  expect(ws.diagnostics).toEqual([]);
});
