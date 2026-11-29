"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { friendlyDbError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import { parseMoneyToCents } from "@/features/pipeline/model";
import { parseQuantity } from "@/features/proposals/model";
import type { FormState } from "@/components/ui/form";
import { draftPayload, type DraftPayload } from "./model";

// Every action runs as the signed-in person; RLS allows only admins and finance. Issuing, voiding
// and payments are explicit, one at a time; nothing here moves money.

function refresh(invoiceId?: string, projectId?: string | null) {
  revalidatePath("/invoices");
  if (invoiceId) revalidatePath(`/invoices/${invoiceId}`);
  if (projectId) revalidatePath(`/projects/${projectId}`);
  revalidatePath("/finance");
  revalidatePath("/calendar");
}

const dbMessage = (e: { message: string; code?: string }, thing: string) => (e.code === "23514" || e.code === "42501" ? e.message : friendlyDbError(e, thing));

export async function createInvoiceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requirePermission("invoices:manage");
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const parsed = z
    .object({ client_id: z.uuid("Choose a client."), project_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null), language: z.enum(["es", "en"]).default("es") })
    .safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("invoices")
    .insert({ ...parsed.data, organization_id: ws.organization.id, currency: ws.organization.default_currency, created_by: ws.user.id })
    .select("id")
    .single();
  if (error) return { message: dbMessage(error, "invoice"), values: raw };
  refresh(undefined, parsed.data.project_id);
  redirect(`/invoices/${data.id}`);
}

// Save a draft: header + all lines (replaced). The database recomputes the totals.
export async function saveDraftAction(invoiceId: string, input: DraftPayload): Promise<{ ok: true } | { ok: false; message: string; issues?: { path: (string | number)[]; message: string }[] }> {
  const ws = await requirePermission("invoices:manage");
  const parsed = draftPayload.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", issues: parsed.error.issues.map((i) => ({ path: i.path as (string | number)[], message: i.message })) };
  const { items, ...header } = parsed.data;
  const supabase = await createClient();
  const { data: current } = await supabase.from("invoices").select("status, project_id").eq("organization_id", ws.organization.id).eq("id", invoiceId).maybeSingle();
  if (!current) return { ok: false, message: "Unknown invoice." };
  if (current.status !== "draft") return { ok: false, message: "This invoice was issued and can't be changed." };

  const { error } = await supabase.from("invoices").update(header).eq("id", invoiceId);
  if (error) return { ok: false, message: dbMessage(error, "invoice") };
  const { error: delError } = await supabase.from("invoice_items").delete().eq("invoice_id", invoiceId);
  if (delError) return { ok: false, message: dbMessage(delError, "line") };
  if (items.length) {
    const { error: itemsError } = await supabase.from("invoice_items").insert(
      items.map((it, i) => ({
        organization_id: ws.organization.id,
        invoice_id: invoiceId,
        position: i + 1,
        description: it.description,
        quantity_hundredths: parseQuantity(it.quantity) as number,
        unit_price_cents: parseMoneyToCents(it.unit_price) as number,
      })),
    );
    if (itemsError) return { ok: false, message: dbMessage(itemsError, "line") };
  }
  refresh(invoiceId, header.project_id ?? current.project_id);
  return { ok: true };
}

export async function deleteDraftAction(invoiceId: string) {
  const ws = await requirePermission("invoices:manage");
  const supabase = await createClient();
  const { data } = await supabase.from("invoices").delete().eq("organization_id", ws.organization.id).eq("id", invoiceId).eq("status", "draft").select("project_id");
  if (!data?.length) redirect(`/invoices/${invoiceId}?error=delete`);
  refresh(undefined, data[0].project_id);
  redirect("/invoices");
}

