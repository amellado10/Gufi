import "server-only";
import { GoogleCalendarAccessError, normalizeGoogleEvent, type GoogleEvent } from "@/integrations/google/calendar";
import { GoogleReconnectNeeded } from "@/integrations/google/oauth";
import type { CalendarItem } from "./model";

// Team calendars: read each one through the Google connection of the admin who added it.
// One token refresh per connection; each calendar succeeds or fails on its own.

export type TeamSource = { id: string; calendar_id: string; label: string; connection_user_id: string; connection_status: string; token_ciphertext: string | null };
export type TeamCalendarStatus = { id: string; calendarId: string; label: string; state: "ok" | "no_access" | "reconnect" | "error"; events: number };

export async function readTeamCalendars(
  sources: TeamSource[],
  deps: {
    accessToken: (ciphertext: string) => Promise<string>;
    listEvents: (accessToken: string, calendarId: string) => Promise<GoogleEvent[]>;
    timeZone: string;
    viewerEmail: string;
  },
): Promise<{ items: CalendarItem[]; statuses: TeamCalendarStatus[] }> {
  const byConnection = new Map<string, TeamSource[]>();
  for (const s of sources) byConnection.set(s.connection_user_id, [...(byConnection.get(s.connection_user_id) ?? []), s]);

  const results = await Promise.all(
    [...byConnection.values()].map(async (group) => {
      const status = (s: TeamSource, state: TeamCalendarStatus["state"], events = 0): TeamCalendarStatus => ({ id: s.id, calendarId: s.calendar_id, label: s.label, state, events });
      const first = group[0];
      if (first.connection_status !== "connected" || !first.token_ciphertext) return { items: [], statuses: group.map((s) => status(s, "reconnect")) };
      let token: string;
      try {
        token = await deps.accessToken(first.token_ciphertext);
      } catch (e) {
        return { items: [], statuses: group.map((s) => status(s, e instanceof GoogleReconnectNeeded ? "reconnect" : "error")) };
      }
      const perCalendar = await Promise.all(
        group.map(async (s) => {
          try {
            const events = await deps.listEvents(token, s.calendar_id);
            const items = events
              .map((e) => normalizeGoogleEvent(e, deps.timeZone, { label: s.label, calendarId: s.calendar_id }))
              .filter((x): x is CalendarItem => x !== null)
              .map((x) => ({ ...x, mine: s.calendar_id === deps.viewerEmail.toLowerCase() }));
            return { items, status: status(s, "ok", items.length) };
          } catch (e) {
            return { items: [] as CalendarItem[], status: status(s, e instanceof GoogleCalendarAccessError ? "no_access" : "error") };
          }
        }),
      );
      return { items: perCalendar.flatMap((r) => r.items), statuses: perCalendar.map((r) => r.status) };
    }),
  );
  return { items: results.flatMap((r) => r.items), statuses: results.flatMap((r) => r.statuses).sort((a, b) => a.label.localeCompare(b.label)) };
}
