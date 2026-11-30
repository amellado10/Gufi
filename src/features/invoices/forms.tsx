"use client";

import { useActionState, useState } from "react";
import { Mail, MessageCircle } from "lucide-react";
import { ButtonLink, SubmitButton } from "@/components/ui/button";
import { FormMessage, SelectField, TextArea, TextField } from "@/components/ui/form";
import { useSubmitWithoutReset } from "@/components/ui/use-submit";
import { createInvoiceAction, markSentAction, recordPaymentAction, saveFiscalAction, saveInvoiceDetailsAction, saveRetainerAction, voidInvoiceAction } from "./actions";
import { PAYMENT_METHODS } from "./model";

type Option = { value: string; label: string };

export function NewInvoiceForm({ clients, projects, defaults }: { clients: Option[]; projects: (Option & { clientId: string })[]; defaults: { client_id: string; project_id: string } }) {
  const [state, formAction] = useActionState(createInvoiceAction, undefined);
  const { onSubmit, pending } = useSubmitWithoutReset(formAction);
  const [client, setClient] = useState(state?.values?.client_id ?? defaults.client_id);
  const e = state?.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField label="Client" name="client_id" required value={client} onChange={(ev) => setClient(ev.target.value)} error={e.client_id} options={clients} placeholder="Choose a client" />
        <SelectField
          label="Project"
          name="project_id"
          defaultValue={defaults.project_id}
          key={client}
          options={projects.filter((p) => p.clientId === client)}
          placeholder="No project"
          hint="Payments on project invoices update the project's money."
        />
        <SelectField
          label="Language"
          name="language"
          defaultValue="es"
          options={[
            { value: "es", label: "Español" },
            { value: "en", label: "English" },
          ]}
        />
      </div>
      <SubmitButton pending={pending} pendingLabel="Creating…">
        Create draft
      </SubmitButton>
    </form>
  );
}

export function PaymentForm({ invoiceId, balance, today }: { invoiceId: string; balance: string; today: string }) {
  const [state, formAction] = useActionState(recordPaymentAction.bind(null, invoiceId), undefined);
  const e = state?.errors ?? {};
  const v = (k: string) => (state?.ok ? undefined : state?.values?.[k]);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Amount received" name="amount" required inputMode="decimal" defaultValue={v("amount") ?? balance} error={e.amount} />
        <TextField label="Date" name="paid_on" type="date" required defaultValue={v("paid_on") ?? today} max={today} error={e.paid_on} />
        <SelectField label="Method" name="method" defaultValue={v("method") ?? "transfer"} options={PAYMENT_METHODS} className="sm:col-span-2" />
      </div>
      <div className="grid gap-4">
        <TextField label="Reference" name="reference" defaultValue={v("reference")} error={e.reference} placeholder="Transfer no., Yappy ID…" />
        <TextField label="Note" name="note" defaultValue={v("note")} error={e.note} />
      </div>
      <SubmitButton pendingLabel="Recording…">Record payment</SubmitButton>
      <p className="text-xs text-muted-foreground">Records money that already arrived. Güfi OS doesn&apos;t charge anyone.</p>
    </form>
  );
}

export function VoidForm({ invoiceId }: { invoiceId: string }) {
  const [state, formAction] = useActionState(voidInvoiceAction.bind(null, invoiceId), undefined);
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <TextField label="Why is it void?" name="reason" required defaultValue={state?.values?.reason} error={state?.errors?.reason} placeholder="Wrong amount, issued twice…" />
      <SubmitButton variant="danger" pendingLabel="Voiding…">
        Void invoice
      </SubmitButton>
      <p className="text-xs text-muted-foreground">The invoice keeps its number and shows as void. Its payments stop counting.</p>
    </form>
  );
}

export function FiscalForm({ invoiceId, defaults }: { invoiceId: string; defaults: { fiscal_number: string; fiscal_date: string; internal_note: string } }) {
  const [state, formAction] = useActionState(saveFiscalAction.bind(null, invoiceId), undefined);
  const v = (k: keyof typeof defaults) => state?.values?.[k] ?? defaults[k];
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Official invoice number" name="fiscal_number" defaultValue={v("fiscal_number")} error={state?.errors?.fiscal_number} hint="From your electronic-invoicing system." />
        <TextField label="Official invoice date" name="fiscal_date" type="date" defaultValue={v("fiscal_date")} error={state?.errors?.fiscal_date} />
      </div>
      <TextArea label="Internal note" name="internal_note" rows={2} defaultValue={v("internal_note")} hint="Only admins and finance see it." />
      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Save
      </SubmitButton>
    </form>
  );
}

