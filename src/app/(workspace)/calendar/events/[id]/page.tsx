import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, Lock, MapPin, Trash, Users, Video } from "lucide-react";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { dayIn, formatMoment, formatTime, longDay, utcToZonedInput } from "@/lib/format";
import { deleteEventAction, updateEventAction } from "@/features/calendar/actions";
import { EventForm } from "@/features/calendar/event-form";
import { eventFormOptions, getEvent, getInviteContext } from "@/features/calendar/queries";
import { InviteCard } from "@/features/calendar/invite-card";
import { getRoster, memberLabel } from "@/features/workspace/roster";
import { buttonClass } from "@/components/ui/button-styles";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Meeting" };

export default async function EventPage({ params, searchParams }: PageProps<"/calendar/events/[id]">) {
  const ws = await requireWorkspace();
  const { id } = await params;
  const { error, invite } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const [found, roster, options] = await Promise.all([getEvent(ws.organization.id, id), getRoster(ws.organization.id), eventFormOptions(ws.organization.id)]);
  if (!found) notFound();
  const { event, attendees } = found;
  const tz = ws.organization.timezone;
  const people = new Map(roster.map((m) => [m.user_id, memberLabel(m)]));
  const canEdit = event.created_by === ws.user.id || ws.role === "admin";
  const ctx = await getInviteContext(ws, event);
  const isSender = Boolean(event.google_event_id) && event.google_owner_id === ws.user.id;
  const senderName = event.google_owner_id ? (people.get(event.google_owner_id) ?? "a former member") : "";
  const teammates = roster.filter((m) => attendees.includes(m.user_id) && m.email).map((m) => ({ email: m.email, name: memberLabel(m) }));

  const firstDay = dayIn(event.starts_at, tz);
  const lastDay = dayIn(new Date(Math.max(Date.parse(event.starts_at), Date.parse(event.ends_at) - 60_000)).toISOString(), tz);
  const when = event.all_day
    ? firstDay === lastDay
      ? `${longDay(firstDay)} · all day`
      : `${longDay(firstDay)} – ${longDay(lastDay)} · all day`
    : `${longDay(firstDay)} · ${formatTime(event.starts_at, tz)} – ${formatTime(event.ends_at, tz)}`;
  const startLocal = utcToZonedInput(event.starts_at, tz);
  const endLocal = utcToZonedInput(event.ends_at, tz);

  return (
    <>
      <PageHeader
        back={{ href: `/calendar?month=${firstDay.slice(0, 7)}`, label: "Calendar" }}
        eyebrow={event.is_private ? "Private meeting" : "Meeting"}
        title={event.title}
        actions={
          canEdit && (
            <form action={deleteEventAction.bind(null, event.id)} className="flex flex-wrap items-center gap-3">
              {isSender && (
                <label className="flex items-center gap-1.5 text-[13px]">
                  <input type="checkbox" name="cancel_google" defaultChecked />
                  Also cancel the Google invite (guests are notified)
                </label>
              )}
              <button type="submit" className={buttonClass("danger", "sm")}>
                <Trash aria-hidden className="size-3.5" />
                Delete
              </button>
            </form>
          )
        }
      />
      {error === "delete" && (
        <p role="alert" className="mb-4 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical">
          Only the person who added this meeting (or an admin) can delete it.
        </p>
      )}
      {invite === "sent" || invite === "meet" ? (
        <p role="status" className="mb-4 rounded-md border border-status-good/20 bg-status-good/8 px-3 py-2 text-sm text-status-good">
          {invite === "sent" ? "Meeting added and the Google invite was sent. Google emailed the guests." : "Meeting added with a Google Meet link in your calendar."}
        </p>
      ) : invite === "failed" || invite === "reconnect" ? (
        <p role="alert" className="mb-4 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical">
          The meeting was saved, but the Google invite wasn&apos;t sent
          {invite === "reconnect" ? ": reconnect Google Calendar (and allow editing events) first." : "."} You can send it from the Invite guests card below.
        </p>
      ) : null}
      {error === "google" && (
        <p role="alert" className="mb-4 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical">
          Couldn&apos;t cancel the Google invite, so the meeting wasn&apos;t deleted. Reconnect Google Calendar and try again, or untick &quot;Also cancel the Google invite&quot;.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] [&>*]:min-w-0">
        <div className="order-2 space-y-6 lg:order-1">
          <InviteCard event={event} ctx={ctx} canEdit={canEdit} isSender={isSender} senderName={senderName} teammates={teammates} timeZone={tz} />
          {canEdit ? (
            <Card title="Edit meeting">
              <EventForm
                action={updateEventAction.bind(null, event.id)}
                defaults={{
                  title: event.title,
                  date: firstDay,
                  all_day: event.all_day,
                  start_time: startLocal.slice(11),
                  end_time: endLocal.slice(11),
                  end_date: event.all_day && lastDay !== firstDay ? lastDay : "",
                  location: event.location,
                  meeting_url: event.meeting_url,
                  notes: event.notes,
                  client_id: event.client_id,
                  project_id: event.project_id,
                  is_private: event.is_private,
                  attendees: attendees.filter((a) => a !== ws.user.id),
                }}
                clients={options.clients}
                projects={options.projects}
                people={roster.filter((m) => m.user_id !== ws.user.id).map((m) => ({ value: m.user_id, label: memberLabel(m) }))}
                timeZone={tz}
                cancelHref={`/calendar?month=${firstDay.slice(0, 7)}`}
                submitLabel="Save meeting"
                invite={event.google_event_id ? { sender: isSender, senderName } : null}
              />
            </Card>
          ) : (
            event.notes && (
              <Card title="Notes">
                <p className="text-sm whitespace-pre-wrap">{event.notes}</p>
              </Card>
            )
          )}
        </div>
        <Card title="Details" className="order-1 h-fit lg:order-2">
          <dl className="space-y-3 text-sm">
            <div className="flex gap-2">
              <dt>
                <Clock aria-label="When" className="mt-0.5 size-4 text-brand" />
              </dt>
              <dd>{when}</dd>
            </div>
            {event.location && (
              <div className="flex gap-2">
                <dt>
                  <MapPin aria-label="Where" className="mt-0.5 size-4 text-brand" />
                </dt>
                <dd>{event.location}</dd>
              </div>
            )}
            {event.meeting_url && (
              <div className="flex gap-2">
                <dt>
                  <Video aria-label="Video call" className="mt-0.5 size-4 text-brand" />
                </dt>
                <dd className="min-w-0">
                  <a href={event.meeting_url} target="_blank" rel="noopener noreferrer" className="break-all text-link hover:underline">
                    {event.meeting_url}
                  </a>
                </dd>
              </div>
            )}
            <div className="flex gap-2">
              <dt>
                <Users aria-label="Who" className="mt-0.5 size-4 text-brand" />
              </dt>
              <dd>
                Added by {event.created_by ? (people.get(event.created_by) ?? "a former member") : "a former member"}
                {attendees.length > 0 && <> · with {attendees.map((a) => people.get(a) ?? "someone").join(", ")}</>}
              </dd>
            </div>
            {event.is_private && (
              <div className="flex gap-2">
                <dt>
                  <Lock aria-label="Visibility" className="mt-0.5 size-4 text-brand" />
                </dt>
                <dd>Private: only the people invited and admins can see it.</dd>
              </div>
            )}
          </dl>
          <div className="mt-3 space-y-3 text-sm">
            {(event.client || event.project) && (
              <div className="border-t border-border pt-3">
                {event.client && (
                  <p>
                    Client:{" "}
                    <Link href={`/clients/${event.client.id}`} className="text-link hover:underline">
                      {event.client.name}
                    </Link>
                  </p>
                )}
                {event.project && (
                  <p>
                    Project:{" "}
                    <Link href={`/projects/${event.project.id}`} className="text-link hover:underline">
                      {event.project.name}
                    </Link>
                  </p>
                )}
              </div>
            )}
            <p className="border-t border-border pt-3 text-xs text-muted-foreground">Last changed {formatMoment(event.updated_at, tz)}</p>
          </div>
        </Card>
      </div>
    </>
  );
}
