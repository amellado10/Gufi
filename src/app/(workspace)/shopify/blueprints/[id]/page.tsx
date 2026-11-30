import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ListTodo, LoaderCircle, RefreshCw, Trash, TriangleExclamationPoint } from "lucide-react";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { formatMoment } from "@/lib/format";
import { createBlueprintTasksAction, deleteBlueprintAction, regenerateBlueprintAction } from "@/features/shopify/blueprint-actions";
import { AutoRefresh } from "@/features/shopify/blueprint-forms";
import { AREAS, isStuck, totalHours } from "@/features/shopify/blueprint-model";
import { getBlueprint } from "@/features/shopify/queries";
import { AiLabel } from "@/features/shopify/views";
import { PrintButton } from "@/features/proposals/small";
import { Badge, type Tone } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button-styles";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Store blueprint" };
export const maxDuration = 300; // "Regenerate" starts research after its response

const PRIORITY: Record<string, { label: string; tone: Tone }> = {
  must: { label: "Must", tone: "critical" },
  should: { label: "Should", tone: "warning" },
  could: { label: "Could", tone: "neutral" },
};
const PLAN_LABEL: Record<string, string> = { basic: "Basic", grow: "Grow", advanced: "Advanced", plus: "Shopify Plus", undecided: "Depends on open questions" };

function Refs({ refs, sources }: { refs: number[]; sources: { n: number; url: string; title: string }[] }) {
  if (!refs.length) return null;
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
      {refs.map((n) => {
        const s = sources.find((x) => x.n === n);
        return s ? (
          <a key={n} href={s.url} target="_blank" rel="noopener noreferrer" title={s.title} className="tabular rounded bg-pink-100 px-1.5 text-[10.5px] font-semibold text-primary hover:underline">
            {n}
          </a>
        ) : null;
      })}
    </span>
  );
}

const hoursText = (low: number | null, high: number | null) => (low === null && high === null ? null : low === high || high === null ? `${low ?? high} h` : `${low}–${high} h`);

