import { readdirSync, readFileSync } from "node:fs";

/** Every .hex file in spec/, keyed as "spec/<name>". */
export function specFiles(): Record<string, string> {
  const dir = new URL("../../../examples/billing/", import.meta.url);
  const out: Record<string, string> = {};
  for (const f of readdirSync(dir)) if (f.endsWith(".hex")) out[`spec/${f}`] = readFileSync(new URL(f, dir), "utf8");
  return out;
}

/** The billing example on its own (everything but the orders orchestrator). */
export function billingFiles(): Record<string, string> {
  const { "spec/orders.hex": _orders, ...rest } = specFiles();
  return rest;
}
