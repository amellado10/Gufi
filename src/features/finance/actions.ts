"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { friendlyDbError } from "@/lib/db-errors";
import { can } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/format";
import type { FormState } from "@/components/ui/form";
import { expenseInput, moneyInput } from "./expenses";
import { ORIGINATION_BPS, splitProblems, type SplitLine } from "./split";

const Payload = z.object({
  origination: z.uuid().nullable(),
  team: z.array(z.object({ partnerId: z.uuid(), percentBps: z.number().int().min(1).max(10000) })).max(20),
});

// Replace a project's split (admins only; RLS enforces it too). The database re-checks the limits.
export async function saveProjectSplitAction(projectId: string, input: z.input<typeof Payload>): Promise<{ ok: true } | { ok: false; message: string }> {
  const ws = await requireWorkspace();
  if (!can(ws.role, "partners:read")) return { ok: false, message: "Only admins can change the split." };
  if (!z.uuid().safeParse(projectId).success) return { ok: false, message: "Unknown project." };
  const parsed = Payload.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the people and percentages." };

  const lines: SplitLine[] = [
    ...(parsed.data.origination ? [{ partnerId: parsed.data.origination, role: "origination" as const, percentBps: ORIGINATION_BPS }] : []),
    ...parsed.data.team.map((t) => ({ partnerId: t.partnerId, role: "delivery" as const, percentBps: t.percentBps })),
  ];
  const problems = splitProblems(lines);
  if (problems.length) return { ok: false, message: problems.join(" ") };

  const supabase = await createClient();
  const org = ws.organization.id;
  const { data: project } = await supabase.from("projects").select("id").eq("organization_id", org).eq("id", projectId).maybeSingle();
  if (!project) return { ok: false, message: "Unknown project." };

  const { data: previous } = await supabase.from("project_splits").select("partner_id, role, percent_bps").eq("organization_id", org).eq("project_id", projectId);
  const { error: delError } = await supabase.from("project_splits").delete().eq("organization_id", org).eq("project_id", projectId);
  if (delError) return { ok: false, message: friendlyDbError(delError, "split") };
  if (lines.length) {
    const { error } = await supabase
      .from("project_splits")
      .insert(lines.map((l) => ({ organization_id: org, project_id: projectId, partner_id: l.partnerId, role: l.role, percent_bps: l.percentBps })));
    if (error) {
      // Put the previous split back so a failed save never leaves the project without one.
      if (previous?.length) {
        await supabase.from("project_splits").insert(previous.map((p) => ({ organization_id: org, project_id: projectId, partner_id: p.partner_id, role: p.role, percent_bps: p.percent_bps })));
      }
      return { ok: false, message: error.message.includes("15%") || error.message.includes("100%") ? error.message : friendlyDbError(error, "split") };
    }
  }
  // Keep the deal that produced this project in line with who brought the client.
  await supabase
    .from("opportunities")
    .update(
      parsed.data.origination
        ? { brought_by_kind: "partner", brought_by_partner_id: parsed.data.origination }
        : { brought_by_kind: "gufi", brought_by_partner_id: null },
    )
    .eq("organization_id", org)
    .eq("won_project_id", projectId);
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/finance");
  revalidatePath("/pipeline");
  return { ok: true };
}

const formValues = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));

// Contract, ITBMS, collected and invoice details for a project (admins and finance).
export async function saveProjectMoneyAction(projectId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  if (!can(ws.role, "finance:read")) return { message: "Only admins and finance can change a project's money." };
  const raw = formValues(form);
  const parsed = moneyInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const supabase = await createClient();
  // What's typed is the balance before Güfi OS invoices; the database adds invoice payments on top.
  const { collected_cents, outstanding_cents, ...rest } = parsed.data;
  const { error } = await supabase.from("project_finances").upsert(
    {
      project_id: projectId,
      organization_id: ws.organization.id,
      ...rest,
      opening_collected_cents: collected_cents,
      opening_outstanding_cents: outstanding_cents,
      as_of: todayIn(ws.organization.timezone),
      source: "Entered in Güfi OS",
    },
    { onConflict: "project_id" },
  );
  if (error) return { message: friendlyDbError(error, "amount"), values: raw };
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/finance");
  return { ok: true, message: "Saved." };
}

export async function addProjectExpenseAction(projectId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  if (!can(ws.role, "projects:finances")) return { message: "Your role can't add expenses." };
  const raw = formValues(form);
  const parsed = expenseInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const supabase = await createClient();
  const { error } = await supabase
    .from("project_expenses")
    .insert({ ...parsed.data, organization_id: ws.organization.id, project_id: projectId, currency: ws.organization.default_currency, created_by: ws.user.id });
  if (error) return { message: friendlyDbError(error, "expense"), values: raw };
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, message: "Expense added." };
}

export async function deleteProjectExpenseAction(expenseId: string, projectId: string) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  await supabase.from("project_expenses").delete().eq("organization_id", ws.organization.id).eq("id", expenseId);
  revalidatePath(`/projects/${projectId}`);
}
