import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Trash } from "lucide-react";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { formatDay, formatMoment, todayIn } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { whatsappLink } from "@/lib/phone";
import {
  deleteDraftAction,
  deletePaymentAction,
  setLinkActiveAction,
} from "@/features/invoices/actions";
import { InvoiceDocument } from "@/features/invoices/document";
import { InvoiceEditor } from "@/features/invoices/editor";
import {
  FiscalForm,
  PaymentForm,
  SendLinks,
  VoidForm,
} from "@/features/invoices/forms";
import {
  displayStatus,
  invoiceNumber,
  invoiceShareMessage,
  PAYMENT_METHODS,
  STATUS,
} from "@/features/invoices/model";
import {
  billingOptions,
  getInvoice,
  toPublicInvoice,
} from "@/features/invoices/queries";
import { CopyLink, PrintButton } from "@/features/proposals/small";
import { getRoster, memberLabel } from "@/features/workspace/roster";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button-styles";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({
  params,
  searchParams,
}: PageProps<"/invoices/[id]">) {
  const ws = await requirePermission("invoices:manage");
  const { id } = await params;
  const { error } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const [d, roster] = await Promise.all([
    getInvoice(ws.organization.id, id),
    getRoster(ws.organization.id),
  ]);
  if (!d) notFound();
  const { invoice: inv, items, payments, contacts } = d;
  const tz = ws.organization.timezone;
  const today = todayIn(tz);
  const shown = displayStatus(inv, today);
  const s = STATUS[shown];
  const money = (c: number) =>
    formatMoney({ cents: c, currency: inv.currency });
  const balance = Math.max(inv.total_cents - inv.paid_cents, 0);
  const people = new Map(roster.map((m) => [m.user_id, memberLabel(m)]));
  const title = inv.number ? invoiceNumber(inv.number) : "Draft invoice";
  const back = { href: "/invoices", label: "Invoices" };

  if (inv.status === "draft") {
    const { clients, projects } = await billingOptions(ws.organization.id);
    return (
      <>
        <PageHeader
          back={back}
          eyebrow={
            <Badge tone={s.tone} icon={s.icon}>
              {s.label}
            </Badge>
          }
          title={title}
          description={
            inv.retainer_id
              ? "Monthly retainer draft. Review it, then issue."
              : inv.proposal_id
                ? "From the accepted proposal's payment schedule. Review it, then issue."
                : undefined
          }
          actions={
            <form action={deleteDraftAction.bind(null, inv.id)}>
              <button type="submit" className={buttonClass("danger", "sm")}>
                <Trash aria-hidden className="size-3.5" /> Delete draft
              </button>
            </form>
          }
        />
        {error === "delete" && (
          <p
            role="alert"
            className="mb-4 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical"
          >
            Couldn&apos;t delete this draft.
          </p>
        )}
        <InvoiceEditor
          invoiceId={inv.id}
          initial={{
            client_id: inv.client_id,
            project_id: inv.project_id ?? "",
            language: inv.language,
            tax_rate_bps: inv.tax_rate_bps === 0 ? 0 : 700,
            issue_date: inv.issue_date ?? "",
            due_date: inv.due_date ?? "",
            client_note: inv.client_note ?? "",
            internal_note: inv.internal_note ?? "",
            items: items.map((it) => ({
              description: it.description,
              quantity: String(it.quantity_hundredths / 100),
              unit_price: (it.unit_price_cents / 100).toFixed(2),
            })),
          }}
          clients={clients}
          projects={projects}
          currency={inv.currency}
          today={today}
        />
      </>
    );
  }

  const link = inv.public_token ? `${siteUrl()}/i/${inv.public_token}` : null;
  const linkActive = Boolean(link) && !inv.link_revoked_at;
  const sender = ws.profile.full_name || ws.user.email;

  return (
    <>
      <div className="no-print">
        <PageHeader
          back={back}
          eyebrow={
            <Badge tone={s.tone} icon={s.icon}>
              {s.label}
            </Badge>
          }
          title={title}
          description={
            <>
              {inv.client && (
                <Link
                  href={`/clients/${inv.client.id}`}
                  className="text-link hover:underline"
                >
                  {inv.client.name}
                </Link>
              )}
              {inv.project && (
                <>
                  {" · "}
                  <Link
                    href={`/projects/${inv.project.id}`}
                    className="text-link hover:underline"
                  >
                    {inv.project.name}
                  </Link>
                </>
              )}
            </>
          }
          actions={<PrintButton label="Print / PDF" />}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px] [&>*]:min-w-0">
        <div className="h-fit overflow-hidden rounded-lg border border-border shadow-card print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
          <InvoiceDocument doc={toPublicInvoice(d)} />
        </div>

        <div className="no-print space-y-6">
          <Card title="Balance">
            <dl className="tabular space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt>Total</dt>
                <dd>{money(inv.total_cents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Paid</dt>
                <dd>{money(inv.paid_cents)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-1.5 font-bold">
                <dt>{inv.status === "void" ? "Void" : "Balance"}</dt>
                <dd>{inv.status === "void" ? "—" : money(balance)}</dd>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <dt>Due</dt>
                <dd
                  className={
                    shown === "overdue"
                      ? "font-semibold text-status-critical"
                      : ""
                  }
                >
                  {inv.due_date ? formatDay(inv.due_date, today) : "—"}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              {inv.sent_at
                ? `Sent ${formatMoment(inv.sent_at, tz)}`
                : "Not sent yet"}
              {inv.first_viewed_at
                ? ` · Opened by the client ${formatMoment(inv.first_viewed_at, tz)}`
                : ""}
            </p>
            {inv.status === "void" && (
              <p className="mt-3 rounded-md border border-border bg-muted px-3 py-2 text-sm">
                Voided {inv.voided_at ? formatMoment(inv.voided_at, tz) : ""}:{" "}
                {inv.void_reason}
              </p>
            )}
          </Card>

          <Card title="Payments" padded={false}>
            {payments.length > 0 && (
              <ul className="divide-y divide-border border-b border-border">
                {payments.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm"
                  >
                    <span className="tabular font-semibold">
                      {money(p.amount_cents)}
                    </span>
                    <span className="text-muted-foreground">
                      {formatDay(p.paid_on, today)} ·{" "}
                      {PAYMENT_METHODS.find((m) => m.value === p.method)?.label}
                      {p.reference ? ` · ${p.reference}` : ""}
                    </span>
                    <span className="w-full text-xs text-muted-foreground">
                      Recorded by{" "}
                      {p.created_by
                        ? (people.get(p.created_by) ?? "a former member")
                        : "—"}
                      {p.note ? ` · ${p.note}` : ""}
                    </span>
                    <form
                      action={deletePaymentAction.bind(null, p.id, inv.id)}
                      className="ml-auto"
                    >
                      <button
                        type="submit"
                        className="text-xs font-medium text-muted-foreground hover:text-status-critical hover:underline"
                      >
                        Remove
                        <span className="sr-only">
                          {" "}
                          payment of {money(p.amount_cents)}
                        </span>
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <div className="p-5">
              {inv.status === "issued" && balance > 0 ? (
                <PaymentForm
                  invoiceId={inv.id}
                  balance={(balance / 100).toFixed(2)}
                  today={today}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {inv.status === "void"
                    ? "Void invoices don't take payments."
                    : "Paid in full."}
                </p>
              )}
            </div>
          </Card>

          {inv.status === "issued" && (
            <Card
              title="Send to the client"
              description={
                linkActive
                  ? "Anyone with this link can view and download the invoice."
                  : "The client link is turned off."
              }
            >
              {link && linkActive ? (
                <div className="space-y-3">
                  <CopyLink url={link} />
                  {contacts.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {inv.client?.name} has no contacts yet.{" "}
                      <Link
                        href={`/clients/${inv.client_id}`}
                        className="font-medium text-link hover:underline"
                      >
                        Add one
                      </Link>{" "}
                      to send by email or WhatsApp.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border rounded-md border border-border">
                      {contacts.map((c) => {
                        const msg = invoiceShareMessage(inv.language, {
                          contactName: c.full_name,
                          number: inv.number!,
                          total: money(balance || inv.total_cents),
                          due: formatDay(inv.due_date!, today),
                          link,
                          sender,
                        });
                        return (
                          <li
                            key={c.id}
                            className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium">
                                {c.full_name}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {[c.email, c.phone]
                                  .filter(Boolean)
                                  .join(" · ") || "No email or phone"}
                              </span>
                            </span>
                            <SendLinks
                              invoiceId={inv.id}
                              email={
                                c.email
                                  ? `mailto:${c.email}?subject=${encodeURIComponent(msg.subject)}&body=${encodeURIComponent(msg.body)}`
                                  : null
                              }
                              whatsapp={whatsappLink(c.phone, msg.body)}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Opens your email or WhatsApp with the message ready, in the
                    invoice&apos;s language. Review it and press send.
                  </p>
                  <div className="flex flex-wrap gap-4">
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline"
                    >
                      <ExternalLink aria-hidden className="size-3.5" /> Open
                      client view
                    </a>
                    <form
                      action={setLinkActiveAction.bind(null, inv.id, false)}
                    >
                      <button
                        type="submit"
                        className="text-sm font-medium text-status-critical hover:underline"
                      >
                        Turn off the link
                      </button>
                    </form>
                  </div>
                </div>
              ) : (
                <form action={setLinkActiveAction.bind(null, inv.id, true)}>
                  <button
                    type="submit"
                    className={buttonClass("secondary", "sm")}
                  >
                    Turn the link back on
                  </button>
                </form>
              )}
            </Card>
          )}

          <Card
            title="Official tax invoice"
            description="The number of the electronic invoice issued in your invoicing system. It's printed on this invoice."
          >
            <FiscalForm
              invoiceId={inv.id}
              defaults={{
                fiscal_number: inv.fiscal_number ?? "",
                fiscal_date: inv.fiscal_date ?? "",
                internal_note: inv.internal_note ?? "",
              }}
            />
          </Card>

          {inv.status === "issued" && (
            <Card title="Void">
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-status-critical">
                  Void this invoice…
                </summary>
                <div className="mt-3">
                  <VoidForm invoiceId={inv.id} />
                </div>
              </details>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
