"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { friendlyDbError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/components/ui/form";
import { decryptSecret } from "@/integrations/google/crypto";
import { accessTokenFrom, GoogleReconnectNeeded, revokeToken } from "@/integrations/google/oauth";
import { checkCalendarAccess } from "@/integrations/google/calendar";
import { eventFields, eventRow, parseEmails } from "./schema";
import { chosenGuests, ownWriteToken, sendMeetingInvite, syncInviteToGoogle } from "./invite-sync";
import { cancelInvite } from "@/integrations/google/invites";

// Runs as the signed-in person: RLS decides who may add, change or delete a meeting.

const formValues = (form: FormData) => Object.fromEntries([...form.entries()].filter(([k]) => k !== "attendees").map(([k, v]) => [k, String(v)]));
const attendeesOf = (form: FormData) => [...new Set(form.getAll("attendees").map(String))].filter((id) => z.uuid().safeParse(id).success).slice(0, 50);

export async function createEventAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const raw = formValues(form);
  const parsed = eventFields.safeParse(raw);
  // "Send a Google invite" section of the new-meeting form (only shown when the person can send).
  const sendGoogle = form.get("google") === "on";
  const extra = parseEmails(String(form.get("extra_emails") ?? ""));
  const message = String(form.get("message") ?? "").trim();
  const inviteErrors = {
    ...(sendGoogle && extra.invalid.length ? { extra_emails: [`These don't look like emails: ${extra.invalid.slice(0, 3).join(", ")}`] } : {}),
    ...(sendGoogle && message.length > 2000 ? { message: ["Keep the message under 2,000 characters."] } : {}),
  };
  if (!parsed.success || Object.keys(inviteErrors).length) {
    return { errors: { ...(parsed.success ? {} : z.flattenError(parsed.error).fieldErrors), ...inviteErrors }, values: raw };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .insert({ ...eventRow(parsed.data, ws.organization.timezone), organization_id: ws.organization.id, created_by: ws.user.id })
    .select("id")
    .single();
  if (error) return { message: friendlyDbError(error, "meeting"), values: raw };
  const attendees = attendeesOf(form);
  if (attendees.length) {
    const { error: aError } = await supabase.from("event_attendees").insert(attendees.map((user_id) => ({ organization_id: ws.organization.id, event_id: data.id, user_id })));
    if (aError) return { message: `The meeting was saved, but inviting people failed: ${friendlyDbError(aError, "attendee")}`, values: raw };
  }
  revalidatePath("/calendar");
  if (sendGoogle) {
    const { guests } = await chosenGuests(supabase, ws.organization.id, form.getAll("contact_ids").map(String), String(form.get("extra_emails") ?? ""));
    const meet = form.get("meet") === "on";
    if (guests.length || meet || attendees.length) {
      const result = await sendMeetingInvite(supabase, { userId: ws.user.id, orgId: ws.organization.id, timeZone: ws.organization.timezone }, data.id, {
        guests,
        meet,
        message,
        allowNoGuests: true,
      });
      redirect(`/calendar/events/${data.id}?invite=${result.ok ? (result.recipients ? "sent" : "meet") : /connect/i.test(result.message) ? "reconnect" : "failed"}`);
    }
  }
  redirect(`/calendar/events/${data.id}`);
}

export async function updateEventAction(eventId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const raw = formValues(form);
  const parsed = eventFields.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .update(eventRow(parsed.data, ws.organization.timezone))
    .eq("organization_id", ws.organization.id)
    .eq("id", eventId)
    .select("id");
  if (error) return { message: friendlyDbError(error, "meeting"), values: raw };
  if (!data?.length) return { message: "Only the person who added this meeting (or an admin) can change it.", values: raw };

  const wanted = attendeesOf(form);
  const { data: current } = await supabase.from("event_attendees").select("user_id").eq("event_id", eventId);
  const have = new Set((current ?? []).map((a) => a.user_id));
  const remove = [...have].filter((id) => !wanted.includes(id));
  const add = wanted.filter((id) => !have.has(id));
  if (remove.length) await supabase.from("event_attendees").delete().eq("event_id", eventId).in("user_id", remove);
  if (add.length) {
    const { error: aError } = await supabase.from("event_attendees").insert(add.map((user_id) => ({ organization_id: ws.organization.id, event_id: eventId, user_id })));
    if (aError) return { message: `Saved, but inviting people failed: ${friendlyDbError(aError, "attendee")}`, values: raw };
  }
  revalidatePath("/calendar");
  revalidatePath(`/calendar/events/${eventId}`);
  // Only when the sender ticked "Update the Google invite" (an explicit, per-save choice).
  if (form.get("update_google") === "on") {
    const problem = await syncInviteToGoogle(supabase, ws.user.id, eventId, ws.organization.timezone, true);
    if (problem) return { ok: false, message: problem };
    return { ok: true, message: "Saved. Google emailed the guests the update." };
  }
  return { ok: true, message: "Saved." };
}

