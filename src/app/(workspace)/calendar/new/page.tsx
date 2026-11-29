import type { Metadata } from "next";
import { requireWorkspace } from "@/lib/auth";
import { todayIn } from "@/lib/format";
import { createEventAction } from "@/features/calendar/actions";
import { EventForm } from "@/features/calendar/event-form";
import { eventFormOptions, newInviteOptions } from "@/features/calendar/queries";
import { getRoster, memberLabel } from "@/features/workspace/roster";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "New meeting" };

export default async function NewEventPage({ searchParams }: PageProps<"/calendar/new">) {
  const ws = await requireWorkspace();
  const params = await searchParams;
  const [options, roster, invite] = await Promise.all([eventFormOptions(ws.organization.id), getRoster(ws.organization.id), newInviteOptions(ws)]);
  const pick = (v: unknown, list: { value: string }[]) => (typeof v === "string" && list.some((o) => o.value === v) ? v : "");
  const date = typeof params.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : todayIn(ws.organization.timezone);
  const back = typeof params.date === "string" ? `/calendar?month=${date.slice(0, 7)}` : "/calendar";

  return (
    <>
      <PageHeader back={{ href: back, label: "Calendar" }} title="New meeting" />
      <Card className="max-w-3xl">
        <EventForm
          action={createEventAction}
          defaults={{ date, start_time: "10:00", end_time: "11:00", client_id: pick(params.client, options.clients), project_id: pick(params.project, options.projects) }}
          clients={options.clients}
          projects={options.projects}
          people={roster.filter((m) => m.user_id !== ws.user.id).map((m) => ({ value: m.user_id, label: memberLabel(m) }))}
          timeZone={ws.organization.timezone}
          cancelHref={back}
          submitLabel="Add meeting"
          newInvite={{ ...invite, peopleEmails: Object.fromEntries(roster.map((m) => [m.user_id, m.email])) }}
        />
      </Card>
    </>
  );
}
