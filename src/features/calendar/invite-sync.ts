import "server-only";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/integrations/google/crypto";
import { accessTokenFrom, GoogleReconnectNeeded } from "@/integrations/google/oauth";
import { buildGoogleEvent, GoogleInviteError, updateInvite, type InviteGuest } from "@/integrations/google/invites";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// The signed-in person's own Google access, if it may write events.
export async function ownWriteToken(supabase: Supabase, userId: string): Promise<{ token: string; email: string | null } | { error: string }> {
  const [{ data: connection }, { data: ciphertext }] = await Promise.all([
    supabase.from("calendar_connections").select("status, google_email, can_write").eq("user_id", userId).maybeSingle(),
    supabase.rpc("calendar_token"),
  ]);
  if (!connection || !ciphertext) return { error: "Connect your Google Calendar first (Calendar page)." };
  if (connection.status !== "connected") return { error: "Reconnect your Google Calendar first (Calendar page)." };
  if (!connection.can_write) return { error: "Reconnect Google Calendar and allow editing events to send invites." };
  try {
    return { token: await accessTokenFrom(decryptSecret(ciphertext)), email: connection.google_email };
  } catch (e) {
    if (e instanceof GoogleReconnectNeeded) {
      await supabase.rpc("set_calendar_status", { p_status: "needs_reconnect", p_error: "Google asked to connect again." });
      return { error: "Google asked you to connect again. Reconnect on the Calendar page." };
    }
    return { error: "Couldn't reach Google. Try again in a minute." };
  }
}

// Everyone on the invite: stored guests (clients, other emails) + invited teammates.
export async function inviteGuests(supabase: Supabase, eventId: string): Promise<InviteGuest[]> {
  const [{ data: guests }, { data: attendees }] = await Promise.all([
    supabase.from("event_guests").select("email, name").eq("event_id", eventId),
    supabase.from("event_attendees").select("user_id").eq("event_id", eventId),
  ]);
  const ids = (attendees ?? []).map((a) => a.user_id);
  const { data: people } = ids.length ? await supabase.from("profiles").select("email, full_name").in("id", ids) : { data: [] };
  return [...(guests ?? []).map((g) => ({ email: g.email, name: g.name })), ...(people ?? []).filter((p) => p.email).map((p) => ({ email: p.email, name: p.full_name }))];
}

export function inviteErrorMessage(e: unknown): string {
  if (e instanceof GoogleInviteError) return e.message;
  return "Google Calendar didn't respond. Try again in a minute.";
}

// Push the meeting's current time, title, place and guests to its Google invite (sender only).
// Returns null when done, or a message saying why the invite wasn't updated.
export async function syncInviteToGoogle(supabase: Supabase, userId: string, eventId: string, timeZone: string, notify: boolean): Promise<string | null> {
  const { data: event } = await supabase.from("events").select("id, title, starts_at, ends_at, all_day, location, meeting_url, google_event_id, google_owner_id").eq("id", eventId).maybeSingle();
  if (!event?.google_event_id) return null;
  if (event.google_owner_id !== userId) return "Saved in Güfi OS. Only the person who sent the invite can update it in Google.";
  const auth = await ownWriteToken(supabase, userId);
  if ("error" in auth) return `Saved in Güfi OS, but the Google invite wasn't updated: ${auth.error}`;
  const body = buildGoogleEvent(event, await inviteGuests(supabase, eventId), timeZone, { meet: false, organizerEmail: auth.email });
  try {
    await updateInvite(auth.token, event.google_event_id, { summary: body.summary, location: body.location ?? "", start: body.start, end: body.end, attendees: body.attendees }, notify);
    return null;
  } catch (e) {
    return `Saved in Güfi OS, but the Google invite wasn't updated: ${inviteErrorMessage(e)}`;
  }
}
