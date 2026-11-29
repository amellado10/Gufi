"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { friendlyDbError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/components/ui/form";
import { needsRenumber, positionBetween, taskInput, TASK_STATUSES, type TaskStatus } from "./model";

// Everything here runs as the signed-in person: RLS decides which tasks they can touch.

function refresh(projectId: string | null, taskId?: string) {
  revalidatePath("/tasks");
  revalidatePath("/");
  if (projectId) revalidatePath(`/projects/${projectId}/board`);
  if (taskId) revalidatePath(`/tasks/${taskId}`);
}

async function lastPosition(supabase: Awaited<ReturnType<typeof createClient>>, projectId: string | null, status: TaskStatus, parentId: string | null) {
  let q = supabase.from("tasks").select("position").eq("status", status).order("position", { ascending: false }).limit(1);
  q = projectId ? q.eq("project_id", projectId) : q.is("project_id", null);
  q = parentId ? q.eq("parent_task_id", parentId) : q.is("parent_task_id", null);
  const { data } = await q.maybeSingle();
  return positionBetween(data?.position ?? null, null);
}

export async function createTaskAction(input: {
  projectId: string | null;
  title: string;
  status?: TaskStatus;
  parentId?: string | null;
  assignToMe?: boolean;
}): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const ws = await requireWorkspace();
  const title = input.title.trim().slice(0, 300);
  if (!title) return { ok: false, message: "Write a title first." };
  if (input.projectId && !z.uuid().safeParse(input.projectId).success) return { ok: false, message: "Unknown project." };
  const status = input.status && TASK_STATUSES.includes(input.status) ? input.status : "todo";
  const supabase = await createClient();

  let projectId = input.projectId;
  if (input.parentId) {
    const { data: parent } = await supabase.from("tasks").select("project_id").eq("id", input.parentId).maybeSingle();
    if (!parent) return { ok: false, message: "Unknown task." };
    projectId = parent.project_id;
  }
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      organization_id: ws.organization.id,
      project_id: projectId,
      parent_task_id: input.parentId ?? null,
      title,
      status,
      position: await lastPosition(supabase, projectId, status, input.parentId ?? null),
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error) return { ok: false, message: error.code === "42501" ? "You can't add tasks here." : friendlyDbError(error, "task") };
  if (input.assignToMe) {
    await supabase.from("task_assignees").insert({ organization_id: ws.organization.id, task_id: data.id, user_id: ws.user.id });
  }
  refresh(projectId, input.parentId ?? undefined);
  return { ok: true, id: data.id };
}

// Board drag and drop: new column and the neighbours it was dropped between.
export async function moveTaskAction(input: { taskId: string; status: TaskStatus; beforeId: string | null; afterId: string | null }): Promise<{ ok: true } | { ok: false; message: string }> {
  const ws = await requireWorkspace();
  if (!TASK_STATUSES.includes(input.status)) return { ok: false, message: "Unknown column." };
  const supabase = await createClient();
  const ids = [input.beforeId, input.afterId].filter((x): x is string => Boolean(x));
  const { data: neighbours } = ids.length ? await supabase.from("tasks").select("id, position").in("id", ids) : { data: [] };
  const pos = (id: string | null) => (id ? (neighbours?.find((n) => n.id === id)?.position ?? null) : null);
  const position = positionBetween(pos(input.beforeId), pos(input.afterId));

  const { data, error } = await supabase
    .from("tasks")
    .update({ status: input.status, position })
    .eq("organization_id", ws.organization.id)
    .eq("id", input.taskId)
    .select("project_id");
  if (error) return { ok: false, message: friendlyDbError(error, "task") };
  if (!data?.length) return { ok: false, message: "You can't move this task." };

  // Keep positions splittable: renumber the column when gaps get tiny.
  const projectId = data[0].project_id;
  let col = supabase.from("tasks").select("id, position").eq("status", input.status).is("parent_task_id", null).order("position");
  col = projectId ? col.eq("project_id", projectId) : col.is("project_id", null);
  const { data: column } = await col;
  if (column && needsRenumber(column.map((c) => c.position))) {
    await Promise.all(column.map((c, i) => supabase.from("tasks").update({ position: (i + 1) * 1000 }).eq("id", c.id)));
  }
  refresh(projectId, input.taskId);
  return { ok: true };
}

