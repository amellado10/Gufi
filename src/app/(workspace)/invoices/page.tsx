import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Plus, Repeat } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { formatDay, todayIn } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { displayStatus, invoiceNumber, STATUS, type DisplayStatus } from "@/features/invoices/model";
import { listInvoices } from "@/features/invoices/queries";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, Td, Th } from "@/components/ui/table";

export const metadata: Metadata = { title: "Invoices" };

const FILTERS: { key: string; label: string; match: (s: DisplayStatus) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "draft", label: "Drafts", match: (s) => s === "draft" },
  { key: "open", label: "To collect", match: (s) => s === "issued" || s === "partly_paid" || s === "overdue" },
  { key: "overdue", label: "Overdue", match: (s) => s === "overdue" },
  { key: "paid", label: "Paid", match: (s) => s === "paid" },
  { key: "void", label: "Void", match: (s) => s === "void" },
];

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "critical" }) {
  return (
    <div className="rounded-lg border border-border bg-card p-5 shadow-card">
      <p className="text-[13px] font-semibold text-muted-foreground">{label}</p>
      <p className={`display tabular mt-2 text-[28px] leading-none font-bold ${tone === "critical" ? "text-status-critical" : ""}`}>{value}</p>
      {sub && <p className="mt-2 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const ws = await requirePermission("invoices:manage");
  const params = await searchParams;
  const supabase = await createClient();
  // Monthly retainer drafts that are due (idempotent; nothing is issued or sent).
  const { data: generated } = await supabase.rpc("generate_retainer_invoices", { p_org: ws.organization.id });

  const today = todayIn(ws.organization.timezone);
  const clientId = typeof params.client === "string" ? params.client : undefined;
  const all = await listInvoices(ws.organization.id, { clientId });
  const rows = all.map((i) => ({ ...i, shown: displayStatus(i, today), balance: Math.max(i.total_cents - i.paid_cents, 0) }));
  const filter = FILTERS.find((f) => f.key === params.status) ?? FILTERS[0];
  const shown = rows.filter((r) => filter.match(r.shown));
  const currency = ws.organization.default_currency;
  const money = (c: number) => formatMoney({ cents: c, currency });
  const open = rows.filter((r) => ["issued", "partly_paid", "overdue"].includes(r.shown));
  const overdue = rows.filter((r) => r.shown === "overdue");
  const drafts = rows.filter((r) => r.shown === "draft");
  const retainerDrafts = drafts.filter((r) => r.retainer_id);
  const chip = "rounded-md px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-pink-100 aria-[current=page]:text-foreground";
  const href = (status: string) => `/invoices?${new URLSearchParams({ ...(status !== "all" ? { status } : {}), ...(clientId ? { client: clientId } : {}) })}`;

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Bill clients, record what they pay, and keep each project's money up to date. Official tax invoices are issued in your electronic-invoicing system."
        actions={
          <>
            <ButtonLink href="/invoices/retainers" variant="secondary">
              <Repeat aria-hidden className="size-4" /> Retainers
            </ButtonLink>
            <ButtonLink href="/invoices/new">
              <Plus aria-hidden className="size-4" /> New invoice
            </ButtonLink>
          </>
        }
      />

      {(generated ?? 0) > 0 || retainerDrafts.length > 0 ? (
        <p role="status" className="mb-4 rounded-md border border-border-strong bg-pink-50 px-3 py-2 text-sm">
          <Repeat aria-hidden className="mr-1.5 inline size-4 text-primary" />
          {retainerDrafts.length} retainer draft{retainerDrafts.length === 1 ? "" : "s"} to review.{" "}
          <Link href="/invoices?status=draft" className="font-semibold text-link hover:underline">
            Review drafts
          </Link>
        </p>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="To collect" value={money(open.reduce((a, r) => a + r.balance, 0))} sub={`${open.length} open invoice${open.length === 1 ? "" : "s"}`} />
        <Tile label="Overdue" value={money(overdue.reduce((a, r) => a + r.balance, 0))} sub={`${overdue.length} invoice${overdue.length === 1 ? "" : "s"}`} tone={overdue.length ? "critical" : undefined} />
        <Tile
          label="Collected (invoices)"
          value={money(rows.filter((r) => r.shown !== "void").reduce((a, r) => a + r.paid_cents, 0))}
          sub="Payments recorded on non-void invoices"
        />
        <Tile label="Drafts" value={String(drafts.length)} sub="Not issued yet" />
      </div>

      <nav aria-label="Filter invoices" className="mb-4 inline-flex flex-wrap gap-1 rounded-lg border border-border bg-card p-1">
        {FILTERS.map((f) => (
          <Link key={f.key} href={href(f.key)} aria-current={filter.key === f.key ? "page" : undefined} className={chip}>
            {f.label}
          </Link>
        ))}
      </nav>
      {clientId && (
        <p className="mb-4 text-sm text-muted-foreground">
          Showing one client.{" "}
          <Link href={href(filter.key).replace(/[?&]client=[^&]+/, "")} className="font-medium text-link hover:underline">
            Show all clients
          </Link>
        </p>
      )}

      <Card padded={false}>
        {shown.length === 0 ? (
          <EmptyState icon={FileText} title={all.length ? "No invoices here" : "No invoices yet"} action={<ButtonLink href="/invoices/new">New invoice</ButtonLink>}>
            {all.length ? "Try another filter." : "Create one by hand, from an accepted proposal's payment schedule (on its project), or set up a monthly retainer."}
          </EmptyState>
        ) : (
          <Table label="Invoices">
            <thead>
              <tr>
                <Th>Invoice</Th>
                <Th>Client · project</Th>
                <Th>Issued</Th>
                <Th>Due</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Balance</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const s = STATUS[r.shown];
                return (
                  <tr key={r.id} className="hover:bg-muted">
                    <Td>
                      <Link href={`/invoices/${r.id}`} className="tabular font-semibold text-link hover:underline">
                        {invoiceNumber(r.number)}
                      </Link>
                      {r.retainer_id && <span className="ml-1.5 text-xs text-muted-foreground">retainer</span>}
                    </Td>
                    <Td>
                      <span className="block font-medium">{r.client?.name ?? "—"}</span>
                      {r.project && <span className="block text-xs text-muted-foreground">{r.project.name}</span>}
                    </Td>
                    <Td className="tabular text-muted-foreground">{r.issue_date ? formatDay(r.issue_date, today) : "—"}</Td>
                    <Td className={`tabular ${r.shown === "overdue" ? "font-semibold text-status-critical" : "text-muted-foreground"}`}>{r.due_date ? formatDay(r.due_date, today) : "—"}</Td>
                    <Td className="tabular text-right">{formatMoney({ cents: r.total_cents, currency: r.currency })}</Td>
                    <Td className="tabular text-right font-semibold">{r.shown === "void" || r.shown === "draft" ? "—" : formatMoney({ cents: r.balance, currency: r.currency })}</Td>
                    <Td>
                      <Badge tone={s.tone} icon={s.icon}>
                        {s.label}
                      </Badge>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
