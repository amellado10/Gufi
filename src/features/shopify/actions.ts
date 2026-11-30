"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission, requireWorkspace } from "@/lib/auth";
import { friendlyDbError } from "@/lib/db-errors";
import { addDays, todayIn } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/components/ui/form";
import { positionBetween } from "@/features/tasks/model";
import { runShopifyJob } from "./job";
import { MATCH_STATUS, storeInput, type Analysis, type MatchStatus } from "./model";

// Everything here runs as the signed-in person (RLS applies), except "Refresh now", which starts
// the same background job the daily schedule runs (admins only).

const canManage = (role: string) => role === "admin" || role === "project_manager";

function refresh(clientId?: string | null) {
  revalidatePath("/shopify");
  if (clientId) revalidatePath(`/clients/${clientId}`);
}

export async function saveStoreAction(storeId: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  if (!canManage(ws.role)) return { message: "Only admins and project managers can edit store profiles.", values: raw };
  const parsed = storeInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const supabase = await createClient();
  const { error } = storeId
    ? await supabase.from("client_stores").update(parsed.data).eq("organization_id", ws.organization.id).eq("id", storeId)
    : await supabase.from("client_stores").insert({ ...parsed.data, organization_id: ws.organization.id, created_by: ws.user.id });
  if (error) return { message: error.code === "23505" ? "That store domain is already in Güfi OS." : friendlyDbError(error, "store"), values: raw };
  refresh(parsed.data.client_id);
  return { ok: true, message: "Store profile saved. It's included in the next daily check." };
}

export async function deleteStoreAction(storeId: string, clientId: string) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  await supabase.from("client_stores").delete().eq("organization_id", ws.organization.id).eq("id", storeId);
  refresh(clientId);
}

export async function setMatchStatusAction(matchId: string, status: MatchStatus) {
  const ws = await requireWorkspace();
  if (!(status in MATCH_STATUS)) return;
  const supabase = await createClient();
  await supabase.from("shopify_matches").update({ status }).eq("organization_id", ws.organization.id).eq("id", matchId);
  refresh();
}

async function loadMatch(matchId: string, organizationId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("shopify_matches")
    .select("id, opportunity, reasons, effort_estimate, value_estimate, task_id, deal_id, update:shopify_updates(id, title, url, analysis), store:client_stores(domain, client_id, client:clients(id, name))")
    .eq("organization_id", organizationId)
    .eq("id", matchId)
    .maybeSingle();
  return data as unknown as {
    id: string;
    opportunity: string | null;
    reasons: string;
    effort_estimate: string | null;
    value_estimate: string | null;
    task_id: string | null;
    deal_id: string | null;
    update: { id: string; title: string; url: string; analysis: Analysis | null } | null;
    store: { domain: string; client_id: string; client: { id: string; name: string } | null } | null;
  } | null;
}

const describe = (m: NonNullable<Awaited<ReturnType<typeof loadMatch>>>) =>
  [
    `Shopify update: ${m.update?.title} (${m.update?.url})`,
    `Store: ${m.store?.domain}`,
    "",
    m.opportunity ? `Opportunity: ${m.opportunity}` : null,
    `Why: ${m.reasons}`,
    m.value_estimate ? `Client value: ${m.value_estimate}` : null,
    m.effort_estimate ? `Effort: ${m.effort_estimate}` : null,
    m.update?.analysis?.technical_plan.length ? `\nTechnical plan (AI draft):\n${m.update.analysis.technical_plan.map((s) => `- ${s}`).join("\n")}` : null,
    "\nDrafted by Güfi AI from Shopify's official changelog. Review before acting.",
  ]
    .filter((x) => x !== null)
    .join("\n");

