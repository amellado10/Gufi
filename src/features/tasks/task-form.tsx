"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage, SelectField, TextArea, TextField } from "@/components/ui/form";
import { updateTaskAction } from "./actions";
import { PRIORITY, TASK_PRIORITIES, TASK_STATUS, TASK_STATUSES } from "./model";

export function TaskForm({ taskId, defaults }: { taskId: string; defaults: Record<string, string> }) {
  const [state, action] = useActionState(updateTaskAction.bind(null, taskId), undefined);
  const v = (k: string) => state?.values?.[k] ?? defaults[k] ?? "";
  const e = state?.errors ?? {};
  const [blocked, setBlocked] = useState(defaults.blocked === "true");
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <TextField label="Title" name="title" required defaultValue={v("title")} error={e.title} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Status" name="status" defaultValue={v("status")} options={TASK_STATUSES.map((s) => ({ value: s, label: TASK_STATUS[s].label }))} />
        <SelectField label="Priority" name="priority" defaultValue={v("priority")} options={TASK_PRIORITIES.map((p) => ({ value: p, label: PRIORITY[p].label }))} />
        <TextField label="Due date" name="due_date" type="date" defaultValue={v("due_date")} error={e.due_date} />
        <TextField label="Estimate (hours)" name="estimate_hours" inputMode="decimal" defaultValue={v("estimate_hours")} error={e.estimate_hours} placeholder="2" />
      </div>
      <TextArea label="Description" name="description" rows={5} defaultValue={v("description")} error={e.description} placeholder="Details, links, acceptance criteria…" />
      <div className="rounded-md border border-border p-3">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="blocked" checked={blocked} onChange={(ev) => setBlocked(ev.target.checked)} />
          Blocked
        </label>
        {blocked && <TextField className="mt-3" label="Waiting for" name="blocked_reason" defaultValue={v("blocked_reason")} error={e.blocked_reason} placeholder="Logo files from the client…" />}
      </div>
      <SubmitButton pendingLabel="Saving…">Save task</SubmitButton>
    </form>
  );
}
