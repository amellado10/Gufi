// The branded proposal document, used for the internal preview and the client link, and printed
// to PDF from either: a full-bleed cover page, then Letter pages with margins and a running footer
// (see `.proposal-cover` / `.proposal-body` in globals.css). Renders only public fields.
// Text bodies: blank lines separate paragraphs; lines starting with "- " become bullet lists.
import { Wordmark } from "@/components/brand/logo";
import { formatMoney } from "@/lib/money";
import {
  LABELS,
  lineTotalCents,
  proposalNumber,
  scheduleAmounts,
  SECTION_TITLES,
  totals,
  type PublicProposal,
} from "./model";

const EXTRA = {
  es: {
    totalInvestment: "Inversión total",
    plusTax: "ITBMS incluido",
    contents: "Contenido",
    lineNo: "#",
    payment: "Pago",
    when: "Cuándo",
    percent: "%",
    amount: "Monto",
    acceptance: "Aceptación",
    acceptedOn: "Aceptada en línea el",
    by: "por",
    signName: "Nombre",
    signature: "Firma",
    signDate: "Fecha",
    acceptText:
      "Al firmar, el cliente acepta el alcance, la inversión y la forma de pago descritos en esta propuesta.",
    statusAccepted: "Aceptada",
    statusDeclined: "No aceptada",
    statusExpired: "Expirada",
    statusSuperseded: "Reemplazada",
  },
  en: {
    totalInvestment: "Total investment",
    plusTax: "ITBMS included",
    contents: "Contents",
    lineNo: "#",
    payment: "Payment",
    when: "When",
    percent: "%",
    amount: "Amount",
    acceptance: "Acceptance",
    acceptedOn: "Accepted online on",
    by: "by",
    signName: "Name",
    signature: "Signature",
    signDate: "Date",
    acceptText:
      "By signing, the client accepts the scope, investment and payment schedule described in this proposal.",
    statusAccepted: "Accepted",
    statusDeclined: "Not accepted",
    statusExpired: "Expired",
    statusSuperseded: "Superseded",
  },
} as const;

