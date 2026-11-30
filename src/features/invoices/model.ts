// Invoices: statuses, labels (es/en), numbering, editor payload and the client share message.
// Money is integer cents; totals use the same rounding as the database (half-up).
import { z } from "zod";
import { CircleCheck, CircleDashed, CircleX, Clock, FileText, TriangleExclamationPoint, type LucideIcon } from "lucide-react";
import { parseMoneyToCents } from "@/features/pipeline/model";
import { lineTotalCents, parseQuantity, taxCents, type Lang } from "@/features/proposals/model";
import type { Tone } from "@/components/ui/badge";
import type { Enums } from "@/types/database";

export type InvoiceStatus = Enums<"invoice_status">;
export type PaymentMethod = Enums<"payment_method">;
export type DisplayStatus = "draft" | "issued" | "partly_paid" | "paid" | "overdue" | "void";

export const invoiceNumber = (n: number | null) => (n ? `INV-${String(n).padStart(4, "0")}` : "Draft");

// What to show for an invoice today: payments and the due date decide among the issued states.
export function displayStatus(inv: { status: InvoiceStatus; total_cents: number; paid_cents: number; due_date: string | null }, today: string): DisplayStatus {
  if (inv.status !== "issued") return inv.status;
  if (inv.paid_cents >= inv.total_cents) return "paid";
  if (inv.due_date && inv.due_date < today) return "overdue";
  return inv.paid_cents > 0 ? "partly_paid" : "issued";
}

export const STATUS: Record<DisplayStatus, { label: string; tone: Tone; icon: LucideIcon }> = {
  draft: { label: "Draft", tone: "neutral", icon: CircleDashed },
  issued: { label: "Issued", tone: "info", icon: FileText },
  partly_paid: { label: "Partly paid", tone: "warning", icon: Clock },
  paid: { label: "Paid", tone: "good", icon: CircleCheck },
  overdue: { label: "Overdue", tone: "critical", icon: TriangleExclamationPoint },
  void: { label: "Void", tone: "neutral", icon: CircleX },
};

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "transfer", label: "Bank transfer / ACH" },
  { value: "yappy", label: "Yappy" },
  { value: "card", label: "Card" },
  { value: "cash", label: "Cash" },
  { value: "check", label: "Check" },
  { value: "other", label: "Other" },
];

