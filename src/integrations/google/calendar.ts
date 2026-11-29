import "server-only";
import { addDays, dayIn, formatTime } from "@/lib/format";
import type { CalendarItem } from "@/features/calendar/model";

// Read-only: lists events of a Google calendar the connected person can see (their own primary
// calendar, or a teammate's they have access to). Event text is untrusted data: it's only
// displayed, never interpreted.

export type GoogleEvent = {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  visibility?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
};

const FIELDS = "items(id,status,summary,location,htmlLink,visibility,start,end,attendees(self,responseStatus)),nextPageToken";

export const eventsUrl = (calendarId: string) => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

export class GoogleCalendarAccessError extends Error {
  constructor(public status: number) {
    super(status === 404 ? "Calendar not found." : "No access to this calendar.");
  }
}

export async function listGoogleEvents(
  accessToken: string,
  range: { timeMin: string; timeMax: string; timeZone: string },
  calendarId = "primary",
): Promise<GoogleEvent[]> {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 4; page++) {
    const url = new URL(eventsUrl(calendarId));
    url.search = new URLSearchParams({
      singleEvents: "true", // expands recurring events
      orderBy: "startTime",
      timeMin: range.timeMin,
      timeMax: range.timeMax,
      timeZone: range.timeZone,
      maxResults: "250",
      fields: FIELDS,
      ...(pageToken ? { pageToken } : {}),
    }).toString();
    const res = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (res.status === 403 || res.status === 404) throw new GoogleCalendarAccessError(res.status);
    if (!res.ok) throw new Error(`Google Calendar answered ${res.status}.`);
    const body = (await res.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
    events.push(...(body.items ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) break;
  }
  return events;
}

// Can this connection read the events of `calendarId`? (One tiny request.)
export async function checkCalendarAccess(accessToken: string, calendarId: string): Promise<"ok" | "forbidden" | "not_found"> {
  const url = new URL(eventsUrl(calendarId));
  url.search = new URLSearchParams({ maxResults: "1", fields: "items(id)" }).toString();
  const res = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (res.ok) return "ok";
  if (res.status === 404) return "not_found";
  if (res.status === 403 || res.status === 401) return "forbidden";
  throw new Error(`Google Calendar answered ${res.status}.`);
}

const safeLink = (href: string | undefined) => (href && /^https:\/\/(www\.)?google\.com\//.test(href) ? href : null);

// `team`: a teammate's calendar shown to the whole workspace — its private/confidential events
// are never shown, and titles carry the person's label.
export function normalizeGoogleEvent(e: GoogleEvent, timeZone: string, team?: { label: string; calendarId: string }): CalendarItem | null {
  if (!e.id || e.status === "cancelled") return null;
  if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null;
  if (team && (e.visibility === "private" || e.visibility === "confidential")) return null;
  const title = e.summary?.trim().slice(0, 200) || (team ? "Busy" : "(No title)");
  const base = team
    ? {
        id: `team:${team.calendarId}:${e.id}`,
        source: "team" as const,
        kindLabel: team.label,
        title: `${team.label} · ${title}`,
        subtitle: e.location?.slice(0, 200) ?? null,
        href: null,
        external: false,
        mine: false,
      }
    : {
        id: `google:${e.id}`,
        source: "google" as const,
        kindLabel: "Google",
        title,
        subtitle: e.location?.slice(0, 200) ?? null,
        href: safeLink(e.htmlLink),
        external: true,
        mine: true,
      };
  if (e.start?.date) {
    // All-day: Google's end date is exclusive.
    const endExclusive = e.end?.date ?? addDays(e.start.date, 1);
    return { ...base, day: e.start.date, endDay: addDays(endExclusive, -1), startsAt: null, time: null };
  }
  if (e.start?.dateTime) {
    const start = e.start.dateTime;
    const end = e.end?.dateTime ?? start;
    // An event ending exactly at midnight belongs to the day before.
    const lastMoment = new Date(Math.max(Date.parse(start), Date.parse(end) - 60_000)).toISOString();
    return {
      ...base,
      day: dayIn(start, timeZone),
      endDay: dayIn(lastMoment, timeZone),
      startsAt: new Date(start).toISOString(),
      time: `${formatTime(start, timeZone)} – ${formatTime(end, timeZone)}`,
    };
  }
  return null;
}
