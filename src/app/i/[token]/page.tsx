// The client-facing invoice link. No login: the page reads the invoice through the
// get_shared_invoice database function with the token, which returns public fields only.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { getWorkspace } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { InvoiceDocument } from "@/features/invoices/document";
import { invoiceNumber, LABELS, publicInvoice } from "@/features/invoices/model";
import { PrintButton } from "@/features/proposals/small";

export const metadata: Metadata = { title: "Factura · Güfi", robots: { index: false, follow: false } };

export default async function SharedInvoicePage({ params }: PageProps<"/i/[token]">) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_shared_invoice", { p_token: token });
  const parsed = publicInvoice.safeParse(data);
  if (!data || !parsed.success) notFound();
  const doc = parsed.data;
  const L = LABELS[doc.language];
  // Count it as opened only when the visitor isn't a Güfi team member.
  if (!(await getWorkspace())) await supabase.rpc("mark_shared_invoice_viewed", { p_token: token });
  const paid = doc.status === "issued" && doc.paid_cents >= doc.total_cents;

  return (
    <main className="flex-1 bg-muted pb-16 print:bg-card print:pb-0">
      <div className="no-print mx-auto flex max-w-[820px] items-center justify-between gap-3 px-4 py-4">
        <span className="text-xs font-semibold text-muted-foreground">
          {L.invoice} {invoiceNumber(doc.number)}
        </span>
        <PrintButton label={L.download} />
      </div>
      {paid && (
        <div role="status" className="no-print mx-auto mb-4 flex max-w-[820px] items-center gap-2 rounded-lg bg-status-good/10 px-4 py-3 text-sm font-semibold text-status-good">
          <CircleCheck aria-hidden className="size-5" /> {L.paidInFull}
        </div>
      )}
      <div className="mx-auto max-w-[820px] shadow-pop print:shadow-none">
        <InvoiceDocument doc={doc} />
      </div>
    </main>
  );
}
