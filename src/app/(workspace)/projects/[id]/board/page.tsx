import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { initials, todayIn } from "@/lib/format";
import { getProjectDetail } from "@/features/projects/queries";
import { TaskBoard } from "@/features/tasks/board";
import { listProjectTasks } from "@/features/tasks/queries";
import { getRoster, memberLabel } from "@/features/workspace/roster";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Board" };

export default async function ProjectBoardPage({ params }: PageProps<"/projects/[id]/board">) {
  const ws = await requireWorkspace();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [project, tasks, roster] = await Promise.all([getProjectDetail(ws.organization.id, id), listProjectTasks(ws.organization.id, id), getRoster(ws.organization.id)]);
  if (!project) notFound();
  const people = Object.fromEntries(roster.map((m) => [m.user_id, { initials: initials(m.full_name, m.email), name: memberLabel(m) }]));
  return (
    <>
      <PageHeader
        back={{ href: `/projects/${id}`, label: project.name }}
        eyebrow={project.client?.name}
        title="Board"
        description="Drag cards by their handle to reorder or move them. Open a card for details, subtasks and comments."
      />
      <TaskBoard projectId={id} tasks={tasks} people={people} today={todayIn(ws.organization.timezone)} />
    </>
  );
}
