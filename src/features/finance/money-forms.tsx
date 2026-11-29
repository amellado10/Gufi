"use client";

import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage, SelectField, TextArea, TextField } from "@/components/ui/form";
import { addProjectExpenseAction, saveProjectMoneyAction } from "./actions";
import { EXPENSE_CATEGORIES } from "./expenses";

export function MoneyForm({ projectId, defaults }: { projectId: string; defaults: Record<string, string> }) {
  const [state, action] = useActionState(saveProjectMoneyAction.bind(null, projectId), undefined);
  const v = (k: string) => state?.values?.[k] ?? defaults[k] ?? "";
  const e = state?.errors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Contract (USD, before tax)" name="contract" inputMode="decimal" required defaultValue={v("contract")} error={e.contract} placeholder="2,500" />
        <SelectField
          label="ITBMS"
          name="tax_rate_bps"
          defaultValue={v("tax_rate_bps") || "700"}
          options={[
            { value: "700", label: "7% (Panama)" },
            { value: "0", label: "0% (foreign / exempt)" },
          ]}
        />
        <TextField
          label="Collected before Güfi OS invoices (incl. ITBMS)"
          name="collected"
          inputMode="decimal"
          defaultValue={v("collected")}
          error={e.collected}
          placeholder="0"
          hint="Payments recorded on this project's invoices are added on top automatically."
        />
        <TextField label="Invoice" name="invoice_ref" defaultValue={v("invoice_ref")} error={e.invoice_ref} placeholder="FE 0000000010" />
        <TextField label="Payment due" name="payment_due_date" type="date" defaultValue={v("payment_due_date")} error={e.payment_due_date} />
      </div>
      <TextArea label="Notes" name="notes" rows={2} defaultValue={v("notes")} error={e.notes} />
      <SubmitButton pendingLabel="Saving…">Save money</SubmitButton>
    </form>
  );
}

export function ExpenseForm({ projectId, today }: { projectId: string; today: string }) {
  const [state, action] = useActionState(addProjectExpenseAction.bind(null, projectId), undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  const v = (k: string, d = "") => (state?.ok ? d : (state?.values?.[k] ?? d));
  const e = state?.errors ?? {};
  return (
    <form ref={form} action={action} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)_8rem]">
        <TextField label="Date" name="spent_on" type="date" required defaultValue={v("spent_on", today)} error={e.spent_on} />
        <TextField label="What" name="description" required defaultValue={v("description")} error={e.description} placeholder="Shopify theme license" />
        <TextField label="Amount (USD)" name="amount" inputMode="decimal" required defaultValue={v("amount")} error={e.amount} placeholder="180" />
        <SelectField label="Category" name="category" defaultValue={v("category", "software")} options={EXPENSE_CATEGORIES} />
        <TextField label="Vendor" name="vendor" defaultValue={v("vendor")} error={e.vendor} placeholder="Shopify, a freelancer…" className="sm:col-span-2" />
      </div>
      <SubmitButton variant="secondary" size="sm" pendingLabel="Adding…">
        Add expense
      </SubmitButton>
    </form>
  );
}
