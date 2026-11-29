"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { friendlyDbError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/components/ui/form";
import { decryptSecret } from "@/integrations/google/crypto";
import { revokeToken } from "@/integrations/google/oauth";
import { eventFields, eventRow } from "./schema";

// Runs as the signed-in person: RLS decides who may add, change or delete a meeting.

const formValues = (form: FormData) => Object.fromEntries([...form.entries()].filter(([k]) => k !== "attendees").map(([k, v]) => [k, String(v)]));
const attendeesOf = (form: FormData) => [...new Set(form.getAll("attendees").map(String))].filter((id) => z.uuid().safeParse(id).success).slice(0, 50);

export async function createEventAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ws = await requireWorkspace();
  const raw = formValues(form);
  const parsed = eventFields.safeParse(raw);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: raw };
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
  return { ok: true, message: "Saved." };
}

export async function deleteEventAction(eventId: string) {
  const ws = await requireWorkspace();
  const supabase = await createClient();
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