// A draft task: in the client's most recent open project if you can add tasks there, else internal.
export async function createTaskFromMatchAction(matchId: string) {
  const ws = await requirePermission("projects:read-all");
  const m = await loadMatch(matchId, ws.organization.id);
  if (!m?.update || !m.store) redirect("/shopify?tab=opportunities");
  if (m.task_id) redirect(`/tasks/${m.task_id}`);
  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id")
    .eq("organization_id", ws.organization.id)
    .eq("client_id", m.store.client_id)
    .in("status", ["active", "planning", "on_hold"])
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const title = `Shopify: ${m.update.title}`.slice(0, 300);
  const insert = async (projectId: string | null) => {
    let q = supabase.from("tasks").select("position").eq("status", "todo").is("parent_task_id", null).order("position", { ascending: false }).limit(1);
    q = projectId ? q.eq("project_id", projectId) : q.is("project_id", null);
    const { data: last } = await q.maybeSingle();
    return supabase
      .from("tasks")
      .insert({ organization_id: ws.organization.id, project_id: projectId, title, description: describe(m), status: "todo", position: positionBetween(last?.position ?? null, null), created_by: ws.user.id })
      .select("id")
      .single();
  };
  let { data: task, error } = await insert(project?.id ?? null);
  if (error && project) ({ data: task, error } = await insert(null));
  if (error || !task) redirect(`/shopify/updates/${m.update.id}?error=task`);
  await supabase.from("shopify_matches").update({ task_id: task.id, status: "reviewing" }).eq("id", m.id);
  refresh(m.store.client_id);
  redirect(`/tasks/${task.id}`);
}

// A deal in the first pipeline stage, for following up with the client. No price is invented:
// the value stays empty until someone quotes it.
export async function createDealFromMatchAction(matchId: string) {
  const ws = await requirePermission("pipeline:write");
  const m = await loadMatch(matchId, ws.organization.id);
  if (!m?.update || !m.store?.client) redirect("/shopify?tab=opportunities");
  if (m.deal_id) redirect(`/pipeline/${m.deal_id}`);
  const supabase = await createClient();
  const { data: stage } = await supabase.from("pipeline_stages").select("id").eq("organization_id", ws.organization.id).eq("kind", "open").order("position").limit(1).maybeSingle();
  if (!stage) redirect(`/shopify/updates/${m.update.id}?error=deal`);
  const { data: deal, error } = await supabase
    .from("opportunities")
    .insert({
      organization_id: ws.organization.id,
      client_id: m.store.client_id,
      title: `${m.update.title.slice(0, 120)} · ${m.store.client.name}`.slice(0, 200),
      stage_id: stage.id,
      owner_id: ws.user.id,
      source: "existing_client",
      source_detail: "Shopify intelligence",
      next_follow_up_on: addDays(todayIn(ws.organization.timezone), 3),
      notes: describe(m).slice(0, 10000),
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error || !deal) redirect(`/shopify/updates/${m.update.id}?error=deal`);
  await supabase.from("shopify_matches").update({ deal_id: deal.id, status: "proposed" }).eq("id", m.id);
  refresh(m.store.client_id);
  redirect(`/pipeline/${deal.id}`);
}

// Admins: run the daily job now (smaller batch, so it fits in one request).
export async function refreshNowAction(): Promise<{ ok: boolean; message: string }> {
  const ws = await requireWorkspace();
  if (ws.role !== "admin") return { ok: false, message: "Only admins can refresh now." };
  try {
    const r = await runShopifyJob({ trigger: "manual", analyzeLimit: 15, matchLimit: 15 });
    revalidatePath("/shopify");
    if (r.skipped) return { ok: false, message: "A refresh is already running. Try again in a few minutes." };
    const s = r.stats;
    return {
      ok: r.errors.length === 0,
      message: `${s.inserted} new, ${s.analyzed} analysed, ${s.matches} client match${s.matches === 1 ? "" : "es"}${r.errors.length ? `. ${r.errors.length} problem${r.errors.length === 1 ? "" : "s"}: ${r.errors[0]}` : "."}`,
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "The refresh failed." };
  }
}
