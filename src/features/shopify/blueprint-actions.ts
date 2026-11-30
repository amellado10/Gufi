"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { friendlyDbError } from "@/lib/db-errors";
import { siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/components/ui/form";
import type { Json } from "@/types/database";
import { positionBetween } from "@/features/tasks/model";
import { continueBlueprint, runBlueprintStage } from "./blueprint";
import { briefInput, type Blueprint } from "./blueprint-model";

// Requesting a blueprint is an authorized insert (RLS); the research then runs after the response.

const SALES = ["admin", "project_manager", "marketing"];

function startResearch(id: string) {
  after(() => runBlueprintStage(id, continueBlueprint));
}

export async function requestBlueprintAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  if (!SALES.includes(ws.role)) return { message: "Only admins, project managers and marketing can request blueprints.", values: raw };
  if (!process.env.ANTHROPIC_API_KEY || !process.env.SUPABASE_SECRET_KEY || !process.env.CRON_SECRET) return { message: "The Shopify brain isn't fully configured on the server yet.", values: raw };
  const parsed = briefInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const { client_id, ...brief } = parsed.data;
  const supabase = await createClient();
  const { data: store } = await supabase.from("client_stores").select("id").eq("organization_id", ws.organization.id).eq("client_id", client_id).order("created_at").limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("store_blueprints")
    .insert({ organization_id: ws.organization.id, client_id, store_id: store?.id ?? null, brief: brief as unknown as Json, created_by: ws.user.id })
    .select("id")
    .single();
  if (error) return { message: friendlyDbError(error, "blueprint"), values: raw };
  startResearch(data.id);
  revalidatePath("/shopify");
  redirect(`/shopify/blueprints/${data.id}`);
}

export async function regenerateBlueprintAction(blueprintId: string) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const { data: old } = await supabase.from("store_blueprints").select("client_id, store_id, brief").eq("organization_id", ws.organization.id).eq("id", blueprintId).maybeSingle();
  if (!old) redirect("/shopify?tab=blueprints");
  const { data, error } = await supabase
    .from("store_blueprints")
    .insert({ organization_id: ws.organization.id, client_id: old.client_id, store_id: old.store_id, brief: old.brief, created_by: ws.user.id })
    .select("id")
    .single();
  if (error || !data) redirect(`/shopify/blueprints/${blueprintId}?error=regenerate`);
  startResearch(data.id);
  revalidatePath("/shopify");
  redirect(`/shopify/blueprints/${data.id}`);
}

export async function deleteBlueprintAction(blueprintId: string) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const { data } = await supabase.from("store_blueprints").delete().eq("organization_id", ws.organization.id).eq("id", blueprintId).select("id");
  if (!data?.length) redirect(`/shopify/blueprints/${blueprintId}?error=delete`);
  revalidatePath("/shopify");
  redirect("/shopify?tab=blueprints");
}

// The launch checklist → tasks (in the client's most recent open project, else internal). Items
// already turned into tasks are skipped.
export async function createBlueprintTasksAction(blueprintId: string) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const { data: bp } = await supabase.from("store_blueprints").select("id, client_id, status, content").eq("organization_id", ws.organization.id).eq("id", blueprintId).maybeSingle();
  if (!bp || bp.status !== "ready" || !bp.content) redirect(`/shopify/blueprints/${blueprintId}`);
  const checklist = (bp.content as unknown as Blueprint).launch_checklist;
  const [{ data: done }, { data: project }] = await Promise.all([
    supabase.from("store_blueprint_tasks").select("checklist_index").eq("blueprint_id", blueprintId),
    supabase.from("projects").select("id").eq("organization_id", ws.organization.id).eq("client_id", bp.client_id).in("status", ["active", "planning", "on_hold"]).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const skip = new Set((done ?? []).map((d) => d.checklist_index));
  let created = 0;
  let projectId: string | null = project?.id ?? null;
  for (const [index, c] of checklist.entries()) {
    if (skip.has(index)) continue;
    const insert = async (pid: string | null) => {
      let q = supabase.from("tasks").select("position").eq("status", "todo").is("parent_task_id", null).order("position", { ascending: false }).limit(1);
      q = pid ? q.eq("project_id", pid) : q.is("project_id", null);
      const { data: last } = await q.maybeSingle();
      return supabase
        .from("tasks")
        .insert({
          organization_id: ws.organization.id,
          project_id: pid,
          title: c.item.slice(0, 300),
          description: `Store setup (${c.area}) — from the Shopify blueprint. Review before acting.\n${siteUrl()}/shopify/blueprints/${blueprintId}`,
          status: "todo",
          position: positionBetween(last?.position ?? null, null),
          created_by: ws.user.id,
        })
        .select("id")
        .single();
    };
    let { data: task, error } = await insert(projectId);
    if (error && projectId) {
      projectId = null; // can't add to that project: fall back to internal tasks
      ({ data: task, error } = await insert(null));
    }
    if (error || !task) break;
    const { error: mapError } = await supabase.from("store_blueprint_tasks").insert({ organization_id: ws.organization.id, blueprint_id: blueprintId, checklist_index: index, task_id: task.id });
    if (mapError) {
      await supabase.from("tasks").delete().eq("id", task.id); // someone else just made it
      continue;
    }
    created++;
  }
  revalidatePath(`/shopify/blueprints/${blueprintId}`);
  revalidatePath("/tasks");
  redirect(`/shopify/blueprints/${blueprintId}?tasks=${created}`);
}

export async function savePlaybookAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const content = String(form.get("content") ?? "");
  if (ws.role !== "admin" && ws.role !== "project_manager") return { message: "Only admins and project managers can edit the playbook.", values: { content } };
  if (content.length > 20000) return { errors: { content: ["Keep the playbook under 20,000 characters."] }, values: { content } };
  const supabase = await createClient();
  const { error } = await supabase.from("shopify_playbooks").upsert({ organization_id: ws.organization.id, content, updated_by: ws.user.id }, { onConflict: "organization_id" });
  if (error) return { message: friendlyDbError(error, "playbook"), values: { content } };
  revalidatePath("/settings");
  return { ok: true, message: "Playbook saved. New blueprints follow it." };
}
