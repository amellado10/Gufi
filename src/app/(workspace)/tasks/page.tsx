import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, ListTodo, OctagonExclamationPoint } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/roles";
import { formatDay, initials, todayIn } from "@/lib/format";
import { DUE_GROUPS, dueGroup, PRIORITY, TASK_STATUS } from "@/features/tasks/model";
import { listTasksFor } from "@/features/tasks/queries";
import { NewInternalTask } from "@/features/tasks/task-widgets";
import { getRoster, memberLabel } from "@/features/workspace/roster";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Tasks" };

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const ws = await requireWorkspace();
  const params = await searchParams;
  const everyone = params.who === "everyone" && can(ws.role, "tasks:see-all");
  const [tasks, roster] = await Promise.all([listTasksFor(ws.organization.id, { userId: everyone ? null : ws.user.id }), getRoster(ws.organization.id)]);
  const people = new Map(roster.map((m) => [m.user_id, m]));
  const today = todayIn(ws.organization.timezone);
  const groups = DUE_GROUPS.map((g) => ({
    ...g,
    tasks: tasks.filter((t) => dueGroup(t.due_date, today) === g.key).sort((a, b) => PRIORITY[b.priority].rank - PRIORITY[a.priority].rank),
  })).filter((g) => g.tasks.length);
  const chip = "rounded-md px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-pink-100 aria-[current=page]:text-foreground";

  return (
    <>
      <PageHeader title="Tasks" description={everyone ? "Every open task in the workspace, by due date." : "Your open tasks across every project, by due date."} />
      {can(ws.role, "tasks:see-all") && (
        <nav aria-label="Whose tasks" className="mb-4 inline-flex gap-1 rounded-lg border border-border bg-card p-1">
          <Link href="/tasks" aria-current={!everyone ? "page" : undefined} className={chip}>
            My tasks
          </Link>
          <Link href="/tasks?who=everyone" aria-current={everyone ? "page" : undefined} className={chip}>
            Everyone
          </Link>
        </nav>
      )}
      <div className="mb-6">
        <NewInternalTask />
      </div>
      {groups.length === 0 ? (
        <Card>
          <EmptyState icon={CircleCheck} title={everyone ? "No open tasks" : "Nothing on your plate"}>
            Tasks assigned to you show up here. Add tasks from a project&apos;s board, or above for your own to-dos.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <Card key={g.key} title={`${g.label} · ${g.tasks.length}`} padded={false}>
              <ul className="divide-y divide-border">
                {g.tasks.map((t) => {
                  const s = TASK_STATUS[t.status];
                  return (
                    <li key={t.id}>
                      <Link href={`/tasks/${t.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-muted">
                        <s.icon aria-hidden className="size-4 shrink-0 text-brand" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">
                            {t.blocked && <OctagonExclamationPoint aria-label="Blocked" className="mr-1 inline size-3.5 text-status-critical" />}
                            {t.title}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">{t.project ? `${t.project.name} · ${t.project.client?.name ?? ""}` : "Internal"}</span>
                        </span>
                        <Badge tone="neutral">{s.label}</Badge>
                        {(t.priority === "high" || t.priority === "urgent") && <Badge tone={PRIORITY[t.priority].tone}>{PRIORITY[t.priority].label}</Badge>}
                        <span className={`tabular w-20 text-right text-[13px] ${g.key === "overdue" ? "font-semibold text-status-critical" : "text-muted-foreground"}`}>{t.due_date ? formatDay(t.due_date, today) : "—"}</span>
                        {everyone && (
                          <span className="flex w-16 justify-end -space-x-1.5">
                            {t.assignees.slice(0, 3).map((id) => (
                              <span key={id} title={people.get(id) ? memberLabel(people.get(id)!) : ""} className="flex size-6 items-center justify-center rounded-full border-2 border-card bg-pink-100 text-[10px] font-bold">
                                {people.get(id) ? initials(people.get(id)!.full_name, people.get(id)!.email) : "?"}
                              </span>
                            ))}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>
      )}
      <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
        <ListTodo aria-hidden className="size-3.5" /> Done tasks are hidden here; see them on each project&apos;s board.
      </p>
    </>
  );
}
