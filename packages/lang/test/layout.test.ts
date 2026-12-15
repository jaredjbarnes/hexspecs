import { billingFiles } from "./spec_files";
import { expect, test } from "vitest";
import { axialToPixel, honeycomb, layoutMap, pixelToAxial, spiral, systemMembers } from "../../ui/src/layout/hex";
import { buildWorkspace } from "../src";

const model = () => buildWorkspace(billingFiles()).model;

test("spiral rings have 1, 7, 19 cells", () => {
  expect([0, 1, 2].map((k) => spiral(k).length)).toEqual([1, 7, 19]);
});

test("pixel/axial round-trip", () => {
  for (const a of spiral(3)) expect(pixelToAxial(axialToPixel(a))).toEqual(a);
});

test("every system and actor gets a unique cell; pins are honored", () => {
  const m = model();
  const placed = layoutMap(m, { Email: { q: 3, r: -1 } });
  expect(placed.length).toBe(m.systems.length + m.actors.length);
  expect(new Set(placed.map((p) => `${p.cell.q},${p.cell.r}`)).size).toBe(placed.length);
  expect(placed.find((p) => p.name === "Email")!.cell).toEqual({ q: 3, r: -1 });
});

test("honeycomb has a cell for every member", () => {
  const m = model();
  const billing = m.systems.find((s) => s.name === "Billing")!;
  const members = systemMembers(billing, m);
  const cells = honeycomb({ x: 0, y: 0 }, members);
  expect(cells.filter((c) => c.member).length).toBe(members.length);
});
