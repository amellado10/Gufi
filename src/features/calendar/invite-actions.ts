"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/components/ui/form";
import { buildGoogleEvent, updateInvite } from "@/integrations/google/invites";
import { chosenGuests, inviteErrorMessage, inviteGuests, ownWriteToken, sendMeetingInvite } from "./invite-sync";
import { MAX_GUESTS } from "./schema";

// Sending a meeting invite is an external action (Google emails people), so it only happens when
// the person clicks the button that names exactly who will receive it.

const values = (form: FormData) => ({ extra_emails: String(form.get("extra_emails") ?? ""), message: String(form.get("message") ?? "") });
const contactIdsOf = (form: FormData) => form.getAll("contact_ids").map(String);

export async function sendInviteAction(eventId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const raw = values(form);
  const { data: event } = await supabase.from("events").select("created_by").eq("organization_id", ws.organization.id).eq("id", eventId).maybeSingle();
  if (!event) return { message: "Unknown meeting." };
  if (event.created_by !== ws.user.id && ws.role !== "admin") return { message: "Only the person who added this meeting (or an admin) can send its invite." };

  const { guests, invalid } = await chosenGuests(supabase, ws.organization.id, contactIdsOf(form), raw.extra_emails);
  if (invalid.length) return { errors: { extra_emails: [`These don't look like emails: ${invalid.slice(0, 3).join(", ")}`] }, values: raw };
  const message = raw.message.trim();
  if (message.length > 2000) return { errors: { message: ["Keep the message under 2,000 characters."] }, values: raw };

  const result = await sendMeetingInvite(supabase, { userId: ws.user.id, orgId: ws.organization.id, timeZone: ws.organization.timezone }, eventId, {
    guests,
    meet: form.get("meet") === "on",
    message,
  });
  revalidatePath(`/calendar/events/${eventId}`);
  revalidatePath("/calendar");
  if (!result.ok) return { message: `The invite wasn't sent: ${result.message}`, values: raw };
  return { ok: true, message: `Invite sent to ${result.recipients} ${result.recipients === 1 ? "person" : "people"}. Google emailed them.` };
}

// Replace the guest list and update the Google invite (sender only). Google emails new guests and
// tells removed ones the meeting is cancelled for them.
export async function updateInviteGuestsAction(eventId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const raw = values(form);
  const { data: event } = await supabase
    .from("events")
    .select("id, title, starts_at, ends_at, all_day, location, meeting_url, google_event_id, google_owner_id")
    .eq("organization_id", ws.organization.id)
    .eq("id", eventId)
    .maybeSingle();
  if (!event?.google_event_id) return { message: "This meeting has no invite yet." };
  if (event.google_owner_id !== ws.user.id) return { message: "Only the person who sent the invite can change its guests." };

  const { guests, invalid } = await chosenGuests(supabase, ws.organization.id, contactIdsOf(form), raw.extra_emails);
  if (invalid.length) return { errors: { extra_emails: [`These don't look like emails: ${invalid.slice(0, 3).join(", ")}`] }, values: raw };
  if (guests.length > MAX_GUESTS) return { message: `Invite at most ${MAX_GUESTS} people.`, values: raw };
  const auth = await ownWriteToken(supabase, ws.user.id);
  if ("error" in auth) return { message: auth.error, values: raw };

  const { data: current } = await supabase.from("event_guests").select("email").eq("event_id", eventId);
  const wanted = new Set(guests.map((g) => g.email));
  const remove = (current ?? []).map((c) => c.email).filter((e) => !wanted.has(e));
  if (remove.length) await supabase.from("event_guests").delete().eq("event_id", eventId).in("email", remove);
  if (guests.length) {
    await supabase.from("event_guests").upsert(guests.map((g) => ({ ...g, organization_id: ws.organization.id, event_id: eventId })), { onConflict: "event_id,email", ignoreDuplicates: true });
  }
  const body = buildGoogleEvent(event, await inviteGuests(supabase, eventId), ws.organization.timezone, { meet: false, organizerEmail: auth.email });
  try {
    await updateInvite(auth.token, event.google_event_id, { attendees: body.attendees }, true);
  } catch (e) {
    revalidatePath(`/calendar/events/${eventId}`);
    return { message: `Guests saved in Güfi OS, but the Google invite wasn't updated: ${inviteErrorMessage(e)}`, values: raw };
  }
  revalidatePath(`/calendar/events/${eventId}`);
  return { ok: true, message: "Guests updated. Google emailed the changes." };
}
