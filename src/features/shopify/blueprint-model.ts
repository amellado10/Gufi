// Store blueprints (the "Shopify brain"): brief input, the shape Claude returns, and source
// filtering. Pure: shared by the server, pages and tests.
import { z } from "zod";

export const AREAS = [
  { key: "catalog", label: "Catalog & data" },
  { key: "markets", label: "Markets & international" },
  { key: "payments", label: "Payments" },
  { key: "shipping", label: "Shipping & fulfilment" },
  { key: "taxes", label: "Taxes & invoicing" },
  { key: "checkout", label: "Checkout & customizations" },
  { key: "b2b", label: "B2B / wholesale" },
  { key: "pos", label: "POS & physical stores" },
  { key: "marketing", label: "Marketing & retention" },
  { key: "seo", label: "SEO & content" },
  { key: "analytics", label: "Analytics & tracking" },
  { key: "automation", label: "Automation" },
  { key: "operations", label: "Operations & security" },
] as const;
export type AreaKey = (typeof AREAS)[number]["key"];

export const BUDGETS = [
  { value: "lean", label: "Lean (essentials, fewer paid apps)" },
  { value: "standard", label: "Standard" },
  { value: "premium", label: "Premium (best-in-class)" },
] as const;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .transform((v) => v || null);

export const briefInput = z.object({
  client_id: z.uuid("Choose the client."),
  sells: z.string().trim().min(3, "Say what they sell.").max(1000),
  catalog: text(500), // SKUs, variants, custom products
  orders: text(300), // monthly orders now / expected, AOV
  markets: text(300), // countries and languages
  channels: text(600), // online, physical stores, marketplaces, social, B2B
  current_platform: text(300),
  integrations: text(800), // ERP, POS, 3PL, CRM…
  fulfilment: text(500),
  special: text(800), // subscriptions, bundles, personalization, pre-orders…
  budget: z.enum(["lean", "standard", "premium"]),
  timeline: text(200),
  goals: z.string().trim().min(3, "What do they want to achieve?").max(1500),
  constraints: text(1500),
});
export type Brief = Omit<z.output<typeof briefInput>, "client_id">;

const Item = z.object({
  title: z.string(),
  detail: z.string(),
  priority: z.enum(["must", "should", "could"]),
  hours_low: z.number().nullable(),
  hours_high: z.number().nullable(),
  sources: z.array(z.number()),
});

// Stage 1 (research, with web tools): compact cited findings.
export const ResearchSchema = z.object({
  findings: z.array(z.object({ area: z.string(), finding: z.string(), sources: z.array(z.number()) })),
  sources: z.array(z.object({ n: z.number(), title: z.string(), url: z.string() })),
});
export type Research = z.infer<typeof ResearchSchema>;

// Stage 2 (writing, no tools) is split in two halves that run in parallel.
export const BlueprintCoreSchema = z.object({
  summary: z.string(),
  plan: z.object({ recommendation: z.enum(["basic", "grow", "advanced", "plus", "undecided"]), why: z.string(), alternatives: z.string(), sources: z.array(z.number()) }),
  storefront: z.object({ recommendation: z.string(), why: z.string(), sources: z.array(z.number()) }),
  areas: z.array(z.object({ area: z.enum(AREAS.map((a) => a.key) as [AreaKey, ...AreaKey[]]), items: z.array(Item) })),
});
export const BlueprintPlanSchema = z.object({
  apps: z.array(z.object({ category: z.string(), name: z.string(), why: z.string(), alternatives: z.string(), pricing_note: z.string(), sources: z.array(z.number()) })),
  phases: z.array(z.object({ name: z.string(), goal: z.string(), items: z.array(z.string()) })),
  launch_checklist: z.array(z.object({ item: z.string(), area: z.string() })),
  risks: z.array(z.string()),
  open_questions: z.array(z.string()),
});

