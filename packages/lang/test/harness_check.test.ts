import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildWorkspace } from "../src";

// The main spec in spec/ models @j13b/agent-harness. It should stay clean.
test("the agent-harness spec has no errors or warnings", () => {
  const dir = new URL("../../../spec/", import.meta.url);
  const files: Record<string, string> = {};
  for (const f of readdirSync(dir)) if (f.endsWith(".hex")) files[`spec/${f}`] = readFileSync(new URL(f, dir), "utf8");
  const ws = buildWorkspace(files);
  expect(ws.diagnostics.map((d) => `${d.severity} ${d.span.file}:${d.line}:${d.column} ${d.message}`)).toEqual([]);
  expect(ws.failed).toEqual([]);
});
