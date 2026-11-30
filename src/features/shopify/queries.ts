import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";
import type { Analysis, Briefing } from "./model";

// Read through the person's session: RLS decides what they see (updates: members; stores: client
// visibility; matches: admins and PMs).

export type UpdateRow = Pick<Tables<"shopify_updates">, "id" | "source" | "url" | "title" | "published_at" | "categories" | "urgency" | "kind" | "analyzed_at" | "analysis_error"> & {
  analysis: Analysis | null;
};

export async function getFreshness() {
  const supabase = await createClient();
  const [{ data: last }, { data: lastOk }, { count }] = await Promise.all([
    supabase.from("job_runs").select("status, started_at, finished_at, stats, error").eq("kind", "shopify").order("started_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("job_runs").select("finished_at").eq("kind", "shopify").in("status", ["succeeded", "partial"]).order("started_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("shopify_updates").select("id", { count: "exact", head: true }),
  ]);
  return { last, lastSuccess: lastOk?.finished_at ?? null, updates: count ?? 0 };
}

export async function listUpdates(opts: { source?: string; urgency?: string; kind?: string; ids?: string[] } = {}): Promise<UpdateRow[]> {
  const supabase = await createClient();
  let q = supabase.from("shopify_updates").select("id, source, url, title, published_at, categories, urgency, kind, analyzed_at, analysis_error, analysis");
  if (opts.source) q = q.eq("source", opts.source as "merchant" | "developer");
  if (opts.urgency) q = q.eq("urgency", opts.urgency as "critical" | "high" | "normal" | "low");
  if (opts.kind) q = q.eq("kind", opts.kind);
  if (opts.ids) q = q.in("id", opts.ids.length ? opts.ids : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q.order("published_at", { ascending: false }).limit(200);
  if (error) throw new Error(`Could not load Shopify updates: ${error.message}`);
  return (data ?? []) as unknown as UpdateRow[];
}

export type MatchRow = Tables<"shopify_matches"> & {
  update: { id: string; title: string; url: string; published_at: string; urgency: string | null } | null;
  store: { id: string; domain: string; client_id: string; client: { id: string; name: string } | null } | null;
};

export async function listMatches(organizationId: string, opts: { updateId?: string; clientId?: string } = {}): Promise<MatchRow[]> {
  const supabase = await createClient();
  let q = supabase
    .from("shopify_matches")
    .select("*, update:shopify_updates(id, title, url, published_at, urgency), store:client_stores(id, domain, client_id, client:clients(id, name))")
    .eq("organization_id", organizationId);
  if (opts.updateId) q = q.eq("update_id", opts.updateId);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(`Could not load opportunities: ${error.message}`);
  const rows = (data ?? []) as unknown as MatchRow[];
  return opts.clientId ? rows.filter((r) => r.store?.client_id === opts.clientId) : rows;
}

export async function getUpdate(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shopify_updates").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the update: ${error.message}`);
  return data ? { ...data, analysis: data.analysis as unknown as Analysis | null } : null;
}

export type StoreRow = Tables<"client_stores"> & { client: { id: string; name: string } | null };

export async function listStores(organizationId: string, clientId?: string): Promise<StoreRow[]> {
  const supabase = await createClient();
  let q = supabase.from("client_stores").select("*, client:clients(id, name)").eq("organization_id", organizationId);
  if (clientId) q = q.eq("client_id", clientId);
  const { data, error } = await q.order("domain");
  if (error) throw new Error(`Could not load stores: ${error.message}`);
  return (data ?? []) as unknown as StoreRow[];
}

export type BriefingContent = Pick<Briefing, "headline" | "summary"> & {
  action_required: { update_id: string; title: string; action: string }[];
  highlights: { update_id: string; title: string; why: string }[];
  updates: number;
  period: { from: string; to: string };
};

export async function listBriefings(organizationId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("shopify_briefings").select("id, week_start, content, created_at").eq("organization_id", organizationId).order("week_start", { ascending: false }).limit(12);
  return (data ?? []).map((b) => ({ ...b, content: b.content as unknown as BriefingContent }));
}

// Critical updates from the last 60 days (for the overview card and the top of the page).
export async function actionRequired() {
  const supabase = await createClient();
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data } = await supabase.from("shopify_updates").select("id, title, published_at, kind, analysis").eq("urgency", "critical").gte("published_at", since).order("published_at", { ascending: false }).limit(20);
  return (data ?? []).map((u) => ({ ...u, analysis: u.analysis as unknown as Analysis | null }));
}
