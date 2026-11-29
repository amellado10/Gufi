import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Trash } from "lucide-react";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { deleteRetainerAction } from "@/features/invoices/actions";
import { RetainerForm } from "@/features/invoices/forms";
import { billingOptions, listRetainers } from "@/features/invoices/queries";
import { buttonClass } from "@/components/ui/button-styles";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Retainer" };

export default async function RetainerPage({ params }: PageProps<"/invoices/retainers/[id]">) {
  const ws = await requirePermission("invoices:manage");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [retainers, { clients, projects }] = await Promise.all([listRetainers(ws.organization.id), billingOptions(ws.organization.id)]);
  const r = retainers.find((x) => x.id === id);
  if (!r) notFound();
  return (
    <>
      <PageHeader
        back={{ href: "/invoices/retainers", label: "Retainers" }}
        title={r.client?.name ?? "Retainer"}
        description="Changes apply to the next monthly drafts. Drafts already created keep their amounts until you edit them."
        actions={
          <form action={deleteRetainerAction.bind(null, r.id)}>
            <button type="submit" className={buttonClass("danger", "sm")}>
              <Trash aria-hidden className="size-3.5" /> Delete
            </button>
          </form>
        }
      />
      <Card className="max-w-3xl">
        <RetainerForm
          retainerId={r.id}
          clients={clients}
          projects={projects}
          defaults={{
            client_id: r.client_id,
            project_id: r.project_id ?? "",
            title: r.title,
            amount: (r.amount_cents / 100).toFixed(2),
            tax_rate_bps: String(r.tax_rate_bps),
            language: r.language,
            day_of_month: String(r.day_of_month),
            due_days: String(r.due_days),
            starts_on: r.starts_on,
            ends_on: r.ends_on ?? "",
            active: r.active,
          }}
        />
      </Card>
    </>
  );
}
