import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Trash } from "lucide-react";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/roles";
import { formatMoment } from "@/lib/format";
import { deleteCommentAction, deleteTaskAction } from "@/features/tasks/actions";
import { PRIORITY, TASK_STATUS, type TaskPriority, type TaskStatus } from "@/features/tasks/model";
import { getTask } from "@/features/tasks/queries";
import { TaskForm } from "@/features/tasks/task-form";
import { AssigneePicker, CommentForm, Subtasks } from "@/features/tasks/task-widgets";
import { getRoster, memberLabel } from "@/features/workspace/roster";
import { buttonClass } from "@/components/ui/button-styles";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Task" };

function describe(kind: string, detail: Record<string, unknown> | null, name: (id: string) => string) {
  const d = detail ?? {};
  switch (kind) {
    case "created":
      return "created the task";
    case "status":
      return `moved it from ${TASK_STATUS[d.from as TaskStatus]?.label ?? d.from} to ${TASK_STATUS[d.to as TaskStatus]?.label ?? d.to}`;
    case "assigned":
      return `assigned ${name(String(d.user_id))}`;
    case "unassigned":
      return `unassigned ${name(String(d.user_id))}`;
    case "due_date":
      return d.to ? `set the due date to ${d.to}` : "removed the due date";
    case "priority":
      return `changed priority to ${PRIORITY[d.to as TaskPriority]?.label ?? d.to}`;
    case "blocked":
      return `marked it blocked${d.reason ? `: ${d.reason}` : ""}`;
    case "unblocked":
      return "unblocked it";
    case "title":
      return "renamed it";
    default:
      return kind;
  }
}

export default async function TaskPage({ params }: PageProps<"/tasks/[id]">) {
  const ws = await requireWorkspace();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [t, roster] = await Promise.all([getTask(ws.organization.id, id), getRoster(ws.organization.id)]);
  if (!t) notFound();
  const { task } = t;
  const people = new Map(roster.map((m) => [m.user_id, memberLabel(m)]));
  const name = (uid: string | null) => (uid ? (people.get(uid) ?? "Someone") : "System");
  const tz = ws.organization.timezone;
  const canDelete = can(ws.role, "tasks:see-all") || task.created_by === ws.user.id;
  const back = t.parent
    ? { href: `/tasks/${t.parent.id}`, label: t.parent.title }
    : task.project
      ? { href: `/projects/${task.project.id}/board`, label: `${task.project.name} board` }
      : { href: "/tasks", label: "Tasks" };

  return (
    <>
      <PageHeader back={back} eyebrow={task.project ? `${task.project.client?.name ?? ""} · ${task.project.name}` : "Internal task"} title={task.title} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card title="Details">
            <TaskForm
              taskId={id}
              defaults={{
                title: task.title,
                status: task.status,
                priority: task.priority,
                due_date: task.due_date ?? "",
                estimate_hours: task.estimate_minutes ? String(Math.round((task.estimate_minutes / 60) * 100) / 100) : "",
                description: task.description ?? "",
                blocked: String(task.blocked),
                blocked_reason: task.blocked_reason ?? "",
              }}
            />
          </Card>
          {!task.parent_task_id && (
            <Card title="Subtasks">
              <Subtasks taskId={id} items={t.subtasks} />
            </Card>
          )}
          <Card title="Comments" padded={false}>
            {t.comments.length > 0 && (
              <ol className="divide-y divide-border">
                {t.comments.map((c) => (
                  <li key={c.id} className="flex gap-3 px-5 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">{name(c.author_id)}</span> · {formatMoment(c.created_at, tz)}
                      </p>
                      <p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p>
                    </div>
                    {(c.author_id === ws.user.id || ws.role === "admin") && (
                      <form action={deleteCommentAction.bind(null, c.id, id)}>
                        <button type="submit" aria-label="Delete comment" className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-status-critical">
                          <Trash aria-hidden className="size-3.5" />
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ol>
            )}
            <div className={`p-5 ${t.comments.length ? "border-t border-border" : ""}`}>
              <CommentForm taskId={id} />
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Assignees">
            <AssigneePicker taskId={id} people={roster.map((m) => ({ id: m.user_id, name: memberLabel(m) }))} selected={t.assignees} />
          </Card>
          <Card title="History" padded={false}>
            <ol className="divide-y divide-border text-[13px]">
              {t.events.map((e) => (
                <li key={e.id} className="px-5 py-2.5">
                  <span className="font-semibold">{name(e.actor_id)}</span> {describe(e.kind, e.detail as Record<string, unknown> | null, (uid) => name(uid))}
                  <span className="block text-xs text-muted-foreground">{formatMoment(e.created_at, tz)}</span>
                </li>
              ))}
            </ol>
          </Card>
          {task.project && (
            <Link href={`/projects/${task.project.id}`} className="block text-sm font-medium text-link hover:underline">
              Open the project
            </Link>
          )}
          {canDelete && (
            <form action={deleteTaskAction.bind(null, id)}>
              <button type="submit" className={buttonClass("danger", "sm")}>
                Delete task
              </button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
