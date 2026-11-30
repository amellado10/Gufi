import type { Metadata } from "next";
import Link from "next/link";
import { Building, CalendarClock, FolderKanban, Plus, Sparkles, TriangleExclamationPoint, Wallet } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/roles";
import { daysBetween, formatDay, longDay, todayIn } from "@/lib/format";
import { getOverview } from "@/features/overview/queries";
import { getCompanySnapshot } from "@/features/finance/queries";
import { followUpState, weightedValue } from "@/features/pipeline/model";
import { listDeals, listStages } from "@/features/pipeline/queries";
import { dueGroup } from "@/features/tasks/model";
import { listTasksFor } from "@/features/tasks/queries";
import { formatMoneyWhole } from "@/lib/money";
import { PROJECT_STATUS } from "@/features/projects/status";
import { listMatches } from "@/features/shopify/queries";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Overview" };

function Stat({ label, value, hint, href, tone }: { label: string; value: number; hint: string; href: string; tone?: "critical" }) {
  return (
    <Link href={href} className="group rounded-lg border border-border bg-card p-5 shadow-card transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-pop">
      <p className="text-[13px] font-semibold text-muted-foreground">{label}</p>
      <p className={`tabular display mt-2 text-[32px] font-bold leading-none ${tone === "critical" && value > 0 ? "text-status-critical" : ""}`}>
        {value.toLocaleString("en-US")}
      </p>
      <p className="mt-2 text-xs text-muted-foreground group-hover:text-link">{hint}</p>
    </Link>
  );
}

