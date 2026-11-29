"use client";

import { useActionState, useState } from "react";
import { ButtonLink, SubmitButton } from "@/components/ui/button";
import { FormMessage, SelectField, TextArea, TextField, type FormState } from "@/components/ui/form";
import { useSubmitWithoutReset } from "@/components/ui/use-submit";

type Option = { value: string; label: string };
export type EventDefaults = Partial<
  Record<"title" | "date" | "start_time" | "end_time" | "end_date" | "location" | "meeting_url" | "notes" | "client_id" | "project_id", string | null>
> & { all_day?: boolean; is_private?: boolean; attendees?: string[] };

export function EventForm({
  action,
  defaults = {},
  clients,
  projects,
  people,
  timeZone,
  cancelHref,
  submitLabel,
  invite = null,
}: {
  invite?: { sender: boolean; senderName: string } | null;
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  defaults?: EventDefaults;
  clients: Option[];
  projects: Option[];
  people: Option[];
  timeZone: string;
  cancelHref: string;
  submitLabel: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const { onSubmit, pending } = useSubmitWithoutReset(formAction);
  const v = (k: Exclude<keyof EventDefaults, "all_day" | "is_private" | "attendees">) => state?.values?.[k] ?? defaults[k] ?? "";
  const e = state?.errors ?? {};
  const [allDay, setAllDay] = useState(state?.values ? state.values.all_day === "on" : Boolean(defaults.all_day));
  const [attendees, setAttendees] = useState<string[]>(defaults.attendees ?? []);
  const isPrivate = state?.values ? state.values.is_private === "on" : Boolean(defaults.is_private);

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <TextField label="Title" name="title" required defaultValue={v("title")} error={e.title} autoFocus placeholder="Kickoff with Sunglass Bros" />

      <fieldset className="space-y-4 rounded-md border border-border p-4">
        <legend className="px-1 text-[13px] font-semibold">When</legend>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="all_day" checked={allDay} onChange={(ev) => setAllDay(ev.target.checked)} />
          All day
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label={allDay ? "First day" : "Date"} name="date" type="date" required defaultValue={v("date")} error={e.date} />
          {allDay ? (
            <TextField label="Last day" name="end_date" type="date" defaultValue={v("end_date")} error={e.end_date} hint="Leave empty for one day." />
          ) : (
            <>
              <TextField label="Starts" name="start_time" type="time" required defaultValue={v("start_time")} error={e.start_time} />
              <TextField label="Ends" name="end_time" type="time" required defaultValue={v("end_time")} error={e.end_time} />
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Times are in {timeZone.replace(/_/g, " ")} (the organization&apos;s time zone).</p>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Location" name="location" defaultValue={v("location")} error={e.location} placeholder="Güfi office, client's office…" />
        <TextField label="Video call link" name="meeting_url" type="url" inputMode="url" defaultValue={v("meeting_url")} error={e.meeting_url} placeholder="https://meet.google.com/…" />
        <SelectField label="Client" name="client_id" defaultValue={v("client_id")} error={e.client_id} options={clients} placeholder="No client" />
        <SelectField label="Project" name="project_id" defaultValue={v("project_id")} error={e.project_id} options={projects} placeholder="No project" />
      </div>

      <fieldset className="rounded-md border border-border p-4">
        <legend className="px-1 text-[13px] font-semibold">Who&apos;s invited</legend>
        {people.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody else is in the workspace yet.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {people.map((p) => (
              <li key={p.value}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="attendees"
                    value={p.value}
                    checked={attendees.includes(p.value)}
                    onChange={() => setAttendees((a) => (a.includes(p.value) ? a.filter((x) => x !== p.value) : [...a, p.value]))}
                  />
                  {p.label}
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted-foreground">Invited people see it under &quot;Only mine&quot;. No emails are sent.</p>
      </fieldset>

      <label className="flex items-start gap-2 rounded-md border border-border p-4 text-sm">
        <input type="checkbox" name="is_private" defaultChecked={isPrivate} className="mt-0.5" />
        <span>
          <span className="font-semibold">Private</span>
          <span className="block text-muted-foreground">Only you, the people invited and admins can see it. Otherwise the whole team can.</span>
        </span>
      </label>

      <TextArea label="Notes" name="notes" defaultValue={v("notes")} error={e.notes} placeholder="Agenda, links, what to prepare…" />

      {invite &&
        (invite.sender ? (
          <label className="flex items-start gap-2 rounded-md border border-border-strong bg-pink-50 p-4 text-sm">
            <input type="checkbox" name="update_google" defaultChecked className="mt-0.5" />
            <span>
              <span className="font-semibold">Update the Google invite and email the guests</span>
              <span className="block text-muted-foreground">Untick to change it in Güfi OS only.</span>
            </span>
          </label>
        ) : (
          <p className="rounded-md border border-border p-3 text-sm text-muted-foreground">
            {invite.senderName} sent a Google invite for this meeting. Saving here changes Güfi OS only; {invite.senderName} can update the invite.
          </p>
        ))}

      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending} pendingLabel="Saving…">{submitLabel}</SubmitButton>
        <ButtonLink href={cancelHref} variant="ghost">
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}