// Opens the person's own email / WhatsApp with the message ready; remembers when it was first sent.
export function SendLinks({ invoiceId, email, whatsapp }: { invoiceId: string; email: string | null; whatsapp: string | null }) {
  const cls = "inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-[13px] font-semibold hover:bg-accent";
  const mark = () => void markSentAction(invoiceId);
  return (
    <span className="flex gap-2">
      {email && (
        <a href={email} onClick={mark} className={cls}>
          <Mail aria-hidden className="size-3.5" /> Email
        </a>
      )}
      {whatsapp && (
        <a href={whatsapp} onClick={mark} target="_blank" rel="noopener noreferrer" className={cls}>
          <MessageCircle aria-hidden className="size-3.5" /> WhatsApp
        </a>
      )}
    </span>
  );
}

type RetainerDefaults = Partial<Record<"client_id" | "project_id" | "title" | "amount" | "tax_rate_bps" | "language" | "day_of_month" | "due_days" | "starts_on" | "ends_on", string>> & {
  active?: boolean;
};

export function RetainerForm({
  retainerId,
  clients,
  projects,
  defaults,
}: {
  retainerId: string | null;
  clients: Option[];
  projects: (Option & { clientId: string })[];
  defaults: RetainerDefaults;
}) {
  const [state, formAction] = useActionState(saveRetainerAction.bind(null, retainerId), undefined);
  const { onSubmit, pending } = useSubmitWithoutReset(formAction);
  const v = (k: Exclude<keyof RetainerDefaults, "active">) => state?.values?.[k] ?? defaults[k] ?? "";
  const [client, setClient] = useState(v("client_id"));
  const e = state?.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField label="Client" name="client_id" required value={client} onChange={(ev) => setClient(ev.target.value)} error={e.client_id} options={clients} placeholder="Choose a client" />
        <SelectField label="Project" name="project_id" defaultValue={v("project_id")} key={client} options={projects.filter((p) => p.clientId === client)} placeholder="No project" />
        <TextField label="What's billed each month" name="title" required defaultValue={v("title")} error={e.title} placeholder="Shopify maintenance & support" className="sm:col-span-2" />
        <TextField label="Monthly amount (before ITBMS)" name="amount" required inputMode="decimal" defaultValue={v("amount")} error={e.amount} placeholder="450.00" />
        <SelectField
          label="ITBMS"
          name="tax_rate_bps"
          defaultValue={v("tax_rate_bps") || "700"}
          options={[
            { value: "700", label: "7%" },
            { value: "0", label: "0% (exempt)" },
          ]}
        />
        <TextField label="Invoice on day of the month" name="day_of_month" type="number" min={1} max={28} required defaultValue={v("day_of_month") || "1"} error={e.day_of_month} />
        <TextField label="Payment terms (days)" name="due_days" type="number" min={0} max={120} defaultValue={v("due_days") || "15"} error={e.due_days} />
        <TextField label="First month" name="starts_on" type="date" required defaultValue={v("starts_on")} error={e.starts_on} />
        <TextField label="Last month (optional)" name="ends_on" type="date" defaultValue={v("ends_on")} error={e.ends_on} />
        <SelectField
          label="Language"
          name="language"
          defaultValue={v("language") || "es"}
          options={[
            { value: "es", label: "Español" },
            { value: "en", label: "English" },
          ]}
        />
      </div>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="active" defaultChecked={defaults.active ?? true} />
        Active (creates a draft invoice each month)
      </label>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending} pendingLabel="Saving…">
          {retainerId ? "Save retainer" : "Add retainer"}
        </SubmitButton>
        <ButtonLink href="/invoices/retainers" variant="ghost">
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}

export function InvoiceDetailsForm({ defaults }: { defaults: Record<"legal_name" | "tax_id" | "address" | "payment_instructions", string> }) {
  const [state, formAction] = useActionState(saveInvoiceDetailsAction, undefined);
  const v = (k: keyof typeof defaults) => state?.values?.[k] ?? defaults[k];
  const e = state?.errors ?? {};
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Legal name" name="legal_name" defaultValue={v("legal_name")} error={e.legal_name} placeholder="Güfi, S.A." />
        <TextField label="RUC / tax ID" name="tax_id" defaultValue={v("tax_id")} error={e.tax_id} placeholder="155XXXXXX-2-2020 DV 00" />
      </div>
      <TextArea label="Address" name="address" rows={2} defaultValue={v("address")} error={e.address} />
      <TextArea
        label="Payment instructions"
        name="payment_instructions"
        rows={4}
        defaultValue={v("payment_instructions")}
        error={e.payment_instructions}
        placeholder={"Banco General · Cuenta corriente 00-00-00-000000-0\nYappy: @gufi"}
        hint="Printed on every invoice with a balance due."
      />
      <SubmitButton variant="secondary" pendingLabel="Saving…">
        Save invoice details
      </SubmitButton>
    </form>
  );
}