export async function updateTaskAction(taskId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const raw = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const parsed = taskInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const { estimate_hours, ...rest } = parsed.data;
  if (rest.blocked && !rest.blocked_reason) return { errors: { blocked_reason: ["Say what it's waiting for."] }, values: raw };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ ...rest, estimate_minutes: estimate_hours })
    .eq("organization_id", ws.organization.id)
    .eq("id", taskId)
    .select("project_id");
  if (error) return { message: friendlyDbError(error, "task"), values: raw };
  if (!data?.length) return { message: "You can't edit this task." };
  refresh(data[0].project_id, taskId);
  return { ok: true, message: "Saved." };
}

export async function setTaskStatusAction(taskId: string, status: TaskStatus) {
  const ws = await requireWorkspace();
  if (!TASK_STATUSES.includes(status)) return;
  const supabase = await createClient();
  const { data } = await supabase.from("tasks").update({ status }).eq("organization_id", ws.organization.id).eq("id", taskId).select("project_id, parent_task_id");
  if (data?.[0]) refresh(data[0].project_id, data[0].parent_task_id ?? taskId);
}

export async function setTaskAssigneesAction(taskId: string, userIds: string[]): Promise<{ ok: boolean; message?: string }> {
  const ws = await requireWorkspace();
  const wanted = [...new Set(userIds.filter((id) => z.uuid().safeParse(id).success))];
  const supabase = await createClient();
  const { data: current } = await supabase.from("task_assignees").select("user_id").eq("task_id", taskId);
  const have = new Set((current ?? []).map((c) => c.user_id));
  const add = wanted.filter((id) => !have.has(id));
  const remove = [...have].filter((id) => !wanted.includes(id));
  if (remove.length) await supabase.from("task_assignees").delete().eq("task_id", taskId).in("user_id", remove);
  if (add.length) {
    const { error } = await supabase.from("task_assignees").insert(add.map((user_id) => ({ organization_id: ws.organization.id, task_id: taskId, user_id })));
    if (error) return { ok: false, message: friendlyDbError(error, "assignment") };
  }
  const { data: t } = await supabase.from("tasks").select("project_id").eq("id", taskId).maybeSingle();
  refresh(t?.project_id ?? null, taskId);
  return { ok: true };
}

export async function addCommentAction(taskId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const body = String(form.get("body") ?? "").trim();
  if (!body) return { errors: { body: ["Write something first."] } };
  if (body.length > 10000) return { errors: { body: ["Keep comments under 10,000 characters."] }, values: { body } };
  const supabase = await createClient();
  const { error } = await supabase.from("task_comments").insert({ organization_id: ws.organization.id, task_id: taskId, body, author_id: ws.user.id });
  if (error) return { message: friendlyDbError(error, "comment"), values: { body } };
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true, message: "Comment added." };
}

export async function deleteCommentAction(commentId: string, taskId: string) {
  await requireWorkspace();
  const supabase = await createClient();
  await supabase.from("task_comments").delete().eq("id", commentId);
  revalidatePath(`/tasks/${taskId}`);
}

export async function deleteTaskAction(taskId: string) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const { data: t } = await supabase.from("tasks").select("project_id, parent_task_id").eq("organization_id", ws.organization.id).eq("id", taskId).maybeSingle();
  if (!t) redirect("/tasks");
  const { data, error } = await supabase.from("tasks").delete().eq("organization_id", ws.organization.id).eq("id", taskId).select("id");
  if (error) throw new Error(friendlyDbError(error, "task"));
  if (!data?.length) redirect(`/tasks/${taskId}?error=delete`);
  refresh(t.project_id);
  redirect(t.parent_task_id ? `/tasks/${t.parent_task_id}` : t.project_id ? `/projects/${t.project_id}/board` : "/tasks");
}
