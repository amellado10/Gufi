// Draft a proposal with Claude. Returns suggestions only; nothing is saved here. The editor
// shows them for review and the person decides what to keep.
import { NextResponse, type NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { getWorkspace } from "@/lib/auth";
import { can } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { aiConfigured, claude, CLAUDE_MODEL, logAiRun } from "@/lib/ai/claude";
import { DraftSchema, systemPrompt, userPrompt } from "@/features/proposals/ai-draft";
import { SECTION_KEYS } from "@/features/proposals/model";
import type { Blueprint } from "@/features/shopify/blueprint-model";
import { sectionsOf } from "@/features/proposals/queries";

export const maxDuration = 300;

const Body = z.object({
  notes: z.string().max(60_000),
  instructions: z.string().max(2_000).default(""),
  shopify_update_ids: z.array(z.uuid()).max(8).default([]),
  blueprint_id: z.union([z.uuid(), z.literal("")]).default(""),
});

export async function POST(request: NextRequest, ctx: RouteContext<"/api/proposals/[id]/draft">) {
  const ws = await getWorkspace();
  if (!ws) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!can(ws.role, "pipeline:write")) return NextResponse.json({ error: "Your role can't edit proposals." }, { status: 403 });
  if (!aiConfigured()) return NextResponse.json({ error: "Claude isn't connected yet (missing API key)." }, { status: 503 });

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Unknown proposal." }, { status: 404 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "The notes are too long (60,000 characters max)." }, { status: 400 });
  if (!body.data.notes.trim() && !body.data.instructions.trim() && !body.data.shopify_update_ids.length && !body.data.blueprint_id)
    return NextResponse.json({ error: "Paste some notes, write what you need, or tick Shopify updates first." }, { status: 400 });

  // Everything below is read through the person's own session, so RLS limits what Claude sees.
  const supabase = await createClient();
  const { data: proposal } = await supabase
    .from("proposals")
    .select("id, title, language, client_id, client:clients(name, industry, domain, notes), opportunity:opportunities(title, value_cents, notes, source_detail)")
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (!proposal) return NextResponse.json({ error: "Unknown proposal." }, { status: 404 });
  const { data: latest } = await supabase
    .from("proposal_versions")
    .select("content, locked_at")
    .eq("proposal_id", id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!latest || latest.locked_at) return NextResponse.json({ error: "This version was already sent. Create a new revision to draft changes." }, { status: 409 });

  const client = proposal.client as unknown as { name: string; industry: string | null; domain: string | null; notes: string | null };
  const deal = proposal.opportunity as unknown as { title: string; value_cents: number | null; notes: string | null; source_detail: string | null } | null;
  const lang = proposal.language;

  // A ready store blueprint for this client (read through RLS), without sources/internal metadata.
  let blueprint: Record<string, unknown> | null = null;
  if (body.data.blueprint_id) {
    const { data: bp } = await supabase
      .from("store_blueprints")
      .select("content")
      .eq("organization_id", ws.organization.id)
      .eq("client_id", proposal.client_id)
      .eq("id", body.data.blueprint_id)
      .eq("status", "ready")
      .maybeSingle();
    const c = bp?.content as unknown as Blueprint | null;
    if (!c) return NextResponse.json({ error: "That store blueprint isn't available." }, { status: 404 });
    const strip = <T extends { sources?: unknown }>(x: T) => {
      const { sources: _s, ...rest } = x;
      void _s;
      return rest;
    };
    blueprint = {
      summary: c.summary,
      plan: strip(c.plan),
      storefront: strip(c.storefront),
      areas: c.areas.map((a) => ({ area: a.area, items: a.items.map(strip) })),
      apps: c.apps.map((a) => ({ category: a.category, name: a.name, why: a.why })),
      phases: c.phases,
      launch_checklist_items: c.launch_checklist.length,
      open_questions: c.open_questions,
    };
  }

  // Shopify's latest, chosen by the person: official updates (analysed) + the client's store profile.
  let shopify: { store: Record<string, unknown> | null; updates: Record<string, unknown>[] } | undefined;
  if (body.data.shopify_update_ids.length) {
    const [{ data: updates }, { data: stores }, { data: matches }] = await Promise.all([
      supabase.from("shopify_updates").select("id, title, url, published_at, analysis").in("id", body.data.shopify_update_ids).not("analysis", "is", null),
      supabase.from("client_stores").select("id, domain, plan, markets, business_model, storefront, theme_name, apps, goals").eq("organization_id", ws.organization.id).eq("client_id", proposal.client_id),
      supabase.from("shopify_matches").select("update_id, store_id, reasons, opportunity").eq("organization_id", ws.organization.id).in("update_id", body.data.shopify_update_ids),
    ]);
    const storeIds = new Set((stores ?? []).map((st) => st.id));
    shopify = {
      store: stores?.length
        ? Object.fromEntries(
            Object.entries(stores[0])
              .filter(([k]) => k !== "id")
              .map(([k, v]) => [k, Array.isArray(v) ? (v.length ? v : "unknown") : (v ?? "unknown")]),
          )
        : null,
      updates: (updates ?? []).map((u) => {
        const a = u.analysis as unknown as Record<string, unknown>;
        const match = (matches ?? []).find((m) => m.update_id === u.id && storeIds.has(m.store_id));
        return {
          title: u.title,
          official_url: u.url,
          announced: u.published_at.slice(0, 7),
          summary: a.summary,
          why_it_matters: a.why_it_matters,
          release_status: a.release_status,
          eligible_plans: a.eligible_plans,
          regions: a.regions,
          prerequisites: a.prerequisites,
          how_gufi_helps: a.agency_angle,
          ...(match ? { fit_for_this_client: match.reasons, opportunity_for_this_client: match.opportunity } : {}),
        };
      }),
    };
  }

  const started = performance.now();
  let response;
  try {
    response = await claude().beta.messages.parse({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: betaZodOutputFormat(DraftSchema) },
      system: systemPrompt(lang),
      messages: [
        {
          role: "user",
          content: userPrompt({
            lang,
            proposalTitle: proposal.title,
            client,
            deal: deal
              ? { title: deal.title, value_usd: deal.value_cents !== null ? (deal.value_cents / 100).toFixed(2) : null, notes: deal.notes, source_detail: deal.source_detail }
              : null,
            existing: Object.fromEntries(sectionsOf(latest.content).map((s) => [s.key, s.body])),
            notes: body.data.notes,
            instructions: body.data.instructions,
            shopify,
            blueprint,
          }),
        },
      ],
    });
  } catch (e) {
    const message =
      e instanceof Anthropic.RateLimitError
        ? "Claude is busy right now. Try again in a minute."
        : e instanceof Anthropic.AuthenticationError
          ? "Claude's API key isn't valid. An admin needs to check ANTHROPIC_API_KEY."
          : e instanceof Anthropic.APIError
            ? `Claude couldn't draft this (${e.status ?? "error"}). Try again.`
            : "Claude couldn't draft this. Try again.";
    await logAiRun({
      organizationId: ws.organization.id,
      userId: ws.user.id,
      feature: "proposal.draft",
      subjectType: "proposal",
      subjectId: id,
      status: "failed",
      durationMs: performance.now() - started,
      error: e instanceof Error ? e.message : String(e),
    });
    return NextResponse.json({ error: message }, { status: 502 });
  }

  const durationMs = performance.now() - started;
  const base = { organizationId: ws.organization.id, userId: ws.user.id, feature: "proposal.draft", subjectType: "proposal", subjectId: id, usage: response.usage, durationMs, requestId: response._request_id };

  if (response.stop_reason === "refusal") {
    await logAiRun({ ...base, status: "refused", error: response.stop_details?.category ?? "refusal" });
    return NextResponse.json({ error: "Claude declined to draft from this material. Try rephrasing the notes." }, { status: 422 });
  }
  const parsed = response.parsed_output ? DraftSchema.safeParse(response.parsed_output) : null;
  if (!parsed?.success) {
    await logAiRun({ ...base, status: "failed", error: response.stop_reason === "max_tokens" ? "max_tokens" : "unparseable output" });
    return NextResponse.json({ error: "Claude's draft came back incomplete. Try again with shorter notes." }, { status: 502 });
  }
  await logAiRun({ ...base, status: "succeeded" });

  // Shape it for the editor (strings, as typed in the form), with sane limits.
  const d = parsed.data;
  return NextResponse.json({
    sections: Object.fromEntries(SECTION_KEYS.map((k) => [k, (d.sections[k] ?? "").trim().slice(0, 20000)])),
    items: d.items.slice(0, 30).map((i) => ({
      name: i.name.trim().slice(0, 200) || "—",
      description: i.description.trim().slice(0, 2000),
      quantity: Number.isFinite(i.quantity) && i.quantity > 0 ? String(Math.round(i.quantity * 100) / 100) : "1",
      unit_price: i.unit_price_usd !== null && Number.isFinite(i.unit_price_usd) && i.unit_price_usd >= 0 ? i.unit_price_usd.toFixed(2) : "",
      price_source: i.price_source,
      optional: Boolean(i.optional),
    })),
    open_questions: d.open_questions.map((q) => q.trim()).filter(Boolean).slice(0, 15),
  });
}
