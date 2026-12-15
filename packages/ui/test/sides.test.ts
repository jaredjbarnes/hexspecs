import { readdirSync, readFileSync } from "node:fs";
import { buildWorkspace } from "@hexspec/lang";
import { expect, test } from "vitest";
import { focusLayout, nodeId } from "../src/layout/hex";

const dir = new URL("../../../spec/", import.meta.url);
const files: Record<string, string> = {};
for (const f of readdirSync(dir)) if (f.endsWith(".hex")) files[f] = readFileSync(new URL(f, dir), "utf8");
const model = buildWorkspace(files).model;
const side = (scope: string) =>
  focusLayout(model, scope)
    .filter((p) => p.kind !== "focus")
    .map((p) => `${p.center.x < 0 ? "L" : "R"} ${p.kind} ${nodeId(p)}`)
    .sort();

test("the orchestrator calls in from the left; its outbound ports are stubs on the right", () => {
  expect(side("Agent.Chat")).toEqual(["L neighbor Agent", "R stub Agent.Llm", "R stub Agent.Net"]);
});

test("a sibling that both calls and is called appears once on each side", () => {
  const shell = side("Agent.Chat.Shell");
  expect(shell).toContain("L neighbor Agent.Chat.Compactor");
  expect(shell).toContain("R neighbor Agent.Chat.Compactor:out");
  expect(shell.every((s) => s.startsWith("R") || !s.includes(":out"))).toBe(true);
});
