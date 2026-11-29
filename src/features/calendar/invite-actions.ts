"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/components/ui/form";
import { buildGoogleEvent, createInvite, updateInvite } from "@/integrations/google/invites";
import { inviteErrorMessage, inviteGuests, ownWriteToken } from "./invite-sync";
import { MAX_GUESTS, parseEmails } from "./schema";

// Sending a meeting invite is an external action (Google emails people), so it only happens when
// the person clicks the button that names exactly who will receive it.

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Guests chosen in the form: the meeting client's contacts (checked) + typed emails.
async function chosenGuests(supabase: Supabase, orgId: string, form: FormData) {
  const contactIds = [...new Set(form.getAll("contact_ids").map(String))].filter((id) => z.uuid().safeParse(id).success).slice(0, MAX_GUESTS);
  const { data: contacts } = contactIds.length
    ? await supabase.from("contacts").select("id, full_name, email").eq("organization_id", orgId).in("id", contactIds)
    : { data: [] };
  const extra = parseEmails(String(form.get("extra_emails") ?? ""));
  const guests = new Map<string, { email: string; name: string | null; contact_id: string | null }>();
  for (const c of contacts ?? []) if (c.email) guests.set(c.email.toLowerCase(), { email: c.email.toLowerCase(), name: c.full_name, contact_id: c.id });
  for (const e of extra.emails) if (!guests.has(e)) guests.set(e, { email: e, name: null, contact_id: null });
  return { guests: [...guests.values()], invalid: extra.invalid };
}

const values = (form: FormData) => ({ extra_emails: String(form.get("extra_emails") ?? ""), message: String(form.get("message") ?? "") });

export async function sendInviteAction(eventId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const raw = values(form);
  const { data: event } = await supabase
    .from("events")
    .select("id, organization_id, title, starts_at, ends_at, all_day, location, meeting_url, created_by, google_event_id")
    .eq("organization_id", ws.organization.id)
    .eq("id", eventId)
    .maybeSingle();
  if (!event) return { message: "Unknown meeting." };
  if (event.created_by !== ws.user.id && ws.role !== "admin") return { message: "Only the person who added this meeting (or an admin) can send its invite." };
  if (event.google_event_id) return { message: "The invite was already sent. Use “Update guests” instead." };

  const { guests, invalid } = await chosenGuests(supabase, ws.organization.id, form);
  if (invalid.length) return { errors: { extra_emails: [`These don't look like emails: ${invalid.slice(0, 3).join(", ")}`] }, values: raw };
  const message = raw.message.trim();
  if (message.length > 2000) return { errors: { message: ["Keep the message under 2,000 characters."] }, values: raw };

  const auth = await ownWriteToken(supabase, ws.user.id);
  if ("error" in auth) return { message: auth.error, values: raw };

  // Save the guests, then send. (Teammates invited to the meeting are added automatically.)
  if (guests.length) {
    const { error } = await supabase
      .from("event_guests")
      .upsert(guests.map((g) => ({ ...g, organization_id: ws.organization.id, event_id: eventId })), { onConflict: "event_id,email", ignoreDuplicates: true });
    if (error) return { message: "Couldn't save the guests. Try again.", values: raw };
  }
  const everyone = await inviteGuests(supabase, eventId);
  const recipients = everyone.filter((g) => g.email.toLowerCase() !== auth.email?.toLowerCase());
  if (recipients.length === 0) return { message: "Choose at least one person to invite.", values: raw };
  if (recipients.length > MAX_GUESTS) return { message: `Invite at most ${MAX_GUESTS} people.`, values: raw };

  let sent;
  try {
    sent = await createInvite(auth.token, buildGoogleEvent(event, everyone, ws.organization.timezone, { meet: form.get("meet") === "on", message, organizerEmail: auth.email }));
  } catch (e) {
    return { message: `The invite wasn't sent: ${inviteErrorMessage(e)}`, values: raw };
  }
  const { error } = await supabase
    .from("events")
    .update({ google_event_id: sent.id, google_owner_id: ws.user.id, invite_sent_at: new Date().toISOString(), ...(sent.meetLink ? { meeting_url: sent.meetLink } : {}) })
    .eq("id", eventId);
  revalidatePath(`/calendar/events/${eventId}`);
  revalidatePath("/calendar");
  if (error) return { message: "Google sent the invite, but Güfi OS couldn't record it. Click Send again: it won't send twice.", values: raw };
  return { ok: true, message: `Invite sent to ${recipients.length} ${recipients.length === 1 ? "person" : "people"}. Google emailed them.` };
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

  const { guests, invalid } = await chosenGuests(supabase, ws.organization.id, form);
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
