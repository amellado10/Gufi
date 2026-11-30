import "server-only";
import { serviceClient } from "@/lib/supabase/service";
import { estimateCostMicroUsd } from "@/lib/ai/claude";
import { fetchFeed, type FeedItem, type ShopifySource } from "@/integrations/shopify/feeds";
import type { Json } from "@/types/database";
import { analyzeUpdate, matchStores, writeBriefing } from "./ai";
import { hoursLabel, type Analysis } from "./model";

// The daily Shopify job (Vercel Cron, or "Refresh now" by an admin). Each step is idempotent, so a
// failed or interrupted run simply continues on the next one. It never contacts a client or a
// store; it only reads Shopify's public changelogs and writes drafts for people to review.

const KEEP_DAYS = 60; // first run: only the last 60 days
const MATCH_DAYS = 60;
const TIME_BUDGET_MS = 240_000; // leave room under the 300 s function limit

// Which feed items are new and which changed (by content hash).
export function planIngest(existing: Map<string, string>, items: FeedItem[]) {
  const inserts: FeedItem[] = [];
  const updates: FeedItem[] = [];
  for (const it of items) {
    const hash = existing.get(it.url);
    if (hash === undefined) inserts.push(it);
    else if (hash !== it.contentHash) updates.push(it);
  }
  return { inserts, updates };
}

// Monday of the week containing `day` (YYYY-MM-DD).
export function weekStartOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

// Run `fn` over items with limited concurrency, stopping new work after the deadline.
async function pool<T>(items: T[], size: number, deadline: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length && Date.now() < deadline) await fn(items[i++]);
    }),
  );
}

type Stats = {
  trigger: string;
  fetched: Record<string, number>;
  inserted: number;
  changed: number;
  analyzed: number;
  analysisFailed: number;
  reviewed: number;
  matches: number;
  briefings: number;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
};