export async function issueInvoiceAction(invoiceId: string): Promise<{ ok: true; number: number } | { ok: false; message: string }> {
  await requirePermission("invoices:manage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("issue_invoice", { p_invoice: invoiceId });
  if (error) return { ok: false, message: dbMessage(error, "invoice") };
  const { data: inv } = await supabase.from("invoices").select("project_id").eq("id", invoiceId).maybeSingle();
  refresh(invoiceId, inv?.project_id);
  return { ok: true, number: data };
}

export async function voidInvoiceAction(invoiceId: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requirePermission("invoices:manage");
  const reason = String(form.get("reason") ?? "").trim();
  if (reason.length < 3) return { errors: { reason: ["Say why the invoice is void."] }, values: { reason } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_invoice", { p_invoice: invoiceId, p_reason: reason.slice(0, 500) });
  if (error) return { message: dbMessage(error, "invoice"), values: { reason } };
  const { data: inv } = await supabase.from("invoices").select("project_id").eq("id", invoiceId).maybeSingle();
  refresh(invoiceId, inv?.project_id);
  return { ok: true, message: "Invoice voided." };
}

const paymentInput = z.object({
  paid_on: z.iso.date("Choose the date it arrived."),
  amount: z.string().trim().min(1, "Enter the amount received."),
  method: z.enum(["transfer", "yappy", "card", "cash", "check", "other"]),
  reference: z
    .string()
    .trim()
    .max(120)
    .transform((v) => v || null),
  note: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => v || null),
});

export async function recordPaymentAction(invoiceId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requirePermission("invoices:manage");
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const parsed = paymentInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const cents = parseMoneyToCents(parsed.data.amount);
  if (cents === "invalid" || cents === null || cents <= 0) return { errors: { amount: ["Enter an amount like 1,250.00."] }, values: raw };
  const { amount: _amount, ...rest } = parsed.data;
  void _amount;
  const supabase = await createClient();
  const { error } = await supabase
    .from("invoice_payments")
    .insert({ ...rest, amount_cents: cents, organization_id: ws.organization.id, invoice_id: invoiceId, created_by: ws.user.id });
  if (error) return { message: dbMessage(error, "payment"), values: raw };
  const { data: inv } = await supabase.from("invoices").select("project_id").eq("id", invoiceId).maybeSingle();
  refresh(invoiceId, inv?.project_id);
  return { ok: true, message: "Payment recorded." };
}

export async function deletePaymentAction(paymentId: string, invoiceId: string) {
  const ws = await requirePermission("invoices:manage");
  const supabase = await createClient();
  await supabase.from("invoice_payments").delete().eq("organization_id", ws.organization.id).eq("id", paymentId);
  const { data: inv } = await supabase.from("invoices").select("project_id").eq("id", invoiceId).maybeSingle();
  refresh(invoiceId, inv?.project_id);
}

// Official tax invoice from the other system + internal note (allowed after issuing).
export async function saveFiscalAction(invoiceId: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requirePermission("invoices:manage");
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const parsed = z
    .object({
      fiscal_number: z
        .string()
        .trim()
        .max(80)
        .transform((v) => v || null),
      fiscal_date: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
      internal_note: z
        .string()
        .trim()
        .max(4000)
        .transform((v) => v || null),
    })
    .safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const supabase = await createClient();
  const { error } = await supabase.from("invoices").update(parsed.data).eq("id", invoiceId);
  if (error) return { message: dbMessage(error, "invoice"), values: raw };
  refresh(invoiceId);
  return { ok: true, message: "Saved." };
}

// First time someone opens email / WhatsApp to send it, remember when.
export async function markSentAction(invoiceId: string) {
  await requirePermission("invoices:manage");
  const supabase = await createClient();
  await supabase.from("invoices").update({ sent_at: new Date().toISOString() }).eq("id", invoiceId).is("sent_at", null);
  refresh(invoiceId);
}

export async function setLinkActiveAction(invoiceId: string, active: boolean) {
  await requirePermission("invoices:manage");
  const supabase = await createClient();
  await supabase.from("invoices").update({ link_revoked_at: active ? null : new Date().toISOString() }).eq("id", invoiceId);
  refresh(invoiceId);
}

export async function createScheduleInvoicesAction(proposalId: string, projectId: string) {
  await requirePermission("invoices:manage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_schedule_invoices", { p_proposal: proposalId });
  refresh(undefined, projectId);
  redirect(`/projects/${projectId}?schedule=${error ? "error" : String(data ?? 0)}#invoices`);
}

// ── Retainers ───────────────────────────────────────────────────────────────

const retainerInput = z
  .object({
    client_id: z.uuid("Choose a client."),
    project_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    title: z.string().trim().min(1, "Describe what's billed each month.").max(200),
    amount: z.string().trim().min(1, "Enter the monthly amount before tax."),
    tax_rate_bps: z.coerce.number().pipe(z.union([z.literal(0), z.literal(700)])),
    language: z.enum(["es", "en"]),
    day_of_month: z.coerce.number().int().min(1, "Day 1 to 28.").max(28, "Day 1 to 28."),
    due_days: z.coerce.number().int().min(0).max(120, "At most 120 days."),
    starts_on: z.iso.date("Choose the first month."),
    ends_on: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
    active: z
      .string()
      .optional()
      .transform((v) => v === "on"),
  })
  .refine((v) => !v.ends_on || v.ends_on >= v.starts_on, { path: ["ends_on"], message: "The end can't be before the start." });

function retainerRow(raw: Record<string, string>) {
  const parsed = retainerInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };
  const cents = parseMoneyToCents(parsed.data.amount);
  if (cents === "invalid" || cents === null || cents <= 0) return { errors: { amount: ["Enter an amount like 450.00."] } };
  const { amount: _a, ...rest } = parsed.data;
  void _a;
  return { row: { ...rest, amount_cents: cents } };
}

export async function saveRetainerAction(retainerId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requirePermission("invoices:manage");
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const r = retainerRow(raw);
  if ("errors" in r) return { errors: r.errors, values: raw };
  const supabase = await createClient();
  const { error } = retainerId
    ? await supabase.from("retainers").update(r.row).eq("organization_id", ws.organization.id).eq("id", retainerId)
    : await supabase.from("retainers").insert({ ...r.row, organization_id: ws.organization.id, currency: ws.organization.default_currency, created_by: ws.user.id });
  if (error) return { message: dbMessage(error, "retainer"), values: raw };
  revalidatePath("/invoices/retainers");
  redirect("/invoices/retainers");
}

export async function deleteRetainerAction(retainerId: string) {
  const ws = await requirePermission("invoices:manage");
  const supabase = await createClient();
  await supabase.from("retainers").delete().eq("organization_id", ws.organization.id).eq("id", retainerId);
  revalidatePath("/invoices/retainers");
  redirect("/invoices/retainers");
}

// ── Workspace invoice details ───────────────────────────────────────────────

export async function saveInvoiceDetailsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requirePermission("settings:manage");
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const t = (max: number) =>
    z
      .string()
      .trim()
      .max(max, `Keep this under ${max} characters.`)
      .transform((v) => v || null);
  const parsed = z.object({ legal_name: t(200), tax_id: t(60), address: t(500), payment_instructions: t(2000) }).safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const supabase = await createClient();
  const { error } = await supabase.from("organizations").update(parsed.data).eq("id", ws.organization.id);
  if (error) return { message: friendlyDbError(error, "settings"), values: raw };
  revalidatePath("/settings");
  return { ok: true, message: "Invoice details saved." };
}
