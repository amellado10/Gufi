import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, CircleDashed, Plus, Repeat } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { formatDay, todayIn } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { listRetainers } from "@/features/invoices/queries";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, Td, Th } from "@/components/ui/table";

export const metadata: Metadata = { title: "Retainers" };

export default async function RetainersPage() {
  const ws = await requirePermission("invoices:manage");
  const retainers = await listRetainers(ws.organization.id);
  const today = todayIn(ws.organization.timezone);
  return (
    <>
      <PageHeader
        back={{ href: "/invoices", label: "Invoices" }}
        title="Retainers"
        description="Monthly billing for maintenance and retainer clients. Each month Güfi OS prepares a draft invoice for you to review and issue; nothing is issued or sent on its own."
        actions={
          <ButtonLink href="/invoices/retainers/new">
            <Plus aria-hidden className="size-4" /> New retainer
          </ButtonLink>
        }
      />
      <Card padded={false}>
        {retainers.length === 0 ? (
          <EmptyState icon={Repeat} title="No retainers yet" action={<ButtonLink href="/invoices/retainers/new">New retainer</ButtonLink>}>
            Add one for each client you bill the same amount every month.
          </EmptyState>
        ) : (
          <Table label="Retainers">
            <thead>
              <tr>
                <Th>Client · what&apos;s billed</Th>
                <Th className="text-right">Monthly (before ITBMS)</Th>
                <Th>Invoice day</Th>
                <Th>Period</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {retainers.map((r) => (
                <tr key={r.id} className="hover:bg-muted">
                  <Td>
                    <Link href={`/invoices/retainers/${r.id}`} className="block font-semibold text-link hover:underline">
                      {r.client?.name ?? "—"}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {r.title}
                      {r.project ? ` · ${r.project.name}` : ""}
                    </span>
                  </Td>
                  <Td className="tabular text-right">{formatMoney({ cents: r.amount_cents, currency: r.currency })}</Td>
                  <Td className="tabular">Day {r.day_of_month}</Td>
                  <Td className="tabular text-muted-foreground">
                    {formatDay(r.starts_on, today)} – {r.ends_on ? formatDay(r.ends_on, today) : "ongoing"}
                  </Td>
                  <Td>
                    {r.active ? (
                      <Badge tone="good" icon={CircleCheck}>
                        Active
                      </Badge>
                    ) : (
                      <Badge tone="neutral" icon={CircleDashed}>
                        Paused
                      </Badge>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
