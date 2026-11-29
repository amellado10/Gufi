import { CalendarRange, TriangleExclamationPoint } from "lucide-react";
import { removeTeamCalendarAction } from "./actions";
import { AddTeamCalendarForm } from "./team-calendar-form";
import type { TeamCalendarStatus } from "./team";

const STATE_TEXT: Record<TeamCalendarStatus["state"], string> = {
  ok: "",
  no_access: "No access: ask them to share their calendar with the person who added it.",
  reconnect: "The Google connection used for it needs to reconnect.",
  error: "Couldn't load it right now.",
};

export function TeamCalendarsCard({
  statuses,
  loaded,
  isAdmin,
  canAdd,
  googleReady,
}: {
  statuses: TeamCalendarStatus[];
  loaded: boolean;
  isAdmin: boolean;
  canAdd: boolean; // admin with a connected Google account
  googleReady: boolean;
}) {
  if (!statuses.length && !isAdmin) return null;
  return (
    <section aria-labelledby="team-cal-title" className="rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CalendarRange aria-hidden className="size-4 shrink-0 text-brand" />
        <h2 id="team-cal-title" className="font-semibold">
          Team calendars
        </h2>
        <p className="text-muted-foreground">Shown to everyone in this workspace. Private Google events stay hidden. Read-only.</p>
      </div>

      {statuses.length > 0 && (
        <ul className="mt-3 divide-y divide-border rounded-md border border-border">
          {statuses.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="font-semibold">{s.label}</span>
              <span className="text-muted-foreground">{s.calendarId}</span>
              {s.state !== "ok" ? (
                <span role="status" className="inline-flex items-center gap-1 text-status-warning">
                  <TriangleExclamationPoint aria-hidden className="size-3.5" />
                  {STATE_TEXT[s.state]}
                </span>
              ) : (
                loaded && <span className="text-muted-foreground">· {s.events} event{s.events === 1 ? "" : "s"} this view</span>
              )}
              {isAdmin && (
                <form action={removeTeamCalendarAction.bind(null, s.id)} className="ml-auto">
                  <button type="submit" className="rounded px-2 py-1 text-[13px] font-medium text-muted-foreground hover:bg-accent hover:text-status-critical">
                    Remove<span className="sr-only"> {s.label}&apos;s calendar</span>
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <div className="mt-3">
          {!googleReady ? (
            <p className="text-muted-foreground">Google Calendar isn&apos;t set up yet.</p>
          ) : canAdd ? (
            <AddTeamCalendarForm />
          ) : (
            <p className="text-muted-foreground">Connect your own Google Calendar above to add teammates&apos; calendars (e.g. daniel@gufi.io) that you can see in Google.</p>
          )}
        </div>
      )}
    </section>
  );
}
