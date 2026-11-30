"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage, SelectField, TextArea, TextField } from "@/components/ui/form";
import { useSubmitWithoutReset } from "@/components/ui/use-submit";
import { requestBlueprintAction, savePlaybookAction } from "./blueprint-actions";
import { BUDGETS } from "./blueprint-model";

type BriefDefaults = Partial<Record<"client_id" | "sells" | "catalog" | "orders" | "markets" | "channels" | "current_platform" | "integrations" | "fulfilment" | "special" | "budget" | "timeline" | "goals" | "constraints", string>>;

export function BriefForm({ clients, defaults }: { clients: { value: string; label: string }[]; defaults: BriefDefaults }) {
  const [state, formAction] = useActionState(requestBlueprintAction, undefined);
  const { onSubmit, pending } = useSubmitWithoutReset(formAction);
  const v = (k: keyof BriefDefaults) => state?.values?.[k] ?? defaults[k] ?? "";
  const e = state?.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <SelectField label="Client" name="client_id" required defaultValue={v("client_id")} error={e.client_id} options={clients} placeholder="Choose a client" />
      <TextArea label="What they sell" name="sells" required rows={2} defaultValue={v("sells")} error={e.sells} placeholder="Prescription glasses and sunglasses, own brand + international brands" />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Catalog" name="catalog" defaultValue={v("catalog")} error={e.catalog} placeholder="≈1,200 SKUs, colour/size variants" />
        <TextField label="Orders & order value" name="orders" defaultValue={v("orders")} error={e.orders} placeholder="600/month now, 2,000 target; AOV $120" />
        <TextField label="Markets & languages" name="markets" defaultValue={v("markets")} error={e.markets} placeholder="Panama, Costa Rica; Spanish + English" />
        <TextField label="Current platform" name="current_platform" defaultValue={v("current_platform")} error={e.current_platform} placeholder="WooCommerce, new store…" />
        <TextField label="Timeline" name="timeline" defaultValue={v("timeline")} error={e.timeline} placeholder="Launch in 3 months" />
        <SelectField label="Budget" name="budget" defaultValue={v("budget") || "standard"} options={[...BUDGETS]} />
      </div>
      <TextArea label="Sales channels" name="channels" rows={2} defaultValue={v("channels")} error={e.channels} placeholder="Online, 3 physical stores, Instagram/TikTok, marketplaces, wholesale to opticians…" />
      <TextArea label="Integrations" name="integrations" rows={2} defaultValue={v("integrations")} error={e.integrations} placeholder="ERP (SAP B1), POS, 3PL, CRM, accounting…" />
      <TextArea label="Fulfilment" name="fulfilment" rows={2} defaultValue={v("fulfilment")} error={e.fulfilment} placeholder="Own warehouse, 3PL, couriers, store pickup…" />
      <TextArea label="Special requirements" name="special" rows={2} defaultValue={v("special")} error={e.special} placeholder="Subscriptions, bundles, personalization, prescriptions, appointments, pre-orders…" />
      <TextArea label="Goals" name="goals" required rows={3} defaultValue={v("goals")} error={e.goals} placeholder="Unify online + store inventory, grow wholesale, fewer chargebacks…" />
      <TextArea label="Constraints & notes" name="constraints" rows={2} defaultValue={v("constraints")} error={e.constraints} />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={pending} pendingLabel="Starting…">
          Research and write the blueprint
        </SubmitButton>
        <span className="text-xs text-muted-foreground">Takes about 3 minutes and ≈$1–1.50 of AI usage. Searches never include the client&apos;s name.</span>
      </div>
    </form>
  );
}

export const PLAYBOOK_TEMPLATE = `## Preferred apps
- Email & SMS:
- Reviews:
- Search & filters:
- Subscriptions:
- Loyalty:

## Themes & storefront
-

## Analytics & tracking (always)
-

## Payments & partners we work with (Panama / LatAm)
-

## Standards for every launch
-

## Avoid
-
`;

export function PlaybookForm({ content, canEdit }: { content: string; canEdit: boolean }) {
  const [state, formAction] = useActionState(savePlaybookAction, undefined);
  return (
    <form action={formAction} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <TextArea
        label="Güfi Shopify playbook"
        name="content"
        rows={14}
        defaultValue={state?.values?.content ?? (content || PLAYBOOK_TEMPLATE)}
        error={state?.errors?.content}
        disabled={!canEdit}
        hint="Every store blueprint follows this, unless research shows it's impossible for a client (then it says why)."
      />
      {canEdit && (
        <SubmitButton variant="secondary" pendingLabel="Saving…">
          Save playbook
        </SubmitButton>
      )}
    </form>
  );
}

// Refresh the page while a blueprint is being researched.
export function AutoRefresh({ every = 8000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
