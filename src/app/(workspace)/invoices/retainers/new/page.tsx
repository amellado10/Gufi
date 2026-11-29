import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { todayIn } from "@/lib/format";
import { RetainerForm } from "@/features/invoices/forms";
import { billingOptions } from "@/features/invoices/queries";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "New retainer" };

export default async function NewRetainerPage() {
  const ws = await requirePermission("invoices:manage");
  const { clients, projects } = await billingOptions(ws.organization.id);
  return (
    <>
      <PageHeader back={{ href: "/invoices/retainers", label: "Retainers" }} title="New retainer" />
      <Card className="max-w-3xl">
        <RetainerForm retainerId={null} clients={clients} projects={projects} defaults={{ starts_on: `${todayIn(ws.organization.timezone).slice(0, 7)}-01` }} />
      </Card>
    </>
  );
}
