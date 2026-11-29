"use client";

import { useActionState, useMemo, useState } from "react";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage, TextArea, TextField, type FormState } from "@/components/ui/form";
import { useSubmitWithoutReset } from "@/components/ui/use-submit";
import { parseEmails } from "./schema";

type Contact = { id: string; full_name: string; email: string; title: string | null };

export function InviteForm({
  mode,
  action,
  contacts,
  selected = [],
  extraDefault = "",
  teammates,
  senderEmail,
}: {
  mode: "send" | "update";
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  contacts: Contact[];
  selected?: string[];
  extraDefault?: string;
  teammates: { email: string; name: string }[];
  senderEmail: string | null;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [chosen, setChosen] = useState<string[]>(selected);
  const [extra, setExtra] = useState(state?.values?.extra_emails ?? extraDefault);
  const e = state?.errors ?? {};
  const { onSubmit, pending } = useSubmitWithoutReset(formAction);

  // Exactly who Google will email, so the button can say it.
  const recipients = useMemo(() => {
    const set = new Set<string>();
    for (const c of contacts) if (chosen.includes(c.id)) set.add(c.email.toLowerCase());
    for (const m of parseEmails(extra).emails) set.add(m);
    for (const t of teammates) set.add(t.email.toLowerCase());
    if (senderEmail) set.delete(senderEmail.toLowerCase());
    return set.size;
  }, [chosen, extra, contacts, teammates, senderEmail]);

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold">Client contacts</legend>
        {contacts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No contacts with an email for this meeting&apos;s client. Add emails below, or link a client to the meeting.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {contacts.map((c) => (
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
      </fieldset>
      <TextField
        label="Other emails"
        name="extra_emails"
        value={extra}
        onChange={(ev) => setExtra(ev.target.value)}
        error={e.extra_emails}
        placeholder="cfo@client.com, agency@partner.com"
        hint="Separate with commas."
      />
      {teammates.length > 0 && (
        <p className="text-xs text-muted-foreground">Teammates invited to this meeting are included: {teammates.map((t) => t.name).join(", ")}.</p>
      )}
      {mode === "send" && (
        <>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" name="meet" defaultChecked />
            Add a Google Meet link
          </label>
          <TextArea label="Message for guests" name="message" rows={3} defaultValue={state?.values?.message} error={e.message} hint="Optional. Your meeting notes stay internal and are never sent." />
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={pending} pendingLabel={mode === "send" ? "Sending…" : "Updating…"} disabled={mode === "send" && recipients === 0}>
          {mode === "send" ? `Send invite to ${recipients} ${recipients === 1 ? "person" : "people"}` : `Update guests (${recipients})`}
        </SubmitButton>
        <span className="text-xs text-muted-foreground">
          {senderEmail ? `From your Google Calendar (${senderEmail}). ` : ""}Google emails each guest{mode === "update" ? " about the change" : ""}.
        </span>
      </div>
    </form>
  );
}
