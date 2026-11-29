import "server-only";
import { dayIn } from "@/lib/format";

// Meeting invites in the sender's own Google Calendar. Only called from explicit actions
// (Send invite / Update / Cancel), never automatically. Google emails the guests.

const BASE = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export type InviteMeeting = { id: string; title: string; starts_at: string; ends_at: string; all_day: boolean; location: string | null; meeting_url: string | null };
export type InviteGuest = { email: string; name?: string | null };

export class GoogleInviteError extends Error {
  constructor(
    public kind: "reconnect" | "permission" | "gone" | "failed",
    public status = 0,
  ) {
    super(
      {
        reconnect: "Google asked you to connect again.",
        permission: "Your Google connection doesn't allow sending invites yet. Reconnect Google Calendar and allow editing events.",
        gone: "This invite no longer exists in Google Calendar (it was deleted there).",
        failed: "Google Calendar didn't accept the request. Try again in a minute.",
      }[kind],
    );
  }
}

// The Google event id is fixed from the meeting id (a UUID without dashes uses only 0-9a-f, which
// Google accepts), so retrying a send can never create a second event.
export const googleEventId = (meetingId: string) => meetingId.replace(/-/g, "").toLowerCase();

export function buildGoogleEvent(meeting: InviteMeeting, guests: InviteGuest[], timeZone: string, opts: { meet: boolean; message?: string | null; organizerEmail?: string | null }) {
  const organizer = opts.organizerEmail?.toLowerCase();
  const seen = new Set<string>();
  const attendees = guests
    .map((g) => ({ email: g.email.trim().toLowerCase(), displayName: g.name?.trim() || undefined }))
    .filter((g) => g.email && g.email !== organizer && !seen.has(g.email) && seen.add(g.email));
  const description = [opts.message?.trim() || null, meeting.meeting_url && !opts.meet ? `Video call: ${meeting.meeting_url}` : null].filter(Boolean).join("\n\n");
  return {
    id: googleEventId(meeting.id),
    summary: meeting.title,
    ...(meeting.location ? { location: meeting.location } : {}),
    ...(description ? { description } : {}),
    start: meeting.all_day ? { date: dayIn(meeting.starts_at, timeZone) } : { dateTime: new Date(meeting.starts_at).toISOString(), timeZone },
    // all-day meetings end at midnight after the last day = Google's exclusive end date
    end: meeting.all_day ? { date: dayIn(meeting.ends_at, timeZone) } : { dateTime: new Date(meeting.ends_at).toISOString(), timeZone },
    attendees,
    ...(opts.meet ? { conferenceData: { createRequest: { requestId: meeting.id, conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
  };
}

export type GoogleEventBody = ReturnType<typeof buildGoogleEvent>;
export type InviteState = { id: string; meetLink: string | null; htmlLink: string | null; guests: { email: string; response: string }[] };

async function call(token: string, method: string, url: string, body?: unknown): Promise<Response> {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (res.ok || res.status === 409) return res;
  if (res.status === 401) throw new GoogleInviteError("reconnect", 401);
  if (res.status === 404 || res.status === 410) throw new GoogleInviteError("gone", res.status);
  if (res.status === 403) {
    const text = await res.text().catch(() => "");
    throw new GoogleInviteError(/insufficient|scope/i.test(text) ? "permission" : "failed", 403);
  }
  throw new GoogleInviteError("failed", res.status);
}

type RawEvent = { id: string; hangoutLink?: string; htmlLink?: string; attendees?: { email?: string; responseStatus?: string; organizer?: boolean }[] };
const toState = (e: RawEvent): InviteState => ({
  id: e.id,
  meetLink: e.hangoutLink && /^https:\/\/meet\.google\.com\//.test(e.hangoutLink) ? e.hangoutLink : null,
  htmlLink: e.htmlLink && /^https:\/\/(www\.)?google\.com\//.test(e.htmlLink) ? e.htmlLink : null,
  guests: (e.attendees ?? []).filter((a) => a.email && !a.organizer).map((a) => ({ email: a.email!.toLowerCase(), response: a.responseStatus ?? "needsAction" })),
});

const FIELDS = "id,status,hangoutLink,htmlLink,attendees(email,responseStatus,organizer)";

export async function getInvite(token: string, googleId: string): Promise<InviteState> {
  const res = await call(token, "GET", `${BASE}/${encodeURIComponent(googleId)}?fields=${encodeURIComponent(FIELDS)}`);
  const e = (await res.json()) as RawEvent & { status?: string };
  if (e.status === "cancelled") throw new GoogleInviteError("gone", 410);
  return toState(e);
}

export async function createInvite(token: string, body: GoogleEventBody): Promise<InviteState> {
  const res = await call(token, "POST", `${BASE}?sendUpdates=all&conferenceDataVersion=1`, body);
  if (res.status === 409) return getInvite(token, body.id); // already created by an earlier click
  return toState((await res.json()) as RawEvent);
}

export async function updateInvite(token: string, googleId: string, body: Partial<GoogleEventBody>, notify: boolean): Promise<InviteState> {
  const { id: _id, ...patch } = body;
  void _id;
  const res = await call(token, "PATCH", `${BASE}/${encodeURIComponent(googleId)}?sendUpdates=${notify ? "all" : "none"}&conferenceDataVersion=1`, patch);
  return toState((await res.json()) as RawEvent);
}

export async function cancelInvite(token: string, googleId: string): Promise<void> {
  try {
    await call(token, "DELETE", `${BASE}/${encodeURIComponent(googleId)}?sendUpdates=all`);
  } catch (e) {
    if (e instanceof GoogleInviteError && e.kind === "gone") return; // already gone
    throw e;
  }
}
