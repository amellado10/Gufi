"use client";

import { useActionState, useState } from "react";
import { ButtonLink, SubmitButton } from "@/components/ui/button";
import { FormMessage, SelectField, TextArea, TextField, type FormState } from "@/components/ui/form";
import { useSubmitWithoutReset } from "@/components/ui/use-submit";
import type { NewInviteOptions } from "./queries";
import { parseEmails } from "./schema";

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
  newInvite = null,
}: {
  invite?: { sender: boolean; senderName: string } | null;
  // New meetings only: send a Google Calendar invite (and Meet link) right away.
  newInvite?: (NewInviteOptions & { peopleEmails: Record<string, string> }) | null;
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

  // Google invite (new meetings)
  const ready = newInvite?.state === "ready";
  const [sendGoogle, setSendGoogle] = useState(ready);
  const [meet, setMeet] = useState(true);
  const [clientId, setClientId] = useState(v("client_id"));
  const [chosen, setChosen] = useState<string[]>([]);
  const [extra, setExtra] = useState(state?.values?.extra_emails ?? "");
  const clientContacts = (clientId && newInvite?.contactsByClient[clientId]) || [];
  const recipients = (() => {
    if (!ready || !sendGoogle) return 0;
    const set = new Set<string>();
    for (const c of clientContacts) if (chosen.includes(c.id)) set.add(c.email.toLowerCase());
    for (const m of parseEmails(extra).emails) set.add(m);
    for (const id of attendees) if (newInvite?.peopleEmails[id]) set.add(newInvite.peopleEmails[id].toLowerCase());
    if (newInvite?.senderEmail) set.delete(newInvite.senderEmail.toLowerCase());
    return set.size;
  })();
  const googleOn = ready && sendGoogle;
  const label = googleOn && recipients > 0 ? `Add meeting & send invite to ${recipients} ${recipients === 1 ? "person" : "people"}` : googleOn && meet ? "Add meeting with Google Meet" : submitLabel;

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
        <SelectField
          label="Client"
          name="client_id"
          defaultValue={v("client_id")}
          error={e.client_id}
          options={clients}
          placeholder="No client"
          onChange={(ev) => {
            setClientId(ev.target.value);
            setChosen([]);
          }}
        />
        <SelectField label="Project" name="project_id" defaultValue={v("project_id")} error={e.project_id} options={projects} placeholder="No project" />
        <TextField label="Location" name="location" defaultValue={v("location")} error={e.location} placeholder="Güfi office, client's office…" />
        {googleOn && meet ? (
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Video call</p>
            <p className="flex min-h-10 items-center rounded-md border border-dashed border-border-strong bg-pink-50 px-3 py-2 text-sm text-muted-foreground">Google Meet link added automatically</p>
          </div>
        ) : (
          <TextField label="Video call link" name="meeting_url" type="url" inputMode="url" defaultValue={v("meeting_url")} error={e.meeting_url} placeholder="https://meet.google.com/…" />
        )}
      </div>

      {newInvite && newInvite.state !== "not_configured" && (
        <fieldset className="space-y-4 rounded-md border border-border-strong bg-pink-25 p-4">
          <legend className="px-1 text-[13px] font-semibold">Google Calendar invite</legend>
          {ready ? (
            <>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="google" checked={sendGoogle} onChange={(ev) => setSendGoogle(ev.target.checked)} className="mt-0.5" />
                <span>
                  <span className="font-semibold">Send a Google Calendar invite</span>
                  <span className="block text-muted-foreground">From your calendar ({newInvite.senderEmail}). Guests get an email and can accept or decline.</span>
                </span>
              </label>
              {sendGoogle && (
                <>
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" name="meet" checked={meet} onChange={(ev) => setMeet(ev.target.checked)} />
                    Create a Google Meet link
                  </label>
                  <div>
                    <p className="mb-2 text-[13px] font-semibold">Client contacts</p>
                    {!clientId ? (
                      <p className="text-sm text-muted-foreground">Choose a client above to pick its contacts, or type emails below.</p>
                    ) : clientContacts.length === 0 ? (
                      <p className="text-sm text-muted-foreground">This client has no contacts with an email yet. Type emails below.</p>
                    ) : (
                      <ul className="grid gap-2 sm:grid-cols-2">
                        {clientContacts.map((c) => (
                          <li key={c.id}>
                            <label className="flex items-start gap-2 text-sm">
                              <input
                                type="checkbox"
                                name="contact_ids"
                                value={c.id}
                                checked={chosen.includes(c.id)}
                                onChange={() => setChosen((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))}
                                className="mt-0.5"
                              />
                              <span className="min-w-0">
                                <span className="block font-medium">{c.full_name}</span>
                                <span className="block truncate text-xs text-muted-foreground">{c.email}</span>
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <TextField
                    label="Other emails"
                    name="extra_emails"
                    value={extra}
                    onChange={(ev) => setExtra(ev.target.value)}
                    error={e.extra_emails}
                    placeholder="new.client@company.com, partner@agency.com"
                    hint="Anyone, even if they aren't a client in Güfi OS yet. Separate with commas."
                  />
                  <TextArea label="Message for guests" name="message" rows={3} defaultValue={state?.values?.message} error={e.message} hint="Optional. Your notes below stay internal and are never sent." />
                </>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <p className="min-w-60 flex-1 text-muted-foreground">
                {newInvite.state === "connect"
                  ? "Connect your Google Calendar to send invites with a Google Meet link from here."
                  : "Reconnect Google Calendar and allow editing events to send invites with a Google Meet link from here."}
              </p>
              <a href="/api/integrations/google/start" className="inline-flex h-8 items-center rounded-md border border-border-strong bg-card px-3 text-[13px] font-semibold hover:bg-accent">
                {newInvite.state === "connect" ? "Connect Google Calendar" : "Reconnect"}
              </a>
            </div>
          )}
        </fieldset>
      )}

      <fieldset className="rounded-md border border-border p-4">
        <legend className="px-1 text-[13px] font-semibold">Teammates</legend>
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
        <p className="mt-2 text-xs text-muted-foreground">
          {googleOn ? "Ticked teammates also get the Google invite." : "Invited teammates see it under \u201cOnly mine\u201d. No emails are sent."}
        </p>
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
        <SubmitButton pending={pending} pendingLabel={googleOn && (recipients > 0 || meet) ? "Adding and sending…" : "Saving…"}>
          {label}
        </SubmitButton>
        <ButtonLink href={cancelHref} variant="ghost">
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}
