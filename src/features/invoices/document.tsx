// The branded invoice, used for the internal view and the client link (and printed to PDF from
// either). Renders only public fields.
import { Wordmark } from "@/components/brand/logo";
import { formatMoney } from "@/lib/money";
import { formatDocDate, invoiceNumber, LABELS, type PublicInvoice } from "./model";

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

export function InvoiceDocument({ doc }: { doc: PublicInvoice }) {
  const L = LABELS[doc.language];
  const locale = doc.language === "es" ? "es-PA" : "en-US";
  const money = (cents: number) => formatMoney({ cents, currency: doc.currency });
  const qty = (h: number) => (h % 100 === 0 ? String(h / 100) : (h / 100).toLocaleString(locale, { maximumFractionDigits: 2 }));
  const balance = Math.max(doc.total_cents - doc.paid_cents, 0);
  const isVoid = doc.status === "void";
  const org = doc.organization;

  return (
    <article lang={doc.language} className="proposal-doc relative mx-auto max-w-[820px] overflow-hidden bg-card text-foreground print:max-w-none">
      {isVoid && (
        <p aria-hidden className="pointer-events-none absolute inset-x-0 top-48 rotate-[-12deg] text-center text-[96px] font-bold tracking-widest text-status-critical/15 select-none">
          {L.void.toUpperCase()}
        </p>
      )}
      <header className="relative px-8 pt-10 pb-8 sm:px-14 sm:pt-14">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full" style={{ background: "radial-gradient(circle, rgb(255 63 118 / 0.16), transparent 70%)" }} />
        <div className="relative flex flex-wrap items-start justify-between gap-6">
          <div>
            <Wordmark className="h-9" />
            <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
              <span className="font-semibold text-foreground">{org.legal_name || org.name}</span>
              {org.tax_id && (
                <>
                  <br />
                  {L.taxId} {org.tax_id}
                </>
              )}
              {org.address && (
                <>
                  <br />
                  <Lines text={org.address} />
                </>
              )}
            </p>
          </div>
          <div className="text-right">
            <h1 className="display text-[34px] leading-none font-bold">{L.invoice}</h1>
            <p className="tabular mt-2 text-sm font-semibold">
              {L.number} {invoiceNumber(doc.number)}
            </p>
            {isVoid && (
              <p className="mt-2 inline-block rounded-full border border-status-critical/30 px-2.5 py-0.5 text-xs font-bold text-status-critical">{L.void}</p>
            )}
          </div>
        </div>
        <dl className="relative mt-10 grid gap-6 border-t border-border pt-6 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">{L.billTo}</dt>
            <dd className="mt-1 font-semibold">{doc.client.legal_name || doc.client.name}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">{L.issued}</dt>
            <dd className="mt-1">{formatDocDate(doc.issue_date, doc.language)}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">{L.due}</dt>
            <dd className="mt-1">{formatDocDate(doc.due_date, doc.language)}</dd>
          </div>
        </dl>
      </header>

      <div className="space-y-8 px-8 pb-10 sm:px-14">
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-pink-50 text-left text-xs text-muted-foreground">
                <th scope="col" className="px-4 py-2.5 font-semibold">
                  {L.description}
                </th>
                <th scope="col" className="px-2 py-2.5 text-right font-semibold">
                  {L.qty}
                </th>
                <th scope="col" className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">
                  {L.unitPrice}
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                  {L.amount}
                </th>
              </tr>
            </thead>
            <tbody>
              {doc.items.map((it, i) => (
                <tr key={i} className="border-t border-border align-top">
                  <td className="px-4 py-3">{it.description}</td>
                  <td className="tabular px-2 py-3 text-right">{qty(it.quantity_hundredths)}</td>
                  <td className="tabular hidden px-2 py-3 text-right sm:table-cell">{money(it.unit_price_cents)}</td>
                  <td className="tabular px-4 py-3 text-right">{money(it.line_total_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="tabular space-y-1.5 border-t border-border bg-pink-25 px-4 py-3 text-sm">
            <div className="flex justify-between">
              <dt>{L.subtotal}</dt>
              <dd>{money(doc.subtotal_cents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>
                {L.tax} {doc.tax_rate_bps / 100}%
              </dt>
              <dd>{money(doc.tax_cents)}</dd>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-base font-bold">
              <dt>{L.total}</dt>
              <dd>{money(doc.total_cents)}</dd>
            </div>
            {doc.paid_cents > 0 && (
              <>
                <div className="flex justify-between text-muted-foreground">
                  <dt>{L.paid}</dt>
                  <dd>−{money(doc.paid_cents)}</dd>
                </div>
                <div className="flex justify-between font-bold">
                  <dt>{balance === 0 ? L.paidInFull : L.balance}</dt>
                  <dd>{money(balance)}</dd>
                </div>
              </>
            )}
          </dl>
        </div>

        <div className="grid gap-6 text-sm sm:grid-cols-2">
          {org.payment_instructions && !isVoid && balance > 0 && (
            <section className="break-inside-avoid rounded-lg border border-border-strong bg-pink-25 p-4">
              <h2 className="mb-1.5 text-xs font-bold tracking-wide text-primary uppercase">{L.howToPay}</h2>
              <p className="leading-relaxed">
                <Lines text={org.payment_instructions} />
              </p>
            </section>
          )}
          {doc.client_note && (
            <section className="break-inside-avoid">
              <h2 className="mb-1.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">{L.notes}</h2>
              <p className="leading-relaxed">
                <Lines text={doc.client_note} />
              </p>
            </section>
          )}
        </div>

        <p className="border-t border-border pt-4 text-xs text-muted-foreground">
          {doc.fiscal_number ? (
            <>
              {L.fiscal} <span className="font-semibold text-foreground">{doc.fiscal_number}</span>
              {doc.fiscal_date ? ` · ${formatDocDate(doc.fiscal_date, doc.language)}` : ""}
            </>
          ) : (
            L.notFiscal
          )}
        </p>
      </div>
    </article>
  );
}