export default async function OverviewPage() {
  const ws = await requireWorkspace();
  const today = todayIn(ws.organization.timezone);
  const seesPipeline = can(ws.role, "pipeline:read");
  const manager = ws.role === "admin" || ws.role === "project_manager";
  const [o, money, stages, deals, myTasks, shopifyMatches] = await Promise.all([
    getOverview(ws.organization.id, today),
    can(ws.role, "finance:read") ? getCompanySnapshot(ws.organization.id) : Promise.resolve(null),
    seesPipeline ? listStages(ws.organization.id) : Promise.resolve([]),
    seesPipeline ? listDeals(ws.organization.id) : Promise.resolve([]),
    listTasksFor(ws.organization.id, { userId: ws.user.id }),
    manager ? listMatches(ws.organization.id) : Promise.resolve([]),
  ]);
  // Critical Shopify updates (breaking, deprecations, security) that affect a client store.
  const shopifyCritical = shopifyMatches.filter((m) => m.update?.urgency === "critical" && (m.status === "new" || m.status === "reviewing"));
  const dueTasks = myTasks
    .filter((t) => ["overdue", "today", "week"].includes(dueGroup(t.due_date, today)))
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
  const stageById = new Map(stages.map((st) => [st.id, st]));
  const openDeals = deals.filter((d) => stageById.get(d.stage_id)?.kind === "open");
  const dueDeals = openDeals
    .filter((d) => ["overdue", "today"].includes(followUpState(d.next_follow_up_on, today)))
    .sort((a, b) => (a.next_follow_up_on ?? "").localeCompare(b.next_follow_up_on ?? ""));
  const whole = (cents: number) => formatMoneyWhole({ cents, currency: ws.organization.default_currency });
  const firstName = (ws.profile.full_name ?? "").split(" ")[0];
  const isEmpty = o.activeClients + o.prospects + o.openProjects === 0;

  return (
    <>
      <PageHeader
        eyebrow={`${longDay(today)} · ${ws.organization.timezone.replace("_", " ")}`}
        title={firstName ? `Hi, ${firstName}` : "Overview"}
        description={`What's happening at ${ws.organization.name}, from live records you have access to.`}
        actions={
          can(ws.role, "projects:write") ? (
            <ButtonLink href="/projects/new">
              <Plus aria-hidden className="size-4" /> New project
            </ButtonLink>
          ) : can(ws.role, "clients:write") ? (
            <ButtonLink href="/clients/new">
              <Plus aria-hidden className="size-4" /> New client
            </ButtonLink>
          ) : null
        }
      />

      {isEmpty ? (
        <Card>
          <EmptyState
            icon={Sparkles}
            title="Your workspace is ready"
            action={can(ws.role, "clients:write") ? <ButtonLink href="/clients/new">Add your first client</ButtonLink> : null}
          >
            {can(ws.role, "clients:write")
              ? "Start by adding a client, then create a project for them. Everything on this page is counted from those records."
              : "Nothing is assigned to you yet. Projects you're added to will show up here."}
          </EmptyState>
        </Card>
      ) : (
        <>
          {shopifyCritical.length > 0 && (
            <Link
              href="/shopify?tab=opportunities"
              className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-status-critical/30 bg-status-critical/5 px-4 py-3 text-sm hover:bg-status-critical/10"
            >
              <TriangleExclamationPoint aria-hidden className="size-4 shrink-0 text-status-critical" />
              <span className="font-semibold text-status-critical">Shopify: action required</span>
              <span className="min-w-60 flex-1">
                {shopifyCritical.length} critical update{shopifyCritical.length === 1 ? "" : "s"} affect{shopifyCritical.length === 1 ? "s" : ""}{" "}
                {[...new Set(shopifyCritical.map((m) => m.store?.client?.name).filter(Boolean))].slice(0, 3).join(", ")}. Review in Shopify intelligence.
              </span>
            </Link>
          )}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Stat label="Active clients" value={o.activeClients} hint={`${o.prospects} prospect${o.prospects === 1 ? "" : "s"}`} href="/clients?status=active" />
            <Stat label="Open projects" value={o.openProjects} hint="Planning, in progress or on hold" href="/projects" />
            <Stat label="Due in 14 days" value={o.dueSoon} hint="Open projects with a due date" href="/projects" />
            <Stat label="Overdue" value={o.overdue} hint="Open projects past their due date" href="/projects" tone="critical" />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Card title="Coming up" description="Open projects due in the next 14 days, and anything overdue." padded={false}>
              {o.upcoming.length === 0 ? (
                <EmptyState icon={CalendarClock} title="Nothing due soon">
                  No open project is due in the next two weeks.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-border">
                  {o.upcoming.map((p) => {
                    const days = daysBetween(today, p.due_date!);
                    const s = PROJECT_STATUS[p.status];
                    return (
                      <li key={p.id}>
                        <Link href={`/projects/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-muted">
                          <FolderKanban aria-hidden className="size-4 shrink-0 text-brand" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{p.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{p.client?.name}</span>
                          </span>
                          <Badge tone={s.tone} icon={s.icon}>
                            {s.label}
                          </Badge>
                          <span className={`tabular w-28 text-right text-[13px] ${days < 0 ? "font-semibold text-status-critical" : "text-muted-foreground"}`}>
                            {days < 0 ? (
                              <>
                                <TriangleExclamationPoint aria-hidden className="mr-1 inline size-3.5" />
                                {-days}d overdue
                              </>
                            ) : days === 0 ? (
                              "Due today"
                            ) : (
                              `${formatDay(p.due_date, today)} · ${days}d`
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <div className="space-y-6">
              <Card
                title="My tasks"
                action={
                  <Link href="/tasks" className="text-sm font-medium text-link hover:underline">
                    All
                  </Link>
                }
              >
                {dueTasks.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{myTasks.length ? `Nothing due this week (${myTasks.length} open).` : "No open tasks assigned to you."}</p>
                ) : (
                  <ul className="space-y-1.5 text-sm">
                    {dueTasks.slice(0, 6).map((t) => {
                      const g = dueGroup(t.due_date, today);
                      return (
                        <li key={t.id} className="flex items-baseline justify-between gap-2">
                          <Link href={`/tasks/${t.id}`} className="truncate font-medium hover:text-link hover:underline">
                            {t.title}
                          </Link>
                          <span className={`tabular shrink-0 text-xs ${g === "overdue" ? "font-semibold text-status-critical" : g === "today" ? "font-semibold text-status-warning" : "text-muted-foreground"}`}>
                            {g === "overdue" ? "Overdue" : g === "today" ? "Today" : formatDay(t.due_date, today)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
              {seesPipeline && (
                <Card
                  title="Pipeline"
                  action={
                    <Link href="/pipeline" className="text-sm font-medium text-link hover:underline">
                      Open
                    </Link>
                  }
                >
                  <dl className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <dt className="text-xs font-semibold text-muted-foreground">Open deals</dt>
                      <dd className="tabular text-lg font-bold">{openDeals.length}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-muted-foreground">Weighted value</dt>
                      <dd className="tabular text-lg font-bold">
                        {formatMoneyWhole({
                          cents: weightedValue(deals.map((d) => ({ value_cents: d.value_cents, probability_bps: stageById.get(d.stage_id)?.probability_bps ?? 0, kind: stageById.get(d.stage_id)?.kind ?? "open" }))),
                          currency: ws.organization.default_currency,
                        })}
                      </dd>
                    </div>
                  </dl>
                  {dueDeals.length > 0 ? (
                    <div className="mt-4 border-t border-border pt-3">
                      <p className="mb-2 text-xs font-semibold text-status-critical">
                        <TriangleExclamationPoint aria-hidden className="mr-1 inline size-3.5" />
                        {dueDeals.length} follow-up{dueDeals.length === 1 ? "" : "s"} due
                      </p>
                      <ul className="space-y-1.5 text-sm">
                        {dueDeals.slice(0, 5).map((d) => (
                          <li key={d.id} className="flex items-baseline justify-between gap-2">
                            <Link href={`/pipeline/${d.id}`} className="truncate font-medium hover:text-link hover:underline">
                              {d.title}
                            </Link>
                            <span className="tabular shrink-0 text-xs text-muted-foreground">{formatDay(d.next_follow_up_on, today)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">No follow-ups due today.</p>
                  )}
                </Card>
              )}
              {can(ws.role, "finance:read") && (
                <Card title="Money, year to date" description={money ? `QuickBooks snapshot, ${formatDay(money.period_end)}. Not live.` : undefined}>
                  {money ? (
                    <>
                      <dl className="grid grid-cols-2 gap-4 text-sm">
                        <div>
                          <dt className="text-xs font-semibold text-muted-foreground">Revenue</dt>
                          <dd className="tabular text-lg font-bold">{whole(money.data.headline.revenue_cents)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold text-muted-foreground">Net result</dt>
                          <dd className={`tabular text-lg font-bold ${money.data.headline.net_result_cents < 0 ? "text-status-critical" : ""}`}>
                            {whole(money.data.headline.net_result_cents)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold text-muted-foreground">To collect</dt>
                          <dd className="tabular text-lg font-bold">{whole(money.data.headline.receivables_cents)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold text-muted-foreground">In the bank</dt>
                          <dd className="tabular text-lg font-bold">{whole(money.data.headline.bank_balance_cents)}</dd>
                        </div>
                      </dl>
                      <Link href="/finance" className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-link hover:text-link-hover hover:underline">
                        <Wallet aria-hidden className="size-4" /> Open Finance
                      </Link>
                    </>
                  ) : (
                    <div className="flex gap-3 text-sm">
                      <Wallet aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                      <p className="text-muted-foreground">Company figures appear here once a report from the accounting system is imported. Nothing is estimated.</p>
                    </div>
                  )}
                </Card>
              )}
              <Card title="Shortcuts">
                <ul className="space-y-2 text-sm">
                  <li>
                    <Link href="/clients" className="inline-flex items-center gap-2 font-medium text-link hover:text-link-hover hover:underline">
                      <Building aria-hidden className="size-4" /> All clients
                    </Link>
                  </li>
                  <li>
                    <Link href="/projects" className="inline-flex items-center gap-2 font-medium text-link hover:text-link-hover hover:underline">
                      <FolderKanban aria-hidden className="size-4" /> All projects
                    </Link>
                  </li>
                </ul>
              </Card>
            </div>
          </div>
        </>
      )}
    </>
  );
}
