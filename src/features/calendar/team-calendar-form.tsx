"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage, TextField } from "@/components/ui/form";
import { addTeamCalendarAction } from "./actions";

export function AddTeamCalendarForm() {
  const [state, action] = useActionState(addTeamCalendarAction, undefined);
  const e = state?.errors ?? {};
  return (
    <form action={action} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
        <TextField
          label="Calendar address"
          name="calendar_id"
          type="email"
          required
          placeholder="daniel@gufi.io"
          defaultValue={state?.ok ? "" : state?.values?.calendar_id}
          error={e.calendar_id}
        />
        <TextField label="Name" name="label" required placeholder="Daniel" defaultValue={state?.ok ? "" : state?.values?.label} error={e.label} />
        <SubmitButton pendingLabel="Checking…">Add calendar</SubmitButton>
      </div>
    </form>
  );
}
