import type { Metadata } from "next";
import Link from "next/link";
import { ShoppingBag, Store, TriangleExclamationPoint } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { formatDay, formatMoment, todayIn } from "@/lib/format";
import { CopyText, RefreshNow, StoreForm } from "@/features/shopify/forms";
import { isStale, KIND_LABEL, MATCH_STATUS, PLANS, URGENCY, type MatchStatus } from "@/features/shopify/model";
import { actionRequired, getFreshness, listBriefings, listMatches, listStores, listUpdates } from "@/features/shopify/queries";
import { Compass } from "lucide-react";
import { AiLabel, UpdateItem, UrgencyBadge } from "@/features/shopify/views";
import { setMatchStatusAction } from "@/features/shopify/actions";
import { isStuck } from "@/features/shopify/blueprint-model";
import { listBlueprints } from "@/features/shopify/queries";
import { ButtonLink } from "@/components/ui/button";
import { clientOptions } from "@/features/clients/queries";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Shopify intelligence" };
export const maxDuration = 300; // "Refresh now" runs the job from this page

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ShopifyPage({ searchParams }: PageProps<"/shopify">) {
  const ws = await requireWorkspace();
  const params = await searchParams;
  const manager = ws.role === "admin" || ws.role === "project_manager";
  const sales = manager || ws.role === "marketing";
  const tabs = [
    { key: "updates", label: "Updates" },
    ...(sales ? [{ key: "blueprints", label: "Store blueprints" }] : []),
    ...(manager ? [{ key: "opportunities", label: "Opportunities" }] : []),
    { key: "stores", label: "Stores" },
    { key: "briefings", label: "Briefings" },
  ];
  const tab = tabs.find((t) => t.key === one(params.tab))?.key ?? "updates";
  const today = todayIn(ws.organization.timezone);
  const tz = ws.organization.timezone;

  const [fresh, critical, matches] = await Promise.all([getFreshness(), actionRequired(), manager ? listMatches(ws.organization.id) : Promise.resolve([])]);
  const stale = isStale(fresh.lastSuccess);
  const matchCount = new Map<string, number>();
  for (const m of matches) if (m.status !== "dismissed") matchCount.set(m.update_id, (matchCount.get(m.update_id) ?? 0) + 1);
  const chip = "rounded-md px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-pink-100 aria-[current=page]:text-foreground";
  const filter = { source: one(params.source), urgency: one(params.urgency), kind: one(params.kind), mine: one(params.mine) === "1" };
  const q = (patch: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    const merged = { tab, source: filter.source, urgency: filter.urgency, kind: filter.kind, mine: filter.mine ? "1" : undefined, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) sp.set(k, v);
    return `/shopify?${sp}`;
  };

  return (
    <>
      <PageHeader
        title="Shopify intelligence"
        description="Shopify's official changelogs, read daily and explained by Güfi AI, matched against your clients' stores. Everything here is a draft for your team to review."
      />

      {/* Freshness: failures and stale data are never hidden */}
      <div className={`mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-4 py-3 text-sm ${stale || fresh.last?.status === "failed" ? "border-status-critical/30 bg-status-critical/5" : "border-border bg-card"}`}>
        {stale || fresh.last?.status === "failed" ? (
          <TriangleExclamationPoint aria-hidden className="size-4 shrink-0 text-status-critical" />
        ) : (
          <ShoppingBag aria-hidden className="size-4 shrink-0 text-brand" />
        )}
        <p className="min-w-60 flex-1">
          {fresh.lastSuccess ? (
            <>
              Last refreshed <span className="font-semibold">{formatMoment(fresh.lastSuccess, tz)}</span> · {fresh.updates} updates from the merchant and developer changelogs
            </>
          ) : (
            <span className="font-semibold">Not refreshed yet.</span>
          )}
          {stale && fresh.lastSuccess && <span className="font-semibold text-status-critical"> · more than 36 hours old</span>}
          {fresh.last?.status === "failed" || fresh.last?.status === "partial" ? (
            <span className="block text-[13px] text-status-critical">Last run {fresh.last.status === "failed" ? "failed" : "had problems"}: {fresh.last.error?.slice(0, 200)}</span>
          ) : null}
        </p>
        {ws.role === "admin" && <RefreshNow />}
      </div>

      {critical.length > 0 && (
        <Card title={`Action required · ${critical.length}`} description="Breaking changes, deprecations and security items from the last 60 days, as classified by Güfi AI. Check the official source." padded={false} className="mb-6">
          <ul className="divide-y divide-border">
            {critical.slice(0, 6).map((u) => (
              <li key={u.id}>
                <Link href={`/shopify/updates/${u.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm hover:bg-muted">
                  <UrgencyBadge urgency="critical" />
                  <span className="min-w-0 flex-1 font-semibold">{u.title}</span>
                  {u.analysis?.deadline && <span className="tabular text-[13px] font-semibold text-status-critical">Deadline {u.analysis.deadline}</span>}
                  <span className="tabular text-xs text-muted-foreground">{formatDay(u.published_at.slice(0, 10), today)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <nav aria-label="Sections" className="mb-4 inline-flex flex-wrap gap-1 rounded-lg border border-border bg-card p-1">
        {tabs.map((t) => (
          <Link key={t.key} href={`/shopify?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={chip}>
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "updates" && <UpdatesTab filter={filter} q={q} today={today} matchCount={matchCount} manager={manager} />}
      {tab === "blueprints" && sales && <BlueprintsTab organizationId={ws.organization.id} tz={tz} />}
      {tab === "opportunities" && manager && <OpportunitiesTab matches={matches} today={today} />}
      {tab === "stores" && <StoresTab organizationId={ws.organization.id} manager={manager} />}
      {tab === "briefings" && <BriefingsTab organizationId={ws.organization.id} />}
    </>
  );
}

async function UpdatesTab({
  filter,
  q,
  today,
  matchCount,
  manager,
}: {
  filter: { source?: string; urgency?: string; kind?: string; mine: boolean };
  q: (p: Record<string, string | undefined>) => string;
  today: string;
  matchCount: Map<string, number>;
  manager: boolean;
}) {
  const updates = await listUpdates({ source: filter.source, urgency: filter.urgency, kind: filter.kind, ids: filter.mine ? [...matchCount.keys()] : undefined });
  const pill = (active: boolean) => `rounded-full border px-3 py-1 text-[13px] font-medium ${active ? "border-primary/40 bg-pink-100" : "border-border bg-card text-muted-foreground hover:text-foreground"}`;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <Link href={q({ source: undefined })} className={pill(!filter.source)}>
          All sources
        </Link>
        <Link href={q({ source: "merchant" })} className={pill(filter.source === "merchant")}>
          Merchant
        </Link>
        <Link href={q({ source: "developer" })} className={pill(filter.source === "developer")}>
          Developer
        </Link>
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        {(Object.keys(URGENCY) as (keyof typeof URGENCY)[]).map((u) => (
          <Link key={u} href={q({ urgency: filter.urgency === u ? undefined : u })} className={pill(filter.urgency === u)}>
            {URGENCY[u].label}
          </Link>
        ))}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        {["breaking", "deprecation", "security", "feature"].map((k) => (
          <Link key={k} href={q({ kind: filter.kind === k ? undefined : k })} className={pill(filter.kind === k)}>
            {KIND_LABEL[k]}
          </Link>
        ))}
        {manager && (
          <>
            <span aria-hidden className="mx-1 h-5 w-px bg-border" />
            <Link href={q({ mine: filter.mine ? undefined : "1" })} className={pill(filter.mine)}>
              Affects our clients
            </Link>
          </>
        )}
      </div>
      <Card padded={false}>
        {updates.length === 0 ? (
          <EmptyState icon={ShoppingBag} title="No updates here">
            Updates appear after the first daily refresh. Try other filters.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {updates.map((u) => (
              <UpdateItem key={u.id} u={u} today={today} matches={matchCount.get(u.id)} />
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function OpportunitiesTab({ matches, today }: { matches: Awaited<ReturnType<typeof listMatches>>; today: string }) {
  const rank = { high: 3, medium: 2, low: 1 } as const;
  const open = matches.filter((m) => m.status !== "dismissed" && m.status !== "done").sort((a, b) => rank[b.relevance] - rank[a.relevance] || b.created_at.localeCompare(a.created_at));
  const closed = matches.filter((m) => m.status === "dismissed" || m.status === "done");
  if (!matches.length) {
    return (
      <Card>
        <EmptyState icon={Store} title="No client opportunities yet">
          Add your clients&apos; Shopify store profiles (Stores tab). Each daily refresh checks new updates against them.
        </EmptyState>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <AiLabel /> Matches, effort and client value are estimates. Confirm eligibility in the official source before contacting a client.
      </p>
      <Card padded={false}>
        <ul className="divide-y divide-border">
          {[...open, ...closed].map((m) => (
            <li key={m.id} className={`px-5 py-4 ${m.status === "dismissed" ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Badge tone={m.relevance === "high" ? "critical" : m.relevance === "medium" ? "warning" : "neutral"}>{m.relevance} relevance</Badge>
                <span className="font-semibold">{m.store?.client?.name}</span>
                <span className="text-xs text-muted-foreground">{m.store?.domain}</span>
                <Badge tone="neutral">{MATCH_STATUS[m.status]}</Badge>
                <span className="tabular ml-auto text-xs text-muted-foreground">{formatDay(m.created_at.slice(0, 10), today)}</span>
              </div>
              <Link href={`/shopify/updates/${m.update_id}`} className="mt-1 block text-sm font-medium text-link hover:underline">
                {m.update?.title}
              </Link>
              {m.opportunity && <p className="mt-1 text-sm">{m.opportunity}</p>}
              <p className="mt-1 text-xs text-muted-foreground">
                {[m.effort_estimate, m.value_estimate].filter(Boolean).join(" · ")}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {m.outreach_es && <CopyText text={m.outreach_es} label="Copy message (ES)" />}
                {m.outreach_en && <CopyText text={m.outreach_en} label="Copy message (EN)" />}
                {(["reviewing", "proposed", "done", "dismissed"] as MatchStatus[])
                  .filter((s) => s !== m.status)
                  .map((s) => (
                    <form key={s} action={setMatchStatusAction.bind(null, m.id, s)}>
                      <button type="submit" className="h-7 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
                        Mark {MATCH_STATUS[s].toLowerCase()}
                      </button>
                    </form>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

async function StoresTab({ organizationId, manager }: { organizationId: string; manager: boolean }) {
  const [stores, clients] = await Promise.all([listStores(organizationId), manager ? clientOptions(organizationId) : Promise.resolve([])]);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] [&>*]:min-w-0">
      <Card title="Client stores" description="What Güfi AI checks each update against. Unknown fields stay unknown." padded={false}>
        {stores.length === 0 ? (
          <EmptyState icon={Store} title="No store profiles yet">
            {manager ? "Add one for each client on Shopify (form on the right, or on the client's page)." : "Admins and project managers add store profiles."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {stores.map((s) => (
              <li key={s.id}>
                <Link href={`/clients/${s.client_id}#shopify`} className="block px-5 py-3 hover:bg-muted">
                  <span className="flex flex-wrap items-center gap-x-3">
                    <span className="font-semibold">{s.client?.name}</span>
                    <span className="text-sm text-muted-foreground">{s.domain}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {PLANS.find((p) => p.value === s.plan)?.label ?? s.plan} · {s.markets.length ? s.markets.join(", ") : "markets unknown"} · {s.business_model === "unknown" ? "model unknown" : s.business_model.toUpperCase()} ·{" "}
                    {s.storefront === "unknown" ? "storefront unknown" : s.storefront}
                    {s.apps.length ? ` · ${s.apps.length} app${s.apps.length === 1 ? "" : "s"}` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {manager && (
        <Card title="Add a store">
          {clients.length ? (
            <StoreForm storeId={null} clients={clients.map((c) => ({ value: c.id, label: c.name }))} defaults={{}} />
          ) : (
            <p className="text-sm text-muted-foreground">Add a client first.</p>
          )}
        </Card>
      )}
    </div>
  );
}

async function BriefingsTab({ organizationId }: { organizationId: string }) {
  const briefings = await listBriefings(organizationId);
  if (!briefings.length) {
    return (
      <Card>
        <EmptyState icon={ShoppingBag} title="No briefings yet">
          The first weekly briefing is written on the first refresh of the week once updates have been analysed.
        </EmptyState>
      </Card>
    );
  }
  return (
    <div className="space-y-6">
      {briefings.map((b) => (
        <Card key={b.id} title={`Week of ${b.week_start}`} description={`${b.content.updates} updates from ${b.content.period.from} to ${b.content.period.to}`}>
          <div className="space-y-4 text-sm">
            <AiLabel />
            <p className="text-base font-semibold">{b.content.headline}</p>
            <p className="leading-relaxed">{b.content.summary}</p>
            {b.content.action_required.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-status-critical">Action required</p>
                <ul className="space-y-1">
                  {b.content.action_required.map((a) => (
                    <li key={a.update_id}>
                      <Link href={`/shopify/updates/${a.update_id}`} className="font-medium text-link hover:underline">
                        {a.title}
                      </Link>{" "}
                      — {a.action}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {b.content.highlights.length > 0 && (
              <div>
                <p className="mb-1 font-semibold">Highlights</p>
                <ul className="space-y-1">
                  {b.content.highlights.map((h) => (
                    <li key={h.update_id}>
                      <Link href={`/shopify/updates/${h.update_id}`} className="font-medium text-link hover:underline">
                        {h.title}
                      </Link>{" "}
                      — {h.why}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}

async function BlueprintsTab({ organizationId, tz }: { organizationId: string; tz: string }) {
  const blueprints = await listBlueprints(organizationId);
  const state = (b: (typeof blueprints)[number]) =>
    isStuck(b.status, b.created_at) || b.status === "failed"
      ? { label: "Failed", tone: "critical" as const }
      : b.status === "ready"
        ? { label: "Ready", tone: "good" as const }
        : { label: "Researching…", tone: "info" as const };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          The Shopify brain: from a client&apos;s specs, Güfi AI researches Shopify&apos;s official sites and local providers and writes a cited setup plan (plan, theme, payments, markets, apps, roadmap, launch checklist), following the Güfi playbook in Settings.
        </p>
        <ButtonLink href="/shopify/blueprints/new">
          <Compass aria-hidden className="size-4" /> New blueprint
        </ButtonLink>
      </div>
      <Card padded={false}>
        {blueprints.length === 0 ? (
          <EmptyState icon={Compass} title="No blueprints yet">
            Start one for a prospect or client: it takes about 3 minutes.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {blueprints.map((b) => {
              const st = state(b);
              return (
                <li key={b.id}>
                  <Link href={`/shopify/blueprints/${b.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm hover:bg-muted">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{b.client?.name}</span>
                      {b.content?.summary && <span className="line-clamp-1 block text-xs text-muted-foreground">{b.content.summary}</span>}
                    </span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <span className="tabular text-xs text-muted-foreground">{formatMoment(b.created_at, tz)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
