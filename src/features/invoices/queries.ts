import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";
import type { PublicInvoice } from "./model";

// Read through the person's session: RLS lets only admins and finance see invoices.

export type InvoiceRow = Pick<
  Tables<"invoices">,
  "id" | "number" | "status" | "client_id" | "project_id" | "issue_date" | "due_date" | "currency" | "total_cents" | "paid_cents" | "retainer_id" | "proposal_id" | "created_at"
> & { client: { id: string; name: string } | null; project: { id: string; name: string } | null };

const ROW = "id, number, status, client_id, project_id, issue_date, due_date, currency, total_cents, paid_cents, retainer_id, proposal_id, created_at, client:clients(id, name), project:projects(id, name)";

export async function listInvoices(organizationId: string, opts: { clientId?: string; projectId?: string } = {}): Promise<InvoiceRow[]> {
  const supabase = await createClient();
  let q = supabase.from("invoices").select(ROW).eq("organization_id", organizationId);
  if (opts.clientId) q = q.eq("client_id", opts.clientId);
  if (opts.projectId) q = q.eq("project_id", opts.projectId);
  const { data, error } = await q.order("number", { ascending: false, nullsFirst: true }).order("created_at", { ascending: false }).limit(1000);
  if (error) throw new Error(`Could not load invoices: ${error.message}`);
  return (data ?? []) as unknown as InvoiceRow[];
}

export async function getInvoice(organizationId: string, id: string) {
  const supabase = await createClient();
  const { data: invoice, error } = await supabase
    .from("invoices")
    .select("*, client:clients(id, name, legal_name), project:projects(id, name)")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the invoice: ${error.message}`);
  if (!invoice) return null;
  const [{ data: items }, { data: payments }, { data: contacts }, { data: org }] = await Promise.all([
    supabase.from("invoice_items").select("id, position, description, quantity_hundredths, unit_price_cents, line_total_cents").eq("invoice_id", id).order("position"),
    supabase.from("invoice_payments").select("id, paid_on, amount_cents, method, reference, note, created_by, created_at").eq("invoice_id", id).order("paid_on"),
    supabase.from("contacts").select("id, full_name, email, phone, is_primary").eq("client_id", invoice.client_id).order("is_primary", { ascending: false }).order("full_name"),
    supabase.from("organizations").select("name, legal_name, tax_id, address, payment_instructions").eq("id", organizationId).single(),
  ]);
  return {
    invoice: invoice as Tables<"invoices"> & { client: { id: string; name: string; legal_name: string | null } | null; project: { id: string; name: string } | null },
    items: items ?? [],
    payments: payments ?? [],
    contacts: contacts ?? [],
    organization: org!,
  };
}

// The same document the client sees, built from the internal record (for previews).
export function toPublicInvoice(d: NonNullable<Awaited<ReturnType<typeof getInvoice>>>): PublicInvoice {
  const i = d.invoice;
  return {
    number: i.number ?? 0,
    status: i.status === "void" ? "void" : "issued",
    language: i.language,
    currency: i.currency,
    tax_rate_bps: i.tax_rate_bps,
    subtotal_cents: i.subtotal_cents,
    tax_cents: i.tax_cents,
    total_cents: i.total_cents,
    paid_cents: i.paid_cents,
    issue_date: i.issue_date ?? "",
    due_date: i.due_date ?? "",
    client_note: i.client_note,
    fiscal_number: i.fiscal_number,
    fiscal_date: i.fiscal_date,
    voided_at: i.voided_at,
    client: { name: i.client?.name ?? "—", legal_name: i.client?.legal_name ?? null },
    organization: d.organization,
    items: d.items.map((it) => ({ description: it.description, quantity_hundredths: it.quantity_hundredths, unit_price_cents: it.unit_price_cents, line_total_cents: it.line_total_cents })),
  };
}

export async function listRetainers(organizationId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("retainers")
    .select("*, client:clients(id, name), project:projects(id, name)")
    .eq("organization_id", organizationId)
    .order("active", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load retainers: ${error.message}`);
  return (data ?? []) as unknown as (Tables<"retainers"> & { client: { id: string; name: string } | null; project: { id: string; name: string } | null })[];
}

// Clients and their open projects, for the invoice / retainer forms.
export async function billingOptions(organizationId: string) {
  const supabase = await createClient();
  const [{ data: clients }, { data: projects }] = await Promise.all([
    supabase.from("clients").select("id, name").eq("organization_id", organizationId).order("name").limit(2000),
    supabase.from("projects").select("id, name, client_id, status").eq("organization_id", organizationId).order("name").limit(2000),
  ]);
  return {
    clients: (clients ?? []).map((c) => ({ value: c.id, label: c.name })),
    projects: (projects ?? []).map((p) => ({ value: p.id, label: p.name, clientId: p.client_id, status: p.status })),
  };
}

// Accepted proposals of a project whose payment schedule still has milestones without a draft.
export async function scheduleToInvoice(organizationId: string, projectId: string) {
  const supabase = await createClient();
  const { data: proposals } = await supabase.from("proposals").select("id, number, title, status").eq("organization_id", organizationId).eq("project_id", projectId).eq("status", "accepted");
  if (!proposals?.length) return [];
  const { data: invoiced } = await supabase.from("invoices").select("proposal_id, proposal_milestone_id").in("proposal_id", proposals.map((p) => p.id));
  const { data: versions } = await supabase
    .from("proposal_versions")
    .select("id, proposal_id, status, proposal_payment_milestones(id)")
    .in("proposal_id", proposals.map((p) => p.id))
    .eq("status", "accepted");
  return proposals
    .map((p) => {
      const milestones = ((versions ?? []).find((v) => v.proposal_id === p.id)?.proposal_payment_milestones ?? []) as { id: string }[];
      const done = new Set((invoiced ?? []).filter((i) => i.proposal_id === p.id).map((i) => i.proposal_milestone_id));
      return { id: p.id, number: p.number, title: p.title, milestones: milestones.length, remaining: milestones.filter((m) => !done.has(m.id)).length };
    })
    .filter((p) => p.milestones > 0);
}