export const BlueprintSchema = z.object({
  summary: z.string(),
  plan: z.object({ recommendation: z.enum(["basic", "grow", "advanced", "plus", "undecided"]), why: z.string(), alternatives: z.string(), sources: z.array(z.number()) }),
  storefront: z.object({ recommendation: z.string(), why: z.string(), sources: z.array(z.number()) }),
  areas: z.array(z.object({ area: z.enum(AREAS.map((a) => a.key) as [AreaKey, ...AreaKey[]]), items: z.array(Item) })),
  apps: z.array(z.object({ category: z.string(), name: z.string(), why: z.string(), alternatives: z.string(), pricing_note: z.string(), sources: z.array(z.number()) })),
  phases: z.array(z.object({ name: z.string(), goal: z.string(), items: z.array(z.string()) })),
  launch_checklist: z.array(z.object({ item: z.string(), area: z.string() })),
  risks: z.array(z.string()),
  open_questions: z.array(z.string()),
  sources: z.array(z.object({ n: z.number(), title: z.string(), url: z.string() })),
});
export type Blueprint = z.infer<typeof BlueprintSchema>;
export type Source = { n: number; title: string; url: string };

export const normalizeUrl = (u: string) => {
  try {
    const url = new URL(u.trim());
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
};

const clip = (s: string, n: number) => s.trim().slice(0, n);
const hours = (h: number | null) => (h === null || !Number.isFinite(h) ? null : Math.max(0, Math.min(2000, Math.round(h))));

// Keep only sources Claude actually retrieved during the research (https), renumber them 1..n,
// remap every reference and drop references to anything else. Clamp sizes.
export function finalizeBlueprint(b: Blueprint, retrieved: Set<string>): { content: Blueprint; sources: Source[] } {
  const kept: Source[] = [];
  const map = new Map<number, number>();
  for (const s of b.sources) {
    const url = normalizeUrl(s.url);
    if (!url || !url.startsWith("https://") || !retrieved.has(url) || kept.some((k) => k.url === url)) continue;
    const n = kept.length + 1;
    kept.push({ n, title: clip(s.title || url, 200), url });
    map.set(s.n, n);
  }
  const refs = (r: number[]) => [...new Set(r.map((n) => map.get(n)).filter((n): n is number => n !== undefined))];
  const content: Blueprint = {
    summary: clip(b.summary, 3000),
    plan: { ...b.plan, why: clip(b.plan.why, 1500), alternatives: clip(b.plan.alternatives, 1000), sources: refs(b.plan.sources) },
    storefront: { recommendation: clip(b.storefront.recommendation, 300), why: clip(b.storefront.why, 1500), sources: refs(b.storefront.sources) },
    areas: b.areas.slice(0, AREAS.length).map((a) => ({
      area: a.area,
      items: a.items.slice(0, 12).map((i) => ({ ...i, title: clip(i.title, 200), detail: clip(i.detail, 1500), hours_low: hours(i.hours_low), hours_high: hours(i.hours_high), sources: refs(i.sources) })),
    })),
    apps: b.apps.slice(0, 30).map((a) => ({
      category: clip(a.category, 80),
      name: clip(a.name, 120),
      why: clip(a.why, 800),
      alternatives: clip(a.alternatives, 400),
      pricing_note: refs(a.sources).length ? clip(a.pricing_note, 300) : "", // a price only with a source
      sources: refs(a.sources),
    })),
    phases: b.phases.slice(0, 6).map((p) => ({ name: clip(p.name, 120), goal: clip(p.goal, 500), items: p.items.slice(0, 20).map((x) => clip(x, 300)) })),
    launch_checklist: b.launch_checklist.slice(0, 60).map((c) => ({ item: clip(c.item, 300), area: clip(c.area, 60) })),
    risks: b.risks.slice(0, 15).map((x) => clip(x, 500)),
    open_questions: b.open_questions.slice(0, 20).map((x) => clip(x, 400)),
    sources: kept,
  };
  return { content, sources: kept };
}

export function totalHours(b: Pick<Blueprint, "areas">) {
  let low = 0;
  let high = 0;
  for (const a of b.areas)
    for (const i of a.items) {
      low += i.hours_low ?? i.hours_high ?? 0;
      high += i.hours_high ?? i.hours_low ?? 0;
    }
  return { low, high };
}

// Still "researching" after 10 minutes means the run was cut off.
export const isStuck = (status: string, createdAt: string, now = Date.now()) => (status === "researching" || status === "writing") && now - Date.parse(createdAt) > 12 * 60_000;
