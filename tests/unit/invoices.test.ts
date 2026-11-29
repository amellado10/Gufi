import { describe, expect, it } from "vitest";
import { displayStatus, draftPayload, draftTotals, invoiceNumber, invoiceShareMessage, publicInvoice } from "@/features/invoices/model";

const base = { status: "issued" as const, total_cents: 10700, paid_cents: 0, due_date: "2026-12-15" };

describe("invoice status", () => {
  it("derives paid, partly paid and overdue from payments and the due date", () => {
    expect(displayStatus({ ...base, status: "draft" }, "2026-12-01")).toBe("draft");
    expect(displayStatus(base, "2026-12-01")).toBe("issued");
    expect(displayStatus({ ...base, paid_cents: 5000 }, "2026-12-01")).toBe("partly_paid");
    expect(displayStatus({ ...base, paid_cents: 5000 }, "2026-12-16")).toBe("overdue");
    expect(displayStatus({ ...base, paid_cents: 10700 }, "2027-01-30")).toBe("paid");
    expect(displayStatus({ ...base, status: "void" }, "2027-01-30")).toBe("void");
  });

  it("numbers invoices INV-0001", () => {
    expect(invoiceNumber(7)).toBe("INV-0007");
    expect(invoiceNumber(null)).toBe("Draft");
  });
});

describe("draft editor", () => {
  it("totals like the database (half-up)", () => {
    expect(draftTotals([{ quantity: "1.5", unit_price: "333.33" }, { quantity: "1", unit_price: "1,000.01" }, { quantity: "x", unit_price: "5" }], 700)).toEqual({
      subtotal: 150001,
      tax: 10500,
      total: 160501,
    });
    expect(draftTotals([{ quantity: "1", unit_price: "100" }], 0).total).toBe(10000);
  });

  it("validates lines, dates and the tax rate", () => {
    const ok = { client_id: "3f2a9c1e-8b7d-4e6f-a5c4-b3d2e1f0a9b8", project_id: "", language: "es", tax_rate_bps: 700, issue_date: "", due_date: "", client_note: "", internal_note: "", items: [] };
    expect(draftPayload.safeParse(ok).success).toBe(true);
    expect(draftPayload.safeParse({ ...ok, tax_rate_bps: 500 }).success).toBe(false);
    expect(draftPayload.safeParse({ ...ok, issue_date: "2026-12-10", due_date: "2026-12-01" }).success).toBe(false);
    const bad = draftPayload.safeParse({ ...ok, items: [{ description: "", quantity: "abc", unit_price: "x" }] });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues.map((i) => i.path.join("."))).toEqual(expect.arrayContaining(["items.0.description", "items.0.quantity", "items.0.unit_price"]));
  });
});

describe("sharing", () => {
  it("writes the message in the invoice's language", () => {
    const es = invoiceShareMessage("es", { contactName: "Ana Pérez (CFO)", number: 3, total: "$1,070.00", due: "Dec 15", link: "https://os.gufi.io/i/x", sender: "Adrián" });
    expect(es.subject).toBe("Factura INV-0003 · Güfi");
    expect(es.body).toContain("Hola Ana:");
    expect(es.body).toContain("https://os.gufi.io/i/x");
    expect(invoiceShareMessage("en", { contactName: "", number: 3, total: "$1", due: "Dec 15", link: "l", sender: "A" }).body.startsWith("Hi,")).toBe(true);
  });

  it("the client page only accepts the public shape", () => {
    expect(publicInvoice.safeParse({ number: 1 }).success).toBe(false);
  });
});