export async function deleteEventAction(eventId: string, form?: FormData) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  // "Also cancel the Google invite" (sender only): cancel in Google first, so guests are told.
  if (form?.get("cancel_google") === "on") {
    const { data: event } = await supabase.from("events").select("google_event_id, google_owner_id").eq("organization_id", ws.organization.id).eq("id", eventId).maybeSingle();
    if (event?.google_event_id && event.google_owner_id === ws.user.id) {
      const auth = await ownWriteToken(supabase, ws.user.id);
      if ("error" in auth) redirect(`/calendar/events/${eventId}?error=google`);
      try {
        await cancelInvite(auth.token, event.google_event_id);
      } catch {
        redirect(`/calendar/events/${eventId}?error=google`);
      }
    }
  }
  const { data } = await supabase.from("events").delete().eq("organization_id", ws.organization.id).eq("id", eventId).select("id");
  if (!data?.length) redirect(`/calendar/events/${eventId}?error=delete`);
  revalidatePath("/calendar");
  redirect("/calendar");
}

// Removes the person's Google connection: revokes the token at Google, then deletes it here.
export async function disconnectGoogleAction() {
  await requireWorkspace();
  const supabase = await createClient();
  const { data: ciphertext } = await supabase.rpc("calendar_token");
  if (ciphertext) {
    try {
      await revokeToken(decryptSecret(ciphertext));
    } catch {
      // unreadable or Google unreachable: still remove it from Güfi OS
    }
  }
  await supabase.rpc("disconnect_calendar");
  revalidatePath("/calendar");
  redirect("/calendar?google=disconnected");
}

const teamCalendarInput = z.object({
  calendar_id: z
    .string()
    .trim()
    .toLowerCase()
    .max(320, "That address is too long.")
    .regex(/^[^\s@]+@[^\s@]+$/, "Use the calendar's address, like daniel@gufi.io."),
  label: z.string().trim().min(1, "Give it a short name, like Daniel.").max(80, "Keep the name under 80 characters."),
});

// Admins add a teammate's Google calendar for the whole workspace, read through their OWN
// connection. We check Google lets that connection read it before saving.
export async function addTeamCalendarAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const raw = formValues(form);
  if (ws.role !== "admin") return { message: "Only admins can add team calendars.", values: raw };
  const parsed = teamCalendarInput.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
  const { calendar_id, label } = parsed.data;

  const supabase = await createClient();
  const [{ data: connection }, { data: ciphertext }] = await Promise.all([
    supabase.from("calendar_connections").select("status, google_email").eq("user_id", ws.user.id).maybeSingle(),
    supabase.rpc("calendar_token"),
  ]);
  if (!connection || !ciphertext) return { message: "Connect your own Google Calendar first (button above).", values: raw };
  if (connection.status !== "connected") return { message: "Reconnect your Google Calendar first (button above).", values: raw };

  try {
    const token = await accessTokenFrom(decryptSecret(ciphertext));
    const access = await checkCalendarAccess(token, calendar_id);
    if (access !== "ok") {
      const you = connection.google_email || "your Google account";
      return {
        message: `You can't see ${label}'s calendar details yet. In Google Calendar, ${label} opens Settings → their calendar → "Share with specific people", adds ${you} and chooses "See all event details". Then try again.`,
        values: raw,
      };
    }
  } catch (e) {
    if (e instanceof GoogleReconnectNeeded) {
      await supabase.rpc("set_calendar_status", { p_status: "needs_reconnect", p_error: "Google asked to connect again." });
      return { message: "Google asked you to connect again. Use Reconnect above, then add the calendar.", values: raw };
    }
    return { message: "Couldn't reach Google Calendar. Try again in a minute.", values: raw };
  }

  const { error } = await supabase
    .from("team_calendars")
    .insert({ organization_id: ws.organization.id, connection_user_id: ws.user.id, calendar_id, label, created_by: ws.user.id });
  if (error) return { message: error.code === "23505" ? "That calendar is already on the list." : friendlyDbError(error, "team calendar"), values: raw };
  revalidatePath("/calendar");
  return { ok: true, message: `${label}'s calendar added. Everyone in the workspace now sees it.` };
}

export async function removeTeamCalendarAction(id: string) {
  const ws = await requireWorkspace();
  if (!z.uuid().safeParse(id).success) return;
  const supabase = await createClient();
  await supabase.from("team_calendars").delete().eq("organization_id", ws.organization.id).eq("id", id);
  revalidatePath("/calendar");
}