export async function runShopifyJob(opts: { trigger: "cron" | "manual"; analyzeLimit?: number; matchLimit?: number; now?: Date }) {
  const db = serviceClient();
  const now = opts.now ?? new Date();
  const started = Date.now();
  const deadline = started + TIME_BUDGET_MS;

  // One run at a time.
  const { data: running } = await db
    .from("job_runs")
    .select("id")
    .eq("kind", "shopify")
    .eq("status", "running")
    .gt("started_at", new Date(started - 10 * 60_000).toISOString())
    .limit(1);
  if (running?.length) return { skipped: true as const };

  const { data: run, error: runError } = await db.from("job_runs").insert({ kind: "shopify", stats: { trigger: opts.trigger } }).select("id").single();
  if (runError || !run) throw new Error(`Could not start the job: ${runError?.message}`);

  const stats: Stats = { trigger: opts.trigger, fetched: {}, inserted: 0, changed: 0, analyzed: 0, analysisFailed: 0, reviewed: 0, matches: 0, briefings: 0, inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };
  const errors: string[] = [];
  const track = (usage: Parameters<typeof estimateCostMicroUsd>[0] | null) => {
    if (!usage) return;
    stats.inputTokens += (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    stats.outputTokens += usage.output_tokens ?? 0;
    stats.costMicroUsd += estimateCostMicroUsd(usage);
  };

  try {
    // ── 1. Ingest both official feeds ──
    const cutoff = now.getTime() - KEEP_DAYS * 86_400_000;
    for (const source of ["merchant", "developer"] as ShopifySource[]) {
      let items: FeedItem[];
      try {
        items = (await fetchFeed(source)).filter((it) => Date.parse(it.publishedAt) >= cutoff);
      } catch (e) {
        errors.push(e instanceof Error ? e.message : `${source} feed failed`);
        continue;
      }
      stats.fetched[source] = items.length;
      const existing = new Map<string, string>();
      for (let i = 0; i < items.length; i += 150) {
        const { data } = await db.from("shopify_updates").select("url, content_hash").in("url", items.slice(i, i + 150).map((it) => it.url));
        for (const r of data ?? []) existing.set(r.url, r.content_hash);
      }
      const { inserts, updates } = planIngest(existing, items);
      const row = (it: FeedItem) => ({ source: it.source, url: it.url, title: it.title, published_at: it.publishedAt, categories: it.categories, content: it.content, content_hash: it.contentHash, retrieved_at: now.toISOString() });
      for (let i = 0; i < inserts.length; i += 100) {
        const { error } = await db.from("shopify_updates").upsert(inserts.slice(i, i + 100).map(row), { onConflict: "url", ignoreDuplicates: true });
        if (error) errors.push(`Saving ${source} updates: ${error.message}`);
        else stats.inserted += Math.min(100, inserts.length - i);
      }
      for (const it of updates) {
        const { error } = await db.from("shopify_updates").update(row(it)).eq("url", it.url);
        if (!error) stats.changed++;
      }
    }

    // ── 2. Analyse new or changed updates (newest first) ──
    const { data: recent } = await db.from("shopify_updates").select("id, content_hash, analysis_hash").order("published_at", { ascending: false }).limit(500);
    const pendingIds = (recent ?? []).filter((r) => r.analysis_hash !== r.content_hash).map((r) => r.id).slice(0, opts.analyzeLimit ?? 40);
    if (pendingIds.length) {
      const { data: pending } = await db.from("shopify_updates").select("id, source, url, title, published_at, categories, content, content_hash").in("id", pendingIds);
      const ordered = (pending ?? []).sort((a, b) => b.published_at.localeCompare(a.published_at));
      await pool(ordered, 5, deadline, async (u) => {
        const r = await analyzeUpdate(u);
        track(r.usage);
        if (r.ok) {
          await db
            .from("shopify_updates")
            .update({ analysis: r.data as unknown as Json, analysis_hash: u.content_hash, analyzed_at: new Date().toISOString(), analysis_error: null, urgency: r.data.urgency, kind: r.data.kind })
            .eq("id", u.id);
          stats.analyzed++;
        } else {
          await db.from("shopify_updates").update({ analysis_error: r.error.slice(0, 500) }).eq("id", u.id);
          stats.analysisFailed++;
        }
      });
    }

    // ── 3. Match against each workspace's client stores ──
    const { data: stores } = await db
      .from("client_stores")
      .select("id, organization_id, domain, plan, markets, business_model, storefront, theme_name, apps, api_version, custom_apps, goals, client:clients(name)");
    const byOrg = new Map<string, NonNullable<typeof stores>>();
    for (const s of stores ?? []) byOrg.set(s.organization_id, [...(byOrg.get(s.organization_id) ?? []), s]);
    let matchBudget = opts.matchLimit ?? 30;
    const since = new Date(now.getTime() - MATCH_DAYS * 86_400_000).toISOString();
    for (const [org, orgStores] of byOrg) {
      if (matchBudget <= 0 || Date.now() > deadline) break;
      const [{ data: analyzed }, { data: reviewed }] = await Promise.all([
        db.from("shopify_updates").select("id, title, url, analysis, urgency").not("analysis", "is", null).gte("published_at", since).order("published_at", { ascending: false }).limit(300),
        db.from("shopify_reviews").select("update_id").eq("organization_id", org),
      ]);
      const done = new Set((reviewed ?? []).map((r) => r.update_id));
      const todo = (analyzed ?? []).filter((u) => !done.has(u.id)).slice(0, matchBudget);
      matchBudget -= todo.length;
      const refs = orgStores.map((s, i) => ({
        ref: `S${i + 1}`,
        id: s.id,
        client: (s.client as unknown as { name: string } | null)?.name ?? "Client",
        profile: {
          domain: s.domain,
          plan: s.plan,
          markets: s.markets.length ? s.markets : "unknown",
          business_model: s.business_model,
          storefront: s.storefront,
          theme: s.theme_name ?? "unknown",
          apps: s.apps.length ? s.apps : "unknown",
          api_version: s.api_version ?? "unknown",
          custom_apps: s.custom_apps ?? "unknown",
          goals: s.goals ?? "unknown",
        },
      }));
      await pool(todo, 3, deadline, async (u) => {
        let found = 0;
        // Minor updates aren't worth a per-client check.
        if (u.urgency !== "low") {
          const r = await matchStores({ title: u.title, url: u.url, analysis: u.analysis as unknown as Analysis }, refs);
          track(r.usage);
          if (!r.ok) {
            errors.push(`Matching "${u.title.slice(0, 60)}": ${r.error}`);
            return; // not marked reviewed: retried next run
          }
          const rows = r.data.matches
            .filter((m) => m.relevance !== "none")
            .map((m) => ({ m, store: refs.find((s) => s.ref === m.store_ref) }))
            .filter((x): x is { m: (typeof r.data.matches)[number] & { relevance: "high" | "medium" | "low" }; store: (typeof refs)[number] } => Boolean(x.store))
            .map(({ m, store }) => ({
              organization_id: org,
              update_id: u.id,
              store_id: store.id,
              relevance: m.relevance,
              reasons: m.reasons.slice(0, 3000) || "—",
              opportunity: m.opportunity.slice(0, 3000) || null,
              value_estimate: m.client_value.slice(0, 500) || null,
              effort_estimate: hoursLabel(m.hours_low !== null ? Math.max(0, Math.round(m.hours_low)) : null, m.hours_high !== null ? Math.max(0, Math.round(m.hours_high)) : null),
              outreach_es: m.outreach_es.slice(0, 4000) || null,
              outreach_en: m.outreach_en.slice(0, 4000) || null,
            }));
          if (rows.length) {
            const { error } = await db.from("shopify_matches").upsert(rows, { onConflict: "update_id,store_id", ignoreDuplicates: true });
            if (error) {
              errors.push(`Saving matches: ${error.message}`);
              return;
            }
          }
          found = rows.length;
        }
        await db.from("shopify_reviews").upsert({ organization_id: org, update_id: u.id, stores_checked: refs.length, matches: found }, { onConflict: "organization_id,update_id", ignoreDuplicates: true });
        stats.reviewed++;
        stats.matches += found;
      });
    }

    // ── 4. Weekly briefing (public updates only; the same text for every workspace) ──
    if (Date.now() < deadline) {
      const { data: orgs } = await db.from("organizations").select("id, timezone");
      const weeks = new Map<string, string[]>();
      for (const o of orgs ?? []) {
        const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: o.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
        const week = weekStartOf(localDay);
        weeks.set(week, [...(weeks.get(week) ?? []), o.id]);
      }
      for (const [week, orgIds] of weeks) {
        const { data: existing } = await db.from("shopify_briefings").select("organization_id").eq("week_start", week).in("organization_id", orgIds);
        const missing = orgIds.filter((id) => !(existing ?? []).some((e) => e.organization_id === id));
        if (!missing.length) continue;
        const from = new Date(`${week}T00:00:00Z`);
        from.setUTCDate(from.getUTCDate() - 7);
        const { data: week_updates } = await db
          .from("shopify_updates")
          .select("id, title, urgency, kind, analysis")
          .not("analysis", "is", null)
          .gte("published_at", from.toISOString())
          .lt("published_at", `${week}T00:00:00Z`)
          .order("published_at", { ascending: false })
          .limit(80);
        if (!week_updates?.length) continue;
        const refs = week_updates.map((u, i) => ({ ref: `U${i + 1}`, id: u.id, title: u.title, urgency: u.urgency, kind: u.kind, summary: (u.analysis as unknown as Analysis).summary, why: (u.analysis as unknown as Analysis).why_it_matters }));
        const r = await writeBriefing(refs.map(({ id: _id, ...rest }) => (void _id, rest)));
        track(r.usage);
        if (!r.ok) {
          errors.push(`Weekly briefing: ${r.error}`);
          continue;
        }
        const resolve = (ref: string) => refs.find((x) => x.ref === ref);
        const content = {
          headline: r.data.headline.slice(0, 300),
          summary: r.data.summary.slice(0, 2000),
          action_required: r.data.action_required.flatMap((a) => (resolve(a.ref) ? [{ update_id: resolve(a.ref)!.id, title: resolve(a.ref)!.title, action: a.action.slice(0, 500) }] : [])).slice(0, 12),
          highlights: r.data.highlights.flatMap((h) => (resolve(h.ref) ? [{ update_id: resolve(h.ref)!.id, title: resolve(h.ref)!.title, why: h.why.slice(0, 500) }] : [])).slice(0, 8),
          updates: refs.length,
          period: { from: from.toISOString().slice(0, 10), to: week },
        };
        const { error } = await db.from("shopify_briefings").upsert(
          missing.map((organization_id) => ({ organization_id, week_start: week, content: content as unknown as Json })),
          { onConflict: "organization_id,week_start", ignoreDuplicates: true },
        );
        if (!error) stats.briefings += missing.length;
      }
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "Unexpected error");
  } finally {
    const succeededSomething = stats.inserted + stats.changed + stats.analyzed + stats.reviewed > 0 || Object.keys(stats.fetched).length > 0;
    await db
      .from("job_runs")
      .update({
        status: errors.length ? (succeededSomething ? "partial" : "failed") : "succeeded",
        finished_at: new Date().toISOString(),
        stats: { ...stats, durationMs: Date.now() - started } as unknown as Json,
        error: errors.length ? errors.join(" | ").slice(0, 2000) : null,
      })
      .eq("id", run.id);
  }
  return { skipped: false as const, stats, errors };
}