function Body({ text }: { text: string }) {
  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").filter((l) => l.trim() !== ""));
  return (
    <div className="space-y-3 leading-relaxed">
      {blocks.map((lines, i) =>
        lines.every((l) => /^\s*[-•]\s+/.test(l)) ? (
          <ul key={i} className="space-y-1.5">
            {lines.map((l, j) => (
              <li key={j} className="flex gap-2.5">
                <span
                  aria-hidden
                  className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-brand"
                />
                <span>{l.replace(/^\s*[-•]\s+/, "")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            {lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {l}
              </span>
            ))}
          </p>
        ),
      )}
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
      {children}
    </p>
  );
}

function SectionTitle({
  n,
  children,
}: {
  n: number;
  children: React.ReactNode;
}) {
  return (
    <h2 className="mb-4 flex items-baseline gap-3 border-b border-border pb-2.5 text-[21px] font-bold break-after-avoid print:text-[19px]">
      <span className="tabular text-[12px] font-bold tracking-[0.12em] text-primary">
        {String(n).padStart(2, "0")}
      </span>
      {children}
    </h2>
  );
}

const th =
  "py-2.5 text-[10.5px] font-semibold tracking-[0.12em] text-muted-foreground uppercase";

export function ProposalDocument({
  doc,
  selectedOptional = [],
}: {
  doc: PublicProposal;
  selectedOptional?: string[];
}) {
  const L = LABELS[doc.language];
  const X = EXTRA[doc.language];
  const locale = doc.language === "es" ? "es-PA" : "en-US";
  const date = (d: string | null) =>
    d
      ? new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString(
          locale,
          { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" },
        )
      : "—";
  const money = (cents: number) =>
    formatMoney({ cents, currency: doc.currency });
  const base = doc.items.filter((i) => !i.optional);
  const optional = doc.items.filter((i) => i.optional);
  const accepted = doc.response?.decision === "accepted";
  const chosen = accepted
    ? doc.response!.selected_optional_item_ids
    : selectedOptional;
  const t = totals(doc.items, doc.tax_rate_bps, chosen);
  const baseTotals = totals(doc.items, doc.tax_rate_bps);
  const qty = (h: number) =>
    h % 100 === 0
      ? String(h / 100)
      : (h / 100).toLocaleString(locale, { maximumFractionDigits: 2 });
  const sections = doc.content.sections.filter((s) => s.body.trim());
  const payments = scheduleAmounts(
    t.total,
    doc.milestones.map((m) => m.percent_bps),
  );
  const investmentNo = sections.length + 1;
  const scheduleNo = sections.length + 2;
  const acceptanceNo = sections.length + (doc.milestones.length ? 3 : 2);
  const status = accepted
    ? X.statusAccepted
    : doc.response?.decision === "declined"
      ? X.statusDeclined
      : doc.status === "expired"
        ? X.statusExpired
        : doc.status === "superseded"
          ? X.statusSuperseded
          : null;

  return (
    <article
      lang={doc.language}
      className="proposal-doc mx-auto max-w-[816px] bg-card text-[14px] text-foreground print:max-w-none print:text-[12.5px]"
    >
      {/* ── Cover ── */}
      <header className="proposal-cover relative flex flex-col overflow-hidden">
        <div aria-hidden className="h-2 bg-brand" />
        <div className="flex flex-1 flex-col px-10 pt-10 pb-10 sm:px-14 print:px-[0.75in] print:pt-[0.7in] print:pb-[0.6in]">
          <div className="flex items-start justify-between gap-6">
            <Wordmark className="h-9" />
            <div className="text-right">
              <p className="tabular text-[12px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                {L.proposal} {proposalNumber(doc.number)}
              </p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                {L.version} {doc.version}
              </p>
              {status && (
                <p
                  className={`mt-3 inline-block rounded-md border-2 px-2.5 py-0.5 text-[11px] font-bold tracking-[0.16em] uppercase ${
                    accepted
                      ? "border-status-good/60 text-status-good"
                      : "border-status-critical/50 text-status-critical"
                  }`}
                >
                  {status}
                </p>
              )}
            </div>
          </div>

          <div className="mt-20 print:mt-auto">
            <p className="text-[12px] font-semibold tracking-[0.16em] text-primary uppercase">
              {L.proposal}
            </p>
            <h1 className="display mt-3 max-w-[18ch] text-[40px] leading-[1.05] font-bold sm:text-[48px] print:text-[46px]">
              {doc.title}
            </h1>
            <div className="mt-8">
              <Label>{L.preparedFor}</Label>
              <p className="mt-1 text-[18px] font-semibold">
                {doc.client_name}
              </p>
            </div>
          </div>

          <section className="mt-12 grid grid-cols-2 overflow-hidden rounded-lg border border-border-strong sm:grid-cols-4 print:mt-14 print:grid-cols-4">
            <div className="border-r border-b border-border-strong p-4 sm:border-b-0 print:border-b-0">
              <Label>{L.date}</Label>
              <p className="mt-1 font-semibold print:whitespace-nowrap">
                {date(doc.sent_at ?? new Date().toISOString())}
              </p>
            </div>
            <div className="border-b border-border-strong p-4 sm:border-r sm:border-b-0 print:border-r print:border-b-0">
              <Label>{L.validUntil}</Label>
              <p className="mt-1 font-semibold print:whitespace-nowrap">
                {date(doc.valid_until)}
              </p>
            </div>
            <div className="border-r border-border-strong p-4">
              <Label>{L.preparedBy}</Label>
              <p className="mt-1 font-semibold">{doc.organization_name}</p>
            </div>
            <div className="bg-pink-50 p-4">
              <Label>{X.totalInvestment}</Label>
              <p className="tabular mt-1 text-[17px] font-bold text-primary">
                {money(accepted ? t.total : baseTotals.total)}
              </p>
              <p className="text-[10.5px] text-muted-foreground">{X.plusTax}</p>
            </div>
          </section>

          {sections.length > 2 && (
            <nav aria-label={X.contents} className="mt-10">
              <Label>{X.contents}</Label>
              <ol className="mt-2 grid gap-x-8 gap-y-1 text-[12.5px] sm:grid-cols-2 print:grid-cols-2">
                {[
                  ...sections.map((s) => SECTION_TITLES[doc.language][s.key]),
                  L.investment,
                  ...(doc.milestones.length ? [L.paymentSchedule] : []),
                  X.acceptance,
                ].map((title, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="tabular font-semibold text-primary">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span>{title}</span>
                  </li>
                ))}
              </ol>
            </nav>
          )}

          <p className="mt-10 border-t border-border pt-3 text-[11px] text-muted-foreground print:mt-auto">
            {doc.organization_name} · gufi.io
          </p>
        </div>
      </header>

      {/* ── Body ──
          Printed pages have no browser margins (so the browser adds no header / footer); this
          table's head and foot repeat on every page and act as the top margin and the footer. */}
      <table className="proposal-body w-full border-collapse">
        <thead className="hidden print:table-header-group">
          <tr>
            <td className="h-[0.6in] p-0" />
          </tr>
        </thead>
        <tfoot className="hidden print:table-footer-group">
          <tr>
            <td className="h-[0.75in] px-[0.75in] pt-4 align-top text-[9px] text-muted-foreground">
              <span className="block border-t border-border pt-2">
                {doc.organization_name} · {proposalNumber(doc.number)} ·{" "}
                {L.version} {doc.version} · gufi.io
              </span>
            </td>
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td className="p-0 align-top">
              <div className="space-y-11 px-10 pt-4 pb-12 sm:px-14 print:space-y-9 print:px-[0.75in] print:pt-0 print:pb-0">
                {sections.map((s, i) => (
                  <section key={s.key}>
                    <SectionTitle n={i + 1}>
                      {SECTION_TITLES[doc.language][s.key]}
                    </SectionTitle>
                    <Body text={s.body} />
                  </section>
                ))}

                {/* Investment */}
                <section>
                  <SectionTitle n={investmentNo}>{L.investment}</SectionTitle>
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-y-2 border-primary/70 text-left">
                        <th scope="col" className={`${th} w-8 pr-2`}>
                          {X.lineNo}
                        </th>
                        <th scope="col" className={`${th} pr-4`}>
                          {L.item}
                        </th>
                        <th
                          scope="col"
                          className={`${th} w-14 pr-4 text-right`}
                        >
                          {L.qty}
                        </th>
                        <th
                          scope="col"
                          className={`${th} hidden w-28 pr-4 text-right sm:table-cell print:table-cell`}
                        >
                          {L.unitPrice}
                        </th>
                        <th scope="col" className={`${th} w-28 text-right`}>
                          {L.total}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {base.map((i, n) => (
                        <tr
                          key={i.id}
                          className="break-inside-avoid border-b border-border align-top"
                        >
                          <td className="tabular py-3 pr-2 text-muted-foreground print:py-2.5">
                            {n + 1}
                          </td>
                          <td className="py-3 pr-4 print:py-2.5">
                            <span className="font-semibold">{i.name}</span>
                            {i.description && (
                              <span className="mt-0.5 block text-[0.92em] text-muted-foreground">
                                {i.description}
                              </span>
                            )}
                          </td>
                          <td className="tabular py-3 pr-4 text-right print:py-2.5">
                            {qty(i.quantity_hundredths)}
                          </td>
                          <td className="tabular hidden py-3 pr-4 text-right sm:table-cell print:table-cell print:py-2.5">
                            {money(i.unit_price_cents)}
                          </td>
                          <td className="tabular py-3 text-right font-medium print:py-2.5">
                            {money(
                              lineTotalCents(
                                i.unit_price_cents,
                                i.quantity_hundredths,
                              ),
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-4 flex justify-end break-inside-avoid">
                    <dl className="tabular w-full max-w-[300px]">
                      <div className="flex justify-between py-1.5">
                        <dt className="text-muted-foreground">{L.subtotal}</dt>
                        <dd>{money(baseTotals.subtotal)}</dd>
                      </div>
                      <div className="flex justify-between py-1.5">
                        <dt className="text-muted-foreground">
                          {L.tax} {doc.tax_rate_bps / 100}%
                        </dt>
                        <dd>{money(baseTotals.tax)}</dd>
                      </div>
                      <div className="mt-2 flex items-center justify-between rounded-md bg-primary px-3.5 py-2.5 text-primary-foreground">
                        <dt className="text-[12px] font-semibold tracking-[0.08em] uppercase">
                          {X.totalInvestment}
                        </dt>
                        <dd className="text-[16px] font-bold">
                          {money(baseTotals.total)}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {optional.length > 0 && (
                    <div className="mt-8 break-inside-avoid">
                      <p className="font-bold">{L.optional}</p>
                      <p className="text-[0.92em] text-muted-foreground">
                        {L.optionalHint}
                      </p>
                      <table className="mt-2 w-full border-collapse">
                        <tbody>
                          {optional.map((i) => (
                            <tr
                              key={i.id}
                              className="border-b border-border align-top first:border-t"
                            >
                              <td className="w-8 py-2.5 pr-2 font-bold text-primary">
                                {chosen.includes(i.id) ? "✓" : "+"}
                              </td>
                              <td className="py-2.5 pr-4">
                                <span className="font-semibold">{i.name}</span>
                                {i.description && (
                                  <span className="block text-[0.92em] text-muted-foreground">
                                    {i.description}
                                  </span>
                                )}
                              </td>
                              <td className="tabular w-28 py-2.5 text-right">
                                {money(
                                  lineTotalCents(
                                    i.unit_price_cents,
                                    i.quantity_hundredths,
                                  ),
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {chosen.length > 0 && (
                        <p className="tabular mt-3 text-right font-semibold">
                          {L.selectedTotal}: {money(t.total)}
                        </p>
                      )}
                    </div>
                  )}
                </section>

                {/* Payment schedule */}
                {doc.milestones.length > 0 && (
                  <section className="break-inside-avoid">
                    <SectionTitle n={scheduleNo}>
                      {L.paymentSchedule}
                    </SectionTitle>
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-y-2 border-primary/70 text-left">
                          <th scope="col" className={`${th} w-8 pr-2`}>
                            {X.lineNo}
                          </th>
                          <th scope="col" className={`${th} pr-4`}>
                            {X.payment}
                          </th>
                          <th scope="col" className={`${th} pr-4`}>
                            {X.when}
                          </th>
                          <th
                            scope="col"
                            className={`${th} w-14 pr-4 text-right`}
                          >
                            {X.percent}
                          </th>
                          <th scope="col" className={`${th} w-28 text-right`}>
                            {X.amount}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {doc.milestones.map((m, i) => (
                          <tr key={i} className="border-b border-border">
                            <td className="tabular py-2.5 pr-2 text-muted-foreground">
                              {i + 1}
                            </td>
                            <td className="py-2.5 pr-4 font-semibold">
                              {m.label}
                            </td>
                            <td className="py-2.5 pr-4 text-muted-foreground">
                              {m.due ?? "—"}
                            </td>
                            <td className="tabular py-2.5 pr-4 text-right">
                              {m.percent_bps / 100}%
                            </td>
                            <td className="tabular py-2.5 text-right font-medium">
                              {money(payments[i])}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}

                {/* Acceptance */}
                <section className="break-inside-avoid">
                  <SectionTitle n={acceptanceNo}>{X.acceptance}</SectionTitle>
                  {accepted ? (
                    <div className="rounded-lg border border-status-good/30 bg-status-good/5 p-4">
                      <p className="font-semibold text-status-good">
                        {X.acceptedOn} {date(doc.response!.responded_at)} {X.by}{" "}
                        {doc.response!.signer_name}.
                      </p>
                      {doc.response!.total_cents !== null && (
                        <p className="tabular mt-1 text-muted-foreground">
                          {X.totalInvestment}:{" "}
                          {money(doc.response!.total_cents)}
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <p className="text-muted-foreground">{X.acceptText}</p>
                      <div className="mt-10 grid gap-8 sm:grid-cols-3 print:grid-cols-3">
                        {[X.signName, X.signature, X.signDate].map((l) => (
                          <div
                            key={l}
                            className="border-t border-foreground/40 pt-1.5"
                          >
                            <Label>{l}</Label>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </section>

                <p className="border-t border-border pt-3 text-[11px] text-muted-foreground print:hidden">
                  {doc.organization_name} · {proposalNumber(doc.number)} ·{" "}
                  {L.version} {doc.version} · gufi.io
                </p>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </article>
  );
}
