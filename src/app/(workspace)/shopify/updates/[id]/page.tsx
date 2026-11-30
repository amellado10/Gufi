import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, ListTodo, Target } from "lucide-react";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/roles";
import { formatDay, formatMoment, todayIn } from "@/lib/format";
import { createDealFromMatchAction, createTaskFromMatchAction, setMatchStatusAction } from "@/features/shopify/actions";
import { CopyText } from "@/features/shopify/forms";
import { KIND_LABEL, MATCH_STATUS, RELEASE_LABEL, SOURCE_LABEL, type MatchStatus } from "@/features/shopify/model";
import { getUpdate, listMatches } from "@/features/shopify/queries";
import { AiLabel, SourceLink, UrgencyBadge } from "@/features/shopify/views";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Shopify update" };

const PLAN_LABEL: Record<string, string> = { all: "All plans", basic: "Basic", grow: "Grow", advanced: "Advanced", plus: "Plus", not_stated: "Not stated" };

export default async function ShopifyUpdatePage({ params, searchParams }: PageProps<"/shopify/updates/[id]">) {
  const ws = await requireWorkspace();
  const { id } = await params;
  const { error } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const u = await getUpdate(id);
  if (!u) notFound();
  const manager = ws.role === "admin" || ws.role === "project_manager";
  const matches = manager ? await listMatches(ws.organization.id, { updateId: id }) : [];
  const today = todayIn(ws.organization.timezone);
  const a = u.analysis;

  return (
    <>
      <PageHeader
        back={{ href: "/shopify", label: "Shopify intelligence" }}
        eyebrow={`${SOURCE_LABEL[u.source]} · ${formatDay(u.published_at.slice(0, 10), today)}`}
        title={u.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <UrgencyBadge urgency={u.urgency} />
            {u.kind && <Badge tone="neutral">{KIND_LABEL[u.kind] ?? u.kind}</Badge>}
            {u.categories.map((c) => (
              <Badge key={c} tone="neutral">
                {c}
              </Badge>
            ))}
            <SourceLink url={u.url} />
          </span>
        }
      />
      {error && (
        <p role="alert" className="mb-4 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical">
          Couldn&apos;t create the {error === "deal" ? "deal" : "task"}. Check your access and try again.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] [&>*]:min-w-0">
        <div className="space-y-6">
          {a ? (
            <Card title="What it means" action={<AiLabel />}>
              <div className="space-y-4 text-sm leading-relaxed">
                <p>{a.summary}</p>
                <div>
                  <p className="font-semibold">Why it matters</p>
                  <p>{a.why_it_matters}</p>
                </div>
                {a.technical_plan.length > 0 && (
                  <div>
                    <p className="font-semibold">Technical plan</p>
                    <ol className="mt-1 list-decimal space-y-1 pl-5">
                      {a.technical_plan.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  </div>
                )}
                {a.testing && (
                  <div>
                    <p className="font-semibold">How to verify</p>
                    <p>{a.testing}</p>
                  </div>
                )}
                {a.agency_angle && (
                  <div className="rounded-md border border-border-strong bg-pink-50 p-3">
                    <p className="font-semibold">How Güfi can help</p>
                    <p>{a.agency_angle}</p>
                  </div>
                )}
                {a.uncertainty && <p className="text-[13px] text-muted-foreground">Not clear from the source: {a.uncertainty}</p>}
              </div>
            </Card>
          ) : (
            <Card title="What it means">
              <p className="text-sm text-muted-foreground">{u.analysis_error ? `Güfi AI couldn't analyse this yet (${u.analysis_error}). It retries on the next refresh.` : "Waiting for the next refresh to be analysed."}</p>
            </Card>
          )}

          {manager && (
            <Card title={`Affected client stores · ${matches.length}`} description="Matched against your store profiles. Estimates only; confirm eligibility before contacting the client." padded={false}>
              {matches.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted-foreground">No client store matched (or this update hasn&apos;t been checked against your stores yet).</p>
              ) : (
                <ul className="divide-y divide-border">
                  {matches.map((m) => (
                    <li key={m.id} className="space-y-2 px-5 py-4 text-sm">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Badge tone={m.relevance === "high" ? "critical" : m.relevance === "medium" ? "warning" : "neutral"}>{m.relevance} relevance</Badge>
                        <Link href={`/clients/${m.store?.client_id}`} className="font-semibold text-link hover:underline">
                          {m.store?.client?.name}
                        </Link>
                        <span className="text-xs text-muted-foreground">{m.store?.domain}</span>
                        <Badge tone="neutral">{MATCH_STATUS[m.status]}</Badge>
                      </div>
                      <p>{m.reasons}</p>
                      {m.opportunity && (
                        <p>
                          <span className="font-semibold">Opportunity: </span>
                          {m.opportunity}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">{[m.effort_estimate, m.value_estimate].filter(Boolean).join(" · ") || "No estimate"}</p>
                      {(m.outreach_es || m.outreach_en) && (
                        <details className="rounded-md border border-border">
                          <summary className="cursor-pointer px-3 py-2 text-[13px] font-semibold">Draft message to the client</summary>
                          <div className="space-y-3 border-t border-border px-3 py-3">
                            {m.outreach_es && (
                              <div>
                                <div className="mb-1 flex items-center justify-between">
                                  <span className="text-xs font-semibold text-muted-foreground">Español</span>
                                  <CopyText text={m.outreach_es} />
                                </div>
                                <p className="text-[13px] whitespace-pre-wrap">{m.outreach_es}</p>
                              </div>
                            )}
                            {m.outreach_en && (
                              <div>
                                <div className="mb-1 flex items-center justify-between">
                                  <span className="text-xs font-semibold text-muted-foreground">English</span>
                                  <CopyText text={m.outreach_en} />
                                </div>
                                <p className="text-[13px] whitespace-pre-wrap">{m.outreach_en}</p>
                              </div>
                            )}
                          </div>
                        </details>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {m.task_id ? (
                          <Link href={`/tasks/${m.task_id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-[13px] font-semibold hover:bg-accent">
                            <ListTodo aria-hidden className="size-3.5" /> Open task
                          </Link>
                        ) : (
                          <form action={createTaskFromMatchAction.bind(null, m.id)}>
                            <button type="submit" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-[13px] font-semibold hover:bg-accent">
                              <ListTodo aria-hidden className="size-3.5" /> Create task
                            </button>
                          </form>
                        )}
                        {can(ws.role, "pipeline:write") &&
                          (m.deal_id ? (
                            <Link href={`/pipeline/${m.deal_id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-[13px] font-semibold hover:bg-accent">
                              <Target aria-hidden className="size-3.5" /> Open deal
                            </Link>
                          ) : (
                            <form action={createDealFromMatchAction.bind(null, m.id)}>
                              <button type="submit" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover">
                                <Target aria-hidden className="size-3.5" /> Create deal
                              </button>
                            </form>
                          ))}
                        {(["reviewing", "proposed", "done", "dismissed"] as MatchStatus[])
                          .filter((s) => s !== m.status)
                          .map((s) => (
                            <form key={s} action={setMatchStatusAction.bind(null, m.id, s)}>
                              <button type="submit" className="h-8 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
                                Mark {MATCH_STATUS[s].toLowerCase()}
                              </button>
                            </form>
                          ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <Card title="Official text" description="As published by Shopify (plain text).">
            <p className="max-h-[480px] overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{u.content || "—"}</p>
          </Card>
        </div>

        <Card title="Details" className="h-fit">
          <dl className="space-y-3 text-sm">
            {a && (
              <>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Release status</dt>
                  <dd>{RELEASE_LABEL[a.release_status]}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Plans</dt>
                  <dd>{a.eligible_plans.map((p) => PLAN_LABEL[p] ?? p).join(", ") || "Not stated"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Regions</dt>
                  <dd>{a.regions || "Not stated"}</dd>
                </div>
                {a.deadline && (
                  <div>
                    <dt className="text-xs font-semibold text-muted-foreground">Deadline</dt>
                    <dd className="font-semibold text-status-critical">{a.deadline}</dd>
                  </div>
                )}
                {a.prerequisites.length > 0 && (
                  <div>
                    <dt className="text-xs font-semibold text-muted-foreground">Prerequisites</dt>
                    <dd>
                      <ul className="list-disc pl-4">
                        {a.prerequisites.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Effort (typical store)</dt>
                  <dd className="capitalize">{a.effort}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">For</dt>
                  <dd className="capitalize">{a.audience}</dd>
                </div>
              </>
            )}
            <div className="border-t border-border pt-3 text-xs text-muted-foreground">
              <FileText aria-hidden className="mr-1 inline size-3.5" />
              Retrieved {formatMoment(u.retrieved_at, ws.organization.timezone)}
              {u.analyzed_at ? ` · analysed ${formatMoment(u.analyzed_at, ws.organization.timezone)}` : ""}
            </div>
          </dl>
        </Card>
      </div>
    </>
  );
}
