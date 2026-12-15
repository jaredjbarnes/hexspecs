import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { highlight, vocabulary } from "../src";

const src = `# billing
system Billing "Takes payments" {
  data Invoice { id: InvoiceId  total: Money? }
  event InvoicePaid { invoice: Invoice }
  method pay(id: InvoiceId) -> Invoice
    emits InvoicePaid
}
connect Billing.Api -> Stripe.Charges
`;

const text = (t: { start: number; end: number }) => src.slice(t.start, t.end);

describe("highlighter", () => {
  it("derives keywords and operators from the grammar", () => {
    const v = vocabulary();
    for (const k of ["system", "data", "method", "emits", "async", "machine", "sequence", "behavior", "import", "inbound"]) expect(v.keywords).toContain(k);
    expect(v.operators).toEqual(expect.arrayContaining(["->", "~>", "-->"]));
  });

  it("classifies names by the construct they sit in", () => {
    const tokens = highlight(src)!;
    const find = (s: string, nth = 0) => tokens.filter((t) => text(t) === s)[nth];
    expect(find("# billing").kind).toBe("comment");
    expect(find("system").kind).toBe("keyword");
    expect(find("Billing")).toMatchObject({ kind: "namespace", declaration: true });
    expect(find('"Takes payments"').kind).toBe("string");
    expect(find("Invoice")).toMatchObject({ kind: "type", declaration: true });
    expect(find("Invoice", 1)).toMatchObject({ kind: "type" });
    expect(find("total")).toMatchObject({ kind: "property", declaration: true });
    expect(find("InvoicePaid")).toMatchObject({ kind: "event", declaration: true });
    expect(find("InvoicePaid", 1).kind).toBe("event");
    expect(find("pay")).toMatchObject({ kind: "function", declaration: true });
    expect(find("id", 1).kind).toBe("parameter");
    expect(find("->").kind).toBe("operator");
    expect(find("Billing.Api").kind).toBe("interface");
  });

  it("highlights the example spec and returns null on syntax errors", () => {
    const spec = readFileSync(new URL("../../../examples/billing/billing.hex", import.meta.url), "utf8"); // one file
    const tokens = highlight(spec)!;
    expect(tokens.length).toBeGreaterThan(200);
    for (let i = 1; i < tokens.length; i++) expect(tokens[i].start).toBeGreaterThanOrEqual(tokens[i - 1].end);
    expect(highlight("system {")).toBeNull();
  });
});