export const LABELS: Record<Lang, Record<string, string>> = {
  es: {
    invoice: "Factura",
    number: "N.º",
    billTo: "Facturar a",
    issued: "Fecha de emisión",
    due: "Vence",
    description: "Descripción",
    qty: "Cant.",
    unitPrice: "Precio unitario",
    amount: "Importe",
    subtotal: "Subtotal",
    tax: "ITBMS",
    total: "Total",
    paid: "Pagado",
    balance: "Saldo pendiente",
    paidInFull: "Pagada",
    howToPay: "Datos para el pago",
    notes: "Notas",
    fiscal: "Factura fiscal N.º",
    notFiscal: "Documento no fiscal. La factura electrónica se emite por separado.",
    void: "Anulada",
    download: "Descargar PDF",
    taxId: "RUC",
  },
  en: {
    invoice: "Invoice",
    number: "No.",
    billTo: "Bill to",
    issued: "Issue date",
    due: "Due",
    description: "Description",
    qty: "Qty",
    unitPrice: "Unit price",
    amount: "Amount",
    subtotal: "Subtotal",
    tax: "ITBMS",
    total: "Total",
    paid: "Paid",
    balance: "Balance due",
    paidInFull: "Paid",
    howToPay: "Payment details",
    notes: "Notes",
    fiscal: "Tax invoice no.",
    notFiscal: "This is not a tax invoice. The official electronic invoice is issued separately.",
    void: "Void",
    download: "Download PDF",
    taxId: "Tax ID",
  },
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

// What the draft editor sends. Totals are recomputed by the database; this is for validation.
export const draftPayload = z
  .object({
    client_id: z.uuid("Choose a client."),
    project_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    language: z.enum(["es", "en"]),
    tax_rate_bps: z.union([z.literal(0), z.literal(700)]),
    issue_date: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
    due_date: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
    client_note: text(4000),
    internal_note: text(4000),
    items: z
      .array(z.object({ description: z.string().trim().min(1, "Every line needs a description.").max(500), quantity: z.string().max(12), unit_price: z.string().max(20) }))
      .max(100),
  })
  .superRefine((v, ctx) => {
    if (v.issue_date && v.due_date && v.due_date < v.issue_date) ctx.addIssue({ code: "custom", path: ["due_date"], message: "The due date can't be before the issue date." });
    v.items.forEach((it, i) => {
      if (parseQuantity(it.quantity) === "invalid") ctx.addIssue({ code: "custom", path: ["items", i, "quantity"], message: "Quantity like 1 or 2.5" });
      const price = parseMoneyToCents(it.unit_price);
      if (price === "invalid" || price === null) ctx.addIssue({ code: "custom", path: ["items", i, "unit_price"], message: "Price like 1,850.00" });
    });
  });
export type DraftPayload = z.input<typeof draftPayload>;

// Live totals for the editor (same math as the database).
export function draftTotals(items: { quantity: string; unit_price: string }[], taxRateBps: number) {
  let subtotal = 0;
  for (const it of items) {
    const q = parseQuantity(it.quantity);
    const p = parseMoneyToCents(it.unit_price);
    if (q === "invalid" || p === "invalid" || p === null) continue;
    subtotal += lineTotalCents(p, q);
  }
  const tax = taxCents(subtotal, taxRateBps);
  return { subtotal, tax, total: subtotal + tax };
}

// The client document's data, as returned by get_shared_invoice (public fields only).
export const publicInvoice = z.object({
  number: z.number(),
  status: z.enum(["issued", "void"]),
  language: z.enum(["es", "en"]),
  currency: z.string(),
  tax_rate_bps: z.number(),
  subtotal_cents: z.number(),
  tax_cents: z.number(),
  total_cents: z.number(),
  paid_cents: z.number(),
  issue_date: z.string(),
  due_date: z.string(),
  client_note: z.string().nullable(),
  fiscal_number: z.string().nullable(),
  fiscal_date: z.string().nullable(),
  voided_at: z.string().nullable(),
  client: z.object({ name: z.string(), legal_name: z.string().nullable() }),
  organization: z.object({
    name: z.string(),
    legal_name: z.string().nullable(),
    tax_id: z.string().nullable(),
    address: z.string().nullable(),
    payment_instructions: z.string().nullable(),
  }),
  items: z.array(z.object({ description: z.string(), quantity_hundredths: z.number(), unit_price_cents: z.number(), line_total_cents: z.number() })),
});
export type PublicInvoice = z.infer<typeof publicInvoice>;

export function invoiceShareMessage(lang: Lang, p: { contactName: string; number: number; total: string; due: string; link: string; sender: string }) {
  const first = p.contactName.replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/)[0] || "";
  const n = invoiceNumber(p.number);
  if (lang === "es") {
    return {
      subject: `Factura ${n} · Güfi`,
      body: `Hola${first ? ` ${first}` : ""}:\n\nLe compartimos la factura ${n} por ${p.total}, con vencimiento el ${p.due}. Puede verla y descargarla aquí:\n${p.link}\n\nGracias,\n${p.sender}\nGüfi`,
    };
  }
  return {
    subject: `Invoice ${n} · Güfi`,
    body: `Hi${first ? ` ${first}` : ""},\n\nHere's invoice ${n} for ${p.total}, due ${p.due}. You can view and download it here:\n${p.link}\n\nThank you,\n${p.sender}\nGüfi`,
  };
}

export function formatDocDate(d: string | null, lang: Lang) {
  if (!d) return "—";
  return new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString(lang === "es" ? "es-PA" : "en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
