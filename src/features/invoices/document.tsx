// The branded invoice, used for the internal view and the client link, and printed to PDF from
// either (Letter, see `.invoice-doc` in globals.css). Renders only public fields.
import { Wordmark } from "@/components/brand/logo";
import { formatMoney } from "@/lib/money";
import { formatDocDate, invoiceNumber, LABELS, type PublicInvoice } from "./model";

const EXTRA = {
  es: { currency: "Moneda", dueAmount: "Saldo a pagar", from: "Emitido por", lineNo: "#", paidStamp: "Pagada", thanks: "Gracias por su confianza.", page: "Factura" },
  en: { currency: "Currency", dueAmount: "Amount due", from: "From", lineNo: "#", paidStamp: "Paid", thanks: "Thank you for your business.", page: "Invoice" },
} as const;

function Lines({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((l, i) => (
        <span key={i}>
          {i > 0 && <br />}
          {l}
        </span>
      ))}
    </>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{children}</p>;
}

export function InvoiceDocument({ doc }: { doc: PublicInvoice }) {
  const L = LABELS[doc.language];
  const X = EXTRA[doc.language];
  const locale = doc.language === "es" ? "es-PA" : "en-US";
  const money = (cents: number) => formatMoney({ cents, currency: doc.currency });
  const qty = (h: number) => (h % 100 === 0 ? String(h / 100) : (h / 100).toLocaleString(locale, { maximumFractionDigits: 2 }));
  const balance = Math.max(doc.total_cents - doc.paid_cents, 0);
  const isVoid = doc.status === "void";
  const isPaid = !isVoid && balance === 0 && doc.total_cents > 0;
  const org = doc.organization;
  const orgName = org.legal_name || org.name;
  const clientName = doc.client.legal_name || doc.client.name;

  return (
    <article lang={doc.language} className="invoice-doc relative mx-auto flex max-w-[816px] flex-col overflow-hidden bg-card text-[13px] leading-normal text-foreground print:text-[12px]">
      {/* Brand band */}
      <div aria-hidden className="h-2 bg-brand" />

      {(isVoid || isPaid) && (
        <p
          aria-hidden
          className={`pointer-events-none absolute top-40 right-14 rotate-[-8deg] rounded-md border-[3px] px-4 py-1 text-2xl font-bold tracking-[0.2em] uppercase select-none ${
            isVoid ? "border-status-critical/60 text-status-critical/70" : "border-status-good/60 text-status-good/80"
          }`}
        >
          {isVoid ? L.void : X.paidStamp}
        </p>
      )}

      <div className="flex flex-1 flex-col px-10 pt-10 pb-8 sm:px-14 print:px-[0.6in] print:pt-[0.45in] print:pb-[0.4in]">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-8">
          <div className="max-w-[60%]">
            <Wordmark className="h-8" />
            <div className="mt-5 text-[12px] leading-relaxed text-muted-foreground print:mt-3 print:text-[11px]">
              <p className="font-semibold text-foreground">{orgName}</p>
              {org.tax_id && (
                <p>
                  {L.taxId} {org.tax_id}
                </p>
              )}
              {org.address && (
                <p>
                  <Lines text={org.address} />
                </p>
              )}
            </div>
          </div>
          <div className="text-right">
            <h1 className="text-[30px] leading-none font-bold tracking-[0.18em] text-primary uppercase">{L.invoice}</h1>
            <p className="tabular mt-3 text-[15px] font-semibold">{invoiceNumber(doc.number)}</p>
          </div>
        </header>

        {/* Key facts */}
        <section className="mt-9 grid grid-cols-2 overflow-hidden rounded-lg border border-border-strong sm:grid-cols-[1.25fr_1.25fr_0.7fr_1.3fr] print:mt-7 print:grid-cols-[1.25fr_1.25fr_0.7fr_1.3fr]">
          <div className="border-r border-b border-border-strong p-4 sm:border-b-0 print:border-b-0">
            <Label>{L.issued}</Label>
            <p className="mt-1 font-semibold whitespace-nowrap">{formatDocDate(doc.issue_date, doc.language)}</p>
          </div>
          <div className="border-b border-border-strong p-4 sm:border-r sm:border-b-0 print:border-r print:border-b-0">
            <Label>{L.due}</Label>
            <p className="mt-1 font-semibold whitespace-nowrap">{formatDocDate(doc.due_date, doc.language)}</p>
          </div>
          <div className="border-r border-border-strong p-4">
            <Label>{X.currency}</Label>
            <p className="mt-1 font-semibold">{doc.currency}</p>
          </div>
          <div className="bg-pink-50 p-4 print:bg-pink-50">
            <Label>{X.dueAmount}</Label>
            <p className="tabular mt-1 text-[17px] font-bold text-primary">{isVoid ? "—" : money(balance)}</p>
          </div>
        </section>

        {/* Parties */}
        <section className="mt-8 grid gap-8 sm:grid-cols-2 print:mt-6 print:grid-cols-2">
          <div>
            <Label>{L.billTo}</Label>
            <p className="mt-1.5 text-[15px] font-semibold">{clientName}</p>
            {doc.client.legal_name && doc.client.legal_name !== doc.client.name && <p className="text-muted-foreground">{doc.client.name}</p>}
          </div>
          <div>
            <Label>{X.from}</Label>
            <p className="mt-1.5 text-[15px] font-semibold">{orgName}</p>
            {org.tax_id && (
              <p className="text-muted-foreground">
                {L.taxId} {org.tax_id}
              </p>
            )}
          </div>
        </section>

        {/* Lines */}
        <table className="mt-8 w-full border-collapse print:mt-6">
          <thead>
            <tr className="border-y-2 border-primary/70 text-left">
              <th scope="col" className="w-8 py-2.5 pr-2 text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                {X.lineNo}
              </th>
              <th scope="col" className="py-2.5 pr-4 text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                {L.description}
              </th>
              <th scope="col" className="w-16 py-2.5 pr-4 text-right text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                {L.qty}
              </th>
              <th scope="col" className="hidden w-32 py-2.5 pr-4 text-right text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase sm:table-cell print:table-cell">
                {L.unitPrice}
              </th>
              <th scope="col" className="w-32 py-2.5 text-right text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                {L.amount}
              </th>
            </tr>
          </thead>
          <tbody>
            {doc.items.map((it, i) => (
              <tr key={i} className="break-inside-avoid border-b border-border align-top">
                <td className="tabular py-3 pr-2 text-muted-foreground print:py-2">{i + 1}</td>
                <td className="py-3 pr-4 print:py-2">{it.description}</td>
                <td className="tabular py-3 pr-4 text-right print:py-2">{qty(it.quantity_hundredths)}</td>
                <td className="tabular hidden py-3 pr-4 text-right sm:table-cell print:table-cell print:py-2">{money(it.unit_price_cents)}</td>
                <td className="tabular py-3 text-right font-medium print:py-2">{money(it.line_total_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div className="mt-5 flex justify-end break-inside-avoid print:mt-3">
          <dl className="tabular w-full max-w-[300px] text-[13px]">
            <div className="flex justify-between py-1.5 print:py-1">
              <dt className="text-muted-foreground">{L.subtotal}</dt>
              <dd>{money(doc.subtotal_cents)}</dd>
            </div>
            <div className="flex justify-between py-1.5 print:py-1">
              <dt className="text-muted-foreground">
                {L.tax} {doc.tax_rate_bps / 100}%
              </dt>
              <dd>{money(doc.tax_cents)}</dd>
            </div>
            <div className="mt-1 flex justify-between border-t border-border-strong pt-2.5 pb-1.5 text-[15px] font-bold">
              <dt>{L.total}</dt>
              <dd>{money(doc.total_cents)}</dd>
            </div>
            {doc.paid_cents > 0 && (
              <div className="flex justify-between py-1.5 text-muted-foreground print:py-1">
                <dt>{L.paid}</dt>
                <dd>−{money(doc.paid_cents)}</dd>
              </div>
            )}
            {!isVoid && (
              <div className="mt-2 flex items-center justify-between rounded-md bg-primary px-3.5 py-2.5 text-primary-foreground">
                <dt className="text-[12px] font-semibold tracking-[0.08em] uppercase">{balance === 0 ? L.paidInFull : L.balance}</dt>
                <dd className="text-[16px] font-bold">{money(balance)}</dd>
              </div>
            )}
          </dl>
        </div>

        {/* Payment + notes */}
        {((org.payment_instructions && !isVoid) || doc.client_note) && (
          <section className="mt-10 grid gap-8 break-inside-avoid sm:grid-cols-2 print:mt-7 print:grid-cols-2">
            {org.payment_instructions && !isVoid ? (
              <div className="border-l-[3px] border-primary pl-4">
                <Label>{L.howToPay}</Label>
                <p className="mt-1.5 leading-relaxed">
                  <Lines text={org.payment_instructions} />
                </p>
              </div>
            ) : (
              <div />
            )}
            {doc.client_note && (
              <div>
                <Label>{L.notes}</Label>
                <p className="mt-1.5 leading-relaxed">
                  <Lines text={doc.client_note} />
                </p>
              </div>
            )}
          </section>
        )}

        {/* Footer */}
        <footer className="mt-auto pt-12 break-inside-avoid print:pt-5">
          <p className="mb-3 text-[13px] font-semibold text-primary">{X.thanks}</p>
          <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-border pt-3 text-[10.5px] text-muted-foreground">
            <p>
              {doc.fiscal_number ? (
                <>
                  {L.fiscal} <span className="font-semibold text-foreground">{doc.fiscal_number}</span>
                  {doc.fiscal_date ? ` · ${formatDocDate(doc.fiscal_date, doc.language)}` : ""}
                </>
              ) : (
                L.notFiscal
              )}
            </p>
            <p>
              {orgName}
              {org.tax_id ? ` · ${L.taxId} ${org.tax_id}` : ""} · {X.page} {invoiceNumber(doc.number)}
            </p>
          </div>
        </footer>
      </div>
    </article>
  );
}
