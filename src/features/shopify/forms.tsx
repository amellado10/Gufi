"use client";

import { useActionState, useState, useTransition } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage, SelectField, TextArea, TextField } from "@/components/ui/form";
import { useSubmitWithoutReset } from "@/components/ui/use-submit";
import { refreshNowAction, saveStoreAction } from "./actions";
import { BUSINESS_MODELS, PLANS, STOREFRONTS } from "./model";

type StoreDefaults = Partial<Record<"client_id" | "domain" | "plan" | "markets" | "business_model" | "storefront" | "theme_name" | "apps" | "api_version" | "custom_apps" | "goals" | "notes", string>>;

export function StoreForm({ storeId, clients, defaults, lockClient }: { storeId: string | null; clients: { value: string; label: string }[]; defaults: StoreDefaults; lockClient?: boolean }) {
  const [state, formAction] = useActionState(saveStoreAction.bind(null, storeId), undefined);
  const { onSubmit, pending } = useSubmitWithoutReset(formAction);
  const v = (k: keyof StoreDefaults) => state?.values?.[k] ?? defaults[k] ?? "";
  const e = state?.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <FormMessage state={state} />
      {lockClient ? (
        <input type="hidden" name="client_id" value={defaults.client_id} />
      ) : (
        <SelectField label="Client" name="client_id" required defaultValue={v("client_id")} error={e.client_id} options={clients} placeholder="Choose a client" />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Store domain" name="domain" required defaultValue={v("domain")} error={e.domain} placeholder="brand.com or brand.myshopify.com" />
        <SelectField label="Shopify plan" name="plan" defaultValue={v("plan") || "unknown"} options={[...PLANS]} />
        <TextField label="Markets (countries)" name="markets" defaultValue={v("markets")} error={e.markets} placeholder="PA, CR, CO, US" hint="2-letter country codes, separated by commas." />
        <SelectField label="Business model" name="business_model" defaultValue={v("business_model") || "unknown"} options={[...BUSINESS_MODELS]} />
        <SelectField label="Storefront" name="storefront" defaultValue={v("storefront") || "unknown"} options={[...STOREFRONTS]} />
        <TextField label="Theme" name="theme_name" defaultValue={v("theme_name")} error={e.theme_name} placeholder="Dawn 15, custom theme…" />
        <TextField label="Admin API version used" name="api_version" defaultValue={v("api_version")} error={e.api_version} placeholder="2026-10" hint="Of the store's custom apps/integrations, if any." />
      </div>
      <TextArea label="Key apps" name="apps" rows={2} defaultValue={v("apps")} error={e.apps} placeholder="Klaviyo, Judge.me, ReCharge…" hint="One per line or separated by commas." />
      <TextArea label="Custom apps & integrations" name="custom_apps" rows={2} defaultValue={v("custom_apps")} error={e.custom_apps} placeholder="ERP sync (SAP B1), custom checkout extension…" />
      <TextArea label="Client goals" name="goals" rows={2} defaultValue={v("goals")} error={e.goals} placeholder="Grow B2B wholesale, launch in Costa Rica, improve mobile conversion…" />
      <TextArea label="Notes" name="notes" rows={2} defaultValue={v("notes")} error={e.notes} />
      <p className="text-xs text-muted-foreground">Leave anything you don&apos;t know as unknown: Güfi AI won&apos;t assume features the store doesn&apos;t have.</p>
      <SubmitButton pending={pending} pendingLabel="Saving…" variant="secondary">
        Save store profile
      </SubmitButton>
    </form>
  );
}

export function RefreshNow() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setResult(await refreshNowAction()))}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-[13px] font-semibold hover:bg-accent disabled:opacity-60"
      >
        <RefreshCw aria-hidden className={`size-3.5 ${pending ? "animate-spin motion-reduce:animate-none" : ""}`} />
        {pending ? "Refreshing… (up to a few minutes)" : "Refresh now"}
      </button>
      {result && (
        <span role="status" className={`text-[13px] ${result.ok ? "text-status-good" : "text-status-warning"}`}>
          {result.message}
        </span>
      )}
    </div>
  );
}

export function CopyText({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="inline-flex h-7 items-center gap-1 rounded-md border border-border-strong bg-card px-2.5 text-xs font-semibold hover:bg-accent"
    >
      {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      {copied ? "Copied" : label}
    </button>
  );
}
