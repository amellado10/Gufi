"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Send, Trash } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { lineTotalCents, parseQuantity } from "@/features/proposals/model";
import { parseMoneyToCents } from "@/features/pipeline/model";
import { issueInvoiceAction, saveDraftAction } from "./actions";
import { draftTotals, type DraftPayload } from "./model";

type Option = { value: string; label: string };
type Line = { key: string; description: string; quantity: string; unit_price: string };
export type DraftInitial = Omit<DraftPayload, "items" | "client_note" | "internal_note"> & {
  client_note: string;
  internal_note: string;
  items: Omit<Line, "key">[];
};

let seq = 0;
const k = () => `line-${++seq}`;
const input = "w-full rounded-md border border-input bg-card px-2.5 text-sm placeholder:text-muted-foreground/70 focus-visible:border-brand aria-[invalid=true]:border-status-critical";
const label = "mb-1 block text-xs font-semibold text-muted-foreground";

export function InvoiceEditor({
  invoiceId,
  initial,
  clients,
  projects,
  currency,
  today,
}: {
  invoiceId: string;
  initial: DraftInitial;
  clients: Option[];
  projects: (Option & { clientId: string })[];
  currency: string;
  today: string;
}) {
  const router = useRouter();
  const [v, setV] = useState(() => ({ ...initial }));
  const [lines, setLines] = useState<Line[]>(() =>
    initial.items.length ? initial.items.map((i) => ({ ...i, key: k() })) : [{ key: k(), description: "", quantity: "1", unit_price: "" }],
  );
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string; issues?: { path: (string | number)[]; message: string }[] } | null>(null);
  const [saving, startSaving] = useTransition();
  const [issuing, startIssuing] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const money = (c: number) => formatMoney({ cents: c, currency });
  const t = draftTotals(lines, v.tax_rate_bps);
  const issueFor = (path: (string | number)[]) => status?.issues?.find((i) => i.path.join(".") === path.join("."))?.message;
  const clientProjects = projects.filter((p) => p.clientId === v.client_id);
  const clientName = clients.find((c) => c.value === v.client_id)?.label ?? "the client";

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = <K extends keyof typeof v>(key: K, value: (typeof v)[K]) => {
    setV((x) => ({ ...x, [key]: value }));
    setDirty(true);
  };
  const setLine = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setDirty(true);
  };
  const move = (i: number, by: number) => {
    setLines((ls) => {
      const next = [...ls];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x);
      return next;
    });
    setDirty(true);
  };

  const payload = (): DraftPayload => ({ ...v, items: lines.filter((l) => l.description.trim() || l.unit_price.trim()).map(({ description, quantity, unit_price }) => ({ description, quantity, unit_price })) });

  const save = () =>
    new Promise<boolean>((resolve) =>
      startSaving(async () => {
        const res = await saveDraftAction(invoiceId, payload());
        if (res.ok) {
          setDirty(false);
          setStatus({ tone: "ok", text: "Draft saved." });
          router.refresh();
        } else setStatus({ tone: "error", text: res.message, issues: res.issues });
        resolve(res.ok);
      }),
    );

  const issue = () =>
    startIssuing(async () => {
      if (!(await save())) {
        dialog.current?.close();
        return;
      }
      const res = await issueInvoiceAction(invoiceId);
      dialog.current?.close();
      if (res.ok) router.refresh();
      else setStatus({ tone: "error", text: res.message });
    });

  return (
    <div className="space-y-6">
      {status && (
        <p role={status.tone === "ok" ? "status" : "alert"} className={`rounded-md border px-3 py-2 text-sm ${status.tone === "ok" ? "border-status-good/20 bg-status-good/8 text-status-good" : "border-status-critical/20 bg-status-critical/8 text-status-critical"}`}>
          {status.text}
        </p>
      )}

      <section className="grid gap-4 rounded-lg border border-border bg-card p-5 shadow-card sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className={label} htmlFor="inv-client">
            Client <span aria-hidden className="text-primary">*</span>
          </label>
          <select
            id="inv-client"
            className={`${input} h-10`}
            value={v.client_id}
            onChange={(e) => {
              set("client_id", e.target.value);
              set("project_id", "");
            }}
            aria-invalid={Boolean(issueFor(["client_id"]))}
          >
            {clients.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="inv-project">
            Project
          </label>
          <select id="inv-project" className={`${input} h-10`} value={v.project_id ?? ""} onChange={(e) => set("project_id", e.target.value)}>
            <option value="">No project</option>
            {clientProjects.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={label} htmlFor="inv-lang">
              Language
            </label>
            <select id="inv-lang" className={`${input} h-10`} value={v.language} onChange={(e) => set("language", e.target.value as "es" | "en")}>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          </div>
          <div>
            <label className={label} htmlFor="inv-tax">
              ITBMS
            </label>
            <select id="inv-tax" className={`${input} h-10`} value={v.tax_rate_bps} onChange={(e) => set("tax_rate_bps", Number(e.target.value) as 0 | 700)}>
              <option value={700}>7%</option>
              <option value={0}>0% (exempt)</option>
            </select>
          </div>
        </div>
        <div>
          <label className={label} htmlFor="inv-issue">
            Issue date
          </label>
          <input id="inv-issue" type="date" className={`${input} h-10`} value={v.issue_date ?? ""} onChange={(e) => set("issue_date", e.target.value)} />
          <p className="mt-1 text-xs text-muted-foreground">Empty = the day you issue it.</p>
        </div>
        <div>
          <label className={label} htmlFor="inv-due">
            Due date
          </label>
          <input id="inv-due" type="date" className={`${input} h-10`} value={v.due_date ?? ""} min={v.issue_date || today} onChange={(e) => set("due_date", e.target.value)} aria-invalid={Boolean(issueFor(["due_date"]))} />
          {issueFor(["due_date"]) ? <p className="mt-1 text-xs text-status-critical">{issueFor(["due_date"])}</p> : <p className="mt-1 text-xs text-muted-foreground">Empty = due on the issue date.</p>}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card shadow-card">
        <h2 className="border-b border-border px-5 py-3 text-sm font-bold">Lines</h2>
        <ul className="divide-y divide-border">
          {lines.map((l, i) => {
            const q = parseQuantity(l.quantity);
            const p = parseMoneyToCents(l.unit_price);
            const total = q !== "invalid" && p !== "invalid" && p !== null ? lineTotalCents(p, q) : null;
            return (
              <li key={l.key} className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_6rem_9rem_7rem_auto] sm:items-end">
                <div>
                  <label className={label} htmlFor={`${l.key}-d`}>
                    Description
                  </label>
                  <input
                    id={`${l.key}-d`}
                    className={`${input} h-10`}
                    value={l.description}
                    onChange={(e) => setLine(l.key, { description: e.target.value })}
                    placeholder="Shopify theme development"
                    aria-invalid={Boolean(issueFor(["items", i, "description"]))}
                  />
                </div>
                <div>
                  <label className={label} htmlFor={`${l.key}-q`}>
                    Qty
                  </label>
                  <input id={`${l.key}-q`} inputMode="decimal" className={`${input} tabular h-10 text-right`} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} aria-invalid={Boolean(issueFor(["items", i, "quantity"]))} />
                </div>
                <div>
                  <label className={label} htmlFor={`${l.key}-p`}>
                    Unit price
                  </label>
                  <input id={`${l.key}-p`} inputMode="decimal" className={`${input} tabular h-10 text-right`} value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} placeholder="0.00" aria-invalid={Boolean(issueFor(["items", i, "unit_price"]))} />
                </div>
                <p className="tabular flex h-10 items-center justify-end text-sm font-semibold">{total !== null ? money(total) : "—"}</p>
                <div className="flex h-10 items-center gap-1">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-1.5 hover:bg-accent disabled:opacity-30" aria-label={`Move line ${i + 1} up`}>
                    <ArrowUp aria-hidden className="size-4" />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === lines.length - 1} className="rounded p-1.5 hover:bg-accent disabled:opacity-30" aria-label={`Move line ${i + 1} down`}>
                    <ArrowDown aria-hidden className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLines((ls) => ls.filter((x) => x.key !== l.key));
                      setDirty(true);
                    }}
                    className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-status-critical"
                    aria-label={`Remove line ${i + 1}`}
                  >
                    <Trash aria-hidden className="size-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-border px-5 py-4">
          <button
            type="button"
            onClick={() => {
              setLines((ls) => [...ls, { key: k(), description: "", quantity: "1", unit_price: "" }]);
              setDirty(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-sm font-semibold hover:bg-accent"
          >
            <Plus aria-hidden className="size-4" /> Add a line
          </button>
          <dl className="tabular w-64 space-y-1 text-sm">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{money(t.subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>ITBMS {v.tax_rate_bps / 100}%</dt>
              <dd>{money(t.tax)}</dd>
            </div>
            <div className="flex justify-between border-t border-border pt-1 text-base font-bold">
              <dt>Total</dt>
              <dd>{money(t.total)}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="inv-note">
            Note to the client
          </label>
          <textarea id="inv-note" rows={3} className={`${input} py-2`} value={v.client_note} onChange={(e) => set("client_note", e.target.value)} placeholder="Thank you for your business!" />
          <p className="mt-1 text-xs text-muted-foreground">Printed on the invoice.</p>
        </div>
        <div>
          <label className={label} htmlFor="inv-internal">
            Internal note
          </label>
          <textarea id="inv-internal" rows={3} className={`${input} py-2`} value={v.internal_note} onChange={(e) => set("internal_note", e.target.value)} />
          <p className="mt-1 text-xs text-muted-foreground">Only admins and finance see it. Never on the invoice.</p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={saving || issuing} className="inline-flex h-10 items-center rounded-md border border-border-strong bg-card px-4 text-sm font-semibold hover:bg-accent disabled:opacity-60">
          {saving && !issuing ? "Saving…" : dirty ? "Save draft" : "Saved"}
        </button>
        <button
          type="button"
          onClick={() => dialog.current?.showModal()}
          disabled={t.total <= 0 || saving || issuing}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-card hover:bg-primary-hover disabled:opacity-60"
        >
          <Send aria-hidden className="size-4" /> Issue invoice
        </button>
        {t.total <= 0 && <span className="text-xs text-muted-foreground">Add a line with an amount to issue it.</span>}
      </div>

      <dialog ref={dialog} aria-labelledby="issue-title" className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-border bg-card p-0 text-foreground shadow-pop backdrop:bg-[#3d1426]/25">
        <div className="p-5">
          <h2 id="issue-title" className="text-base font-bold">
            Issue this invoice for {money(t.total)}?
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            It gets the next invoice number and a client link for {clientName}. After that it&apos;s locked: to fix a mistake you void it and create a new one. Nothing is sent until you
            choose to send it.
          </p>
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <button type="button" onClick={() => dialog.current?.close()} className="h-10 rounded-md px-4 text-sm font-semibold hover:bg-accent">
            Cancel
          </button>
          <button type="button" onClick={issue} disabled={issuing} className="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60">
            {issuing ? "Issuing…" : "Issue invoice"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
