import type { Metadata } from "next";
import { Building } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { NewInvoiceForm } from "@/features/invoices/forms";
import { billingOptions } from "@/features/invoices/queries";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/invoices/new">) {
  const ws = await requirePermission("invoices:manage");
  const params = await searchParams;
  const { clients, projects } = await billingOptions(ws.organization.id);
  const project = projects.find((p) => p.value === params.project);
  const client = project?.clientId ?? (clients.some((c) => c.value === params.client) ? String(params.client) : "");

  return (
    <>
      <PageHeader back={{ href: project ? `/projects/${project.value}` : "/invoices", label: project ? project.label : "Invoices" }} title="New invoice" description="Start a draft. You add the lines next; nothing is issued or sent yet." />
      <Card className="max-w-3xl">
        {clients.length === 0 ? (
          <EmptyState icon={Building} title="Add a client first" action={<ButtonLink href="/clients/new">New client</ButtonLink>}>
            Every invoice belongs to a client.
          </EmptyState>
        ) : (
          <NewInvoiceForm clients={clients} projects={projects} defaults={{ client_id: client, project_id: project?.value ?? "" }} />
        )}
      </Card>
    </>
  );
}
