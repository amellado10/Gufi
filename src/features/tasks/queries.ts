import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";
import type { TaskPriority, TaskStatus } from "./model";

export type TaskCard = {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  position: number;
  blocked: boolean;
  project_id: string | null;
  assignees: string[];
  subtasks: { total: number; done: number };
  comments: number;
  project?: { id: string; name: string; client: { name: string } | null } | null;
};

const CARD_COLUMNS = "id, title, status, priority, due_date, position, blocked, project_id, parent_task_id";

// Adds assignees, subtask progress and comment counts to a list of tasks (all read through RLS).
async function decorate(rows: (Pick<Tables<"tasks">, "id" | "title" | "status" | "priority" | "due_date" | "position" | "blocked" | "project_id" | "parent_task_id"> & { project?: TaskCard["project"] })[]) {
  const supabase = await createClient();
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [] as TaskCard[];
  const [{ data: assignees }, { data: subtasks }, { data: comments }] = await Promise.all([
    supabase.from("task_assignees").select("task_id, user_id").in("task_id", ids),
    supabase.from("tasks").select("parent_task_id, status").in("parent_task_id", ids),
    supabase.from("task_comments").select("task_id").in("task_id", ids),
  ]);
  return rows.map((r) => {
    const subs = (subtasks ?? []).filter((s) => s.parent_task_id === r.id);
    return {
      ...r,
      assignees: (assignees ?? []).filter((a) => a.task_id === r.id).map((a) => a.user_id),
      subtasks: { total: subs.length, done: subs.filter((s) => s.status === "done").length },
      comments: (comments ?? []).filter((c) => c.task_id === r.id).length,
    };
  });
}

export async function listProjectTasks(organizationId: string, projectId: string): Promise<TaskCard[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select(CARD_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("project_id", projectId)
    .is("parent_task_id", null)
    .order("position");
  if (error) throw new Error(`Could not load tasks: ${error.message}`);
  return decorate(data ?? []);
}

// Open tasks assigned to a person (or everyone's, for admins/PMs), plus internal tasks they created.
export async function listTasksFor(organizationId: string, opts: { userId: string | null; includeDone?: boolean }): Promise<TaskCard[]> {
  const supabase = await createClient();
  let ids: string[] | null = null;
  if (opts.userId) {
    const [{ data: mine }, { data: created }] = await Promise.all([
      supabase.from("task_assignees").select("task_id").eq("organization_id", organizationId).eq("user_id", opts.userId),
      supabase.from("tasks").select("id").eq("organization_id", organizationId).eq("created_by", opts.userId).is("project_id", null),
    ]);
    ids = [...new Set([...(mine ?? []).map((m) => m.task_id), ...(created ?? []).map((c) => c.id)])];
    if (ids.length === 0) return [];
  }
  let q = supabase.from("tasks").select(`${CARD_COLUMNS}, project:projects(id, name, client:clients(name))`).eq("organization_id", organizationId);
  if (ids) q = q.in("id", ids);
  if (!opts.includeDone) q = q.neq("status", "done");
  const { data, error } = await q.order("due_date", { ascending: true, nullsFirst: false }).limit(500);
  if (error) throw new Error(`Could not load tasks: ${error.message}`);
  return decorate((data ?? []) as unknown as Parameters<typeof decorate>[0]);
}

export async function getTask(organizationId: string, id: string) {
  const supabase = await createClient();
  const { data: task, error } = await supabase
    .from("tasks")
    .select("*, project:projects(id, name, client:clients(id, name))")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the task: ${error.message}`);
  if (!task) return null;
  const [{ data: assignees }, { data: subtasks }, { data: comments }, { data: events }, { data: parent }] = await Promise.all([
    supabase.from("task_assignees").select("user_id").eq("task_id", id),
    supabase.from("tasks").select("id, title, status, due_date").eq("parent_task_id", id).order("position"),
    supabase.from("task_comments").select("id, author_id, body, created_at, edited_at").eq("task_id", id).order("created_at"),
    supabase.from("task_events").select("id, actor_id, kind, detail, created_at").eq("task_id", id).order("id", { ascending: false }).limit(50),
    task.parent_task_id ? supabase.from("tasks").select("id, title").eq("id", task.parent_task_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return {
    task: task as Tables<"tasks"> & { project: { id: string; name: string; client: { id: string; name: string } | null } | null },
    assignees: (assignees ?? []).map((a) => a.user_id),
    subtasks: subtasks ?? [],
    comments: comments ?? [],
    events: events ?? [],
    parent: parent as { id: string; title: string } | null,
  };
}