export default async function BlueprintPage({ params, searchParams }: PageProps<"/shopify/blueprints/[id]">) {
  const ws = await requireWorkspace();
  if (!["admin", "project_manager", "marketing"].includes(ws.role)) redirect("/shopify");
  const { id } = await params;
  const { tasks: tasksMade, error } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const bp = await getBlueprint(ws.organization.id, id);
  if (!bp) notFound();
  const tz = ws.organization.timezone;
  const stuck = isStuck(bp.status, bp.created_at);
  const running = (bp.status === "researching" || bp.status === "writing") && !stuck;
  const c = bp.content;
  const sources = bp.sources ?? [];
  const hours = c ? totalHours(c) : null;

  return (
    <>
      <div className="no-print">
        <PageHeader
          back={{ href: "/shopify?tab=blueprints", label: "Blueprints" }}
          eyebrow={bp.client ? <Link href={`/clients/${bp.client.id}#shopify`} className="hover:text-link hover:underline">{bp.client.name}</Link> : undefined}
          title="Store blueprint"
          description={`Requested ${formatMoment(bp.created_at, tz)}${bp.finished_at ? ` · finished ${formatMoment(bp.finished_at, tz)}` : ""}`}
          actions={
            <>
              {c && <PrintButton label="Print / PDF" />}
              {!running && (
                <form action={regenerateBlueprintAction.bind(null, bp.id)}>
                  <button type="submit" className={buttonClass("secondary", "sm")}>
                    <RefreshCw aria-hidden className="size-3.5" /> {bp.status === "ready" ? "Regenerate" : "Try again"}
                  </button>
                </form>
              )}
              <form action={deleteBlueprintAction.bind(null, bp.id)}>
                <button type="submit" className={buttonClass("danger", "sm")}>
                  <Trash aria-hidden className="size-3.5" /> Delete
                </button>
              </form>
            </>
          }
        />
      </div>

      {running && (
        <Card>
          <AutoRefresh />
          <div role="status" className="flex items-center gap-3 py-6 text-sm">
            <LoaderCircle aria-hidden className="size-5 animate-spin text-brand motion-reduce:animate-none" />
            <div>
              <p className="font-semibold">{bp.status === "researching" ? "Researching Shopify's official sites and local providers…" : "Writing the blueprint from the research…"}</p>
              <p className="text-muted-foreground">Usually about 3 minutes in total. This page updates by itself; you can leave and come back.</p>
            </div>
          </div>
        </Card>
      )}
      {(bp.status === "failed" || stuck) && (
        <p role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical">
          <TriangleExclamationPoint aria-hidden className="mt-0.5 size-4 shrink-0" />
          {stuck ? "This blueprint didn't finish (it was cut off)." : `This blueprint couldn't be completed: ${bp.error}`} Use “Try again”.
        </p>
      )}
      {tasksMade && (
        <p role="status" className="mb-4 rounded-md border border-status-good/20 bg-status-good/8 px-3 py-2 text-sm text-status-good">
          {tasksMade === "0" ? "Every checklist item already has a task." : `${tasksMade} task${tasksMade === "1" ? "" : "s"} created from the launch checklist.`}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-4 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical">
          That didn&apos;t work. Check your access and try again.
        </p>
      )}

      {c && (
        <div className="space-y-6">
          <Card title="Summary" action={<AiLabel />}>
            <p className="text-sm leading-relaxed">{c.summary}</p>
            <dl className="mt-4 grid gap-4 border-t border-border pt-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">Recommended plan</dt>
                <dd className="font-semibold">
                  {PLAN_LABEL[c.plan.recommendation]}
                  <Refs refs={c.plan.sources} sources={sources} />
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">Storefront</dt>
                <dd className="font-semibold">
                  {c.storefront.recommendation}
                  <Refs refs={c.storefront.sources} sources={sources} />
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">Güfi work (estimate)</dt>
                <dd className="font-semibold">{hours && hours.high ? `${hours.low}–${hours.high} h` : "—"}</dd>
              </div>
            </dl>
            <div className="mt-4 space-y-2 text-sm">
              <p>
                <span className="font-semibold">Why this plan: </span>
                {c.plan.why}
              </p>
              {c.plan.alternatives && (
                <p className="text-muted-foreground">
                  <span className="font-semibold text-foreground">Alternatives: </span>
                  {c.plan.alternatives}
                </p>
              )}
              <p>
                <span className="font-semibold">Why this storefront: </span>
                {c.storefront.why}
              </p>
            </div>
          </Card>

          {AREAS.map(({ key, label }) => {
            const area = c.areas.find((a) => a.area === key);
            if (!area?.items.length) return null;
            return (
              <Card key={key} title={label} padded={false}>
                <ul className="divide-y divide-border">
                  {area.items.map((i, n) => (
                    <li key={n} className="px-5 py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={PRIORITY[i.priority].tone}>{PRIORITY[i.priority].label}</Badge>
                        <span className="font-semibold">{i.title}</span>
                        <Refs refs={i.sources} sources={sources} />
                        {hoursText(i.hours_low, i.hours_high) && <span className="tabular ml-auto text-xs text-muted-foreground">{hoursText(i.hours_low, i.hours_high)}</span>}
                      </div>
                      <p className="mt-1 leading-relaxed whitespace-pre-wrap text-muted-foreground">{i.detail}</p>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}

          {c.apps.length > 0 && (
            <Card title="App stack" description="Only where native Shopify features aren't enough. Prices only when a source states them." padded={false}>
              <ul className="divide-y divide-border">
                {c.apps.map((a, n) => (
                  <li key={n} className="px-5 py-3 text-sm">
                    <p>
                      <span className="text-xs font-semibold text-muted-foreground">{a.category} · </span>
                      <span className="font-semibold">{a.name}</span>
                      <Refs refs={a.sources} sources={sources} />
                    </p>
                    <p className="text-muted-foreground">{a.why}</p>
                    {(a.alternatives || a.pricing_note) && (
                      <p className="text-xs text-muted-foreground">
                        {a.alternatives && `Alternatives: ${a.alternatives}`}
                        {a.alternatives && a.pricing_note ? " · " : ""}
                        {a.pricing_note}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {c.phases.length > 0 && (
            <Card title="Roadmap">
              <ol className="space-y-4 text-sm">
                {c.phases.map((p, n) => (
                  <li key={n}>
                    <p className="font-semibold">
                      {n + 1}. {p.name}
                    </p>
                    <p className="text-muted-foreground">{p.goal}</p>
                    <ul className="mt-1 list-disc pl-5">
                      {p.items.map((x, j) => (
                        <li key={j}>{x}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </Card>
          )}

          {c.launch_checklist.length > 0 && (
            <Card
              title={`Launch checklist · ${c.launch_checklist.length}`}
              action={
                <form action={createBlueprintTasksAction.bind(null, bp.id)} className="no-print">
                  <button type="submit" className={buttonClass("secondary", "sm")}>
                    <ListTodo aria-hidden className="size-3.5" /> Create tasks
                  </button>
                </form>
              }
              padded={false}
            >
              <ol className="divide-y divide-border">
                {c.launch_checklist.map((x, n) => (
                  <li key={n} className="flex items-start gap-3 px-5 py-2.5 text-sm">
                    <span className="tabular w-6 shrink-0 text-muted-foreground">{n + 1}</span>
                    <span className="min-w-0 flex-1">
                      {x.item} <span className="text-xs text-muted-foreground">· {x.area}</span>
                    </span>
                    {bp.tasks.has(n) && (
                      <Link href={`/tasks/${bp.tasks.get(n)}`} className="shrink-0 text-xs font-medium text-link hover:underline">
                        Task
                      </Link>
                    )}
                  </li>
                ))}
              </ol>
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            {c.risks.length > 0 && (
              <Card title="Risks">
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {c.risks.map((x, n) => (
                    <li key={n}>{x}</li>
                  ))}
                </ul>
              </Card>
            )}
            {c.open_questions.length > 0 && (
              <Card title="Ask the client">
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {c.open_questions.map((x, n) => (
                    <li key={n}>{x}</li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          <Card title={`Sources · ${sources.length}`} description="Pages Güfi AI actually retrieved during the research. Anything it couldn't verify is marked in the text.">
            <ol className="space-y-1 text-sm">
              {sources.map((s) => (
                <li key={s.n} className="flex gap-2">
                  <span className="tabular w-6 shrink-0 text-muted-foreground">{s.n}</span>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-words text-link hover:underline">
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
            <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
              {bp.searches ?? 0} web searches · {bp.cost_microusd !== null ? `≈$${(bp.cost_microusd / 1e6).toFixed(2)} AI usage` : ""} · Claude Opus 5.5
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
