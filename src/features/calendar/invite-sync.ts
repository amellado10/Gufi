import "server-only";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/integrations/google/crypto";
import { accessTokenFrom, GoogleReconnectNeeded } from "@/integrations/google/oauth";
import { buildGoogleEvent, createInvite, GoogleInviteError, updateInvite, type InviteGuest } from "@/integrations/google/invites";
import { MAX_GUESTS, parseEmails } from "./schema";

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

// Guests chosen in a form: client contacts (by id, must have an email) + typed emails.
export async function chosenGuests(supabase: Supabase, orgId: string, contactIdsRaw: string[], extraText: string) {
  const contactIds = [...new Set(contactIdsRaw)].filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, MAX_GUESTS);
  const { data: contacts } = contactIds.length
    ? await supabase.from("contacts").select("id, full_name, email").eq("organization_id", orgId).in("id", contactIds)
    : { data: [] };
  const extra = parseEmails(extraText);
  const guests = new Map<string, { email: string; name: string | null; contact_id: string | null }>();
  for (const c of contacts ?? []) if (c.email) guests.set(c.email.toLowerCase(), { email: c.email.toLowerCase(), name: c.full_name, contact_id: c.id });
  for (const e of extra.emails) if (!guests.has(e)) guests.set(e, { email: e, name: null, contact_id: null });
  return { guests: [...guests.values()], invalid: extra.invalid };
}

// Create the Google invite for a meeting (explicit "send" action only). Saves the guests, sends
// through the person's own calendar and records the Google id + Meet link.
// `allowNoGuests`: create the Google event just for its Meet link.
export async function sendMeetingInvite(
  supabase: Supabase,
  me: { userId: string; orgId: string; timeZone: string },
  eventId: string,
  opts: { guests: { email: string; name: string | null; contact_id: string | null }[]; meet: boolean; message: string; allowNoGuests?: boolean },
): Promise<{ ok: true; recipients: number; meetLink: string | null } | { ok: false; message: string }> {
  const { data: event } = await supabase
    .from("events")
    .select("id, title, starts_at, ends_at, all_day, location, meeting_url, google_event_id")
    .eq("organization_id", me.orgId)
    .eq("id", eventId)
    .maybeSingle();
  if (!event) return { ok: false, message: "Unknown meeting." };
  if (event.google_event_id) return { ok: false, message: "The invite was already sent. Use “Change guests” instead." };
  const auth = await ownWriteToken(supabase, me.userId);
  if ("error" in auth) return { ok: false, message: auth.error };

  if (opts.guests.length) {
    const { error } = await supabase
      .from("event_guests")
      .upsert(opts.guests.map((g) => ({ ...g, organization_id: me.orgId, event_id: eventId })), { onConflict: "event_id,email", ignoreDuplicates: true });
    if (error) return { ok: false, message: "Couldn't save the guests. Try again." };
  }
  const everyone = await inviteGuests(supabase, eventId);
  const recipients = everyone.filter((g) => g.email.toLowerCase() !== auth.email?.toLowerCase()).length;
  if (recipients === 0 && !(opts.allowNoGuests && opts.meet)) return { ok: false, message: "Choose at least one person to invite." };
  if (recipients > MAX_GUESTS) return { ok: false, message: `Invite at most ${MAX_GUESTS} people.` };

  let sent;
  try {
    sent = await createInvite(auth.token, buildGoogleEvent(event, everyone, me.timeZone, { meet: opts.meet, message: opts.message, organizerEmail: auth.email }));
  } catch (e) {
    return { ok: false, message: inviteErrorMessage(e) };
  }
  const { error } = await supabase
    .from("events")
    .update({ google_event_id: sent.id, google_owner_id: me.userId, invite_sent_at: new Date().toISOString(), ...(sent.meetLink ? { meeting_url: sent.meetLink } : {}) })
    .eq("id", eventId);
  if (error) return { ok: false, message: "Google created the invite, but Güfi OS couldn't record it. Send again: it won't send twice." };
  return { ok: true, recipients, meetLink: sent.meetLink };
}
