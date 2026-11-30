// Shopify intelligence: labels, store profile input, and the shapes Claude must return.
// The AI schemas use plain types (simple JSON schema); results are clamped/validated again before
// they're stored.
import { z } from "zod";
import { CircleCheck, CircleExclamationPoint, Info, OctagonExclamationPoint, type LucideIcon } from "lucide-react";
import type { Tone } from "@/components/ui/badge";

export const URGENCY: Record<"critical" | "high" | "normal" | "low", { label: string; tone: Tone; icon: LucideIcon; rank: number }> = {
  critical: { label: "Critical", tone: "critical", icon: OctagonExclamationPoint, rank: 4 },
  high: { label: "High", tone: "warning", icon: CircleExclamationPoint, rank: 3 },
  normal: { label: "Normal", tone: "info", icon: Info, rank: 2 },
  low: { label: "Low", tone: "neutral", icon: CircleCheck, rank: 1 },
};
export type Urgency = keyof typeof URGENCY;

export const KIND_LABEL: Record<string, string> = {
  feature: "New feature",
  change: "Change",
  deprecation: "Deprecation",
  breaking: "Breaking change",
  security: "Security",
  fix: "Fix",
};
export const RELEASE_LABEL: Record<string, string> = {
  generally_available: "Generally available",
  preview: "Developer preview / beta",
  rolling_out: "Rolling out",
  deprecated: "Deprecated",
  sunset: "Removed / sunset",
  unknown: "Not stated",
};
export const SOURCE_LABEL = { merchant: "Merchant changelog", developer: "Developer changelog" } as const;

export const PLANS = [
  { value: "unknown", label: "Unknown" },
  { value: "basic", label: "Basic" },
  { value: "grow", label: "Grow (Shopify)" },
  { value: "advanced", label: "Advanced" },
  { value: "plus", label: "Shopify Plus" },
  { value: "plus_trial", label: "Plus trial" },
  { value: "development", label: "Development store" },
  { value: "other", label: "Other" },
] as const;
export const BUSINESS_MODELS = [
  { value: "unknown", label: "Unknown" },
  { value: "d2c", label: "D2C" },
  { value: "b2b", label: "B2B" },
  { value: "both", label: "D2C + B2B" },
] as const;
export const STOREFRONTS = [
  { value: "unknown", label: "Unknown" },
  { value: "theme", label: "Online Store theme" },
  { value: "headless", label: "Headless (Hydrogen / custom)" },
  { value: "both", label: "Theme + headless" },
] as const;
export const MATCH_STATUS = {
  new: "New",
  reviewing: "Reviewing",
  proposed: "Proposed to client",
  dismissed: "Dismissed",
  done: "Done",
} as const;
export type MatchStatus = keyof typeof MATCH_STATUS;

const list = (max: number, each: number) =>
  z
    .string()
    .trim()
    .max(4000)
    .transform((v) =>
      v
        .split(/[\n,]+/)
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, max)
        .map((x) => x.slice(0, each)),
    );

export const storeInput = z.object({
  client_id: z.uuid("Choose the client."),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
    .pipe(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Use the store's domain, like brand.com or brand.myshopify.com.").max(255)),
  plan: z.enum(PLANS.map((p) => p.value) as [string, ...string[]]),
  markets: z
    .string()
    .trim()
    .max(600)
    .transform((v) => [...new Set(v.toUpperCase().split(/[\s,;]+/).filter(Boolean))])
    .pipe(z.array(z.string().regex(/^[A-Z]{2}$/, "Use 2-letter country codes, like PA, CR, US.")).max(60)),
  business_model: z.enum(BUSINESS_MODELS.map((p) => p.value) as [string, ...string[]]),
  storefront: z.enum(STOREFRONTS.map((p) => p.value) as [string, ...string[]]),
  theme_name: z
    .string()
    .trim()
    .max(120)
    .transform((v) => v || null),
  apps: list(80, 80),
  api_version: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(z.string().regex(/^(\d{4}-\d{2}|unstable)$/, "Like 2026-10.").nullable()),
  custom_apps: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => v || null),
  goals: z
    .string()
    .trim()
    .max(2000)
    .transform((v) => v || null),
  notes: z
    .string()
    .trim()
    .max(4000)
    .transform((v) => v || null),
});

// ── What Claude returns ─────────────────────────────────────────────────────

export const AnalysisSchema = z.object({
  summary: z.string(),
  why_it_matters: z.string(),
  kind: z.enum(["feature", "change", "deprecation", "breaking", "security", "fix"]),
  urgency: z.enum(["critical", "high", "normal", "low"]),
  audience: z.enum(["merchants", "developers", "both"]),
  release_status: z.enum(["generally_available", "preview", "rolling_out", "deprecated", "sunset", "unknown"]),
  eligible_plans: z.array(z.enum(["all", "basic", "grow", "advanced", "plus", "not_stated"])),
  regions: z.string(),
  prerequisites: z.array(z.string()),
  deadline: z.string().nullable(),
  technical_plan: z.array(z.string()),
  testing: z.string(),
  effort: z.enum(["none", "hours", "days", "weeks", "unknown"]),
  agency_angle: z.string(),
  uncertainty: z.string(),
});
export type Analysis = z.infer<typeof AnalysisSchema>;

export const MatchSchema = z.object({
  matches: z.array(
    z.object({
      store_ref: z.string(),
      relevance: z.enum(["high", "medium", "low", "none"]),
      reasons: z.string(),
      opportunity: z.string(),
      client_value: z.string(),
      hours_low: z.number().nullable(),
      hours_high: z.number().nullable(),
      outreach_es: z.string(),
      outreach_en: z.string(),
    }),
  ),
});
export type MatchResult = z.infer<typeof MatchSchema>;

export const BriefingSchema = z.object({
  headline: z.string(),
  summary: z.string(),
  action_required: z.array(z.object({ ref: z.string(), action: z.string() })),
  highlights: z.array(z.object({ ref: z.string(), why: z.string() })),
});
export type Briefing = z.infer<typeof BriefingSchema>;

const clip = (s: string, n: number) => s.trim().slice(0, n);

// Clamp an analysis to sane sizes before storing it.
export function cleanAnalysis(a: Analysis): Analysis {
  return {
    ...a,
    summary: clip(a.summary, 1500),
    why_it_matters: clip(a.why_it_matters, 1500),
    regions: clip(a.regions, 300),
    prerequisites: a.prerequisites.slice(0, 8).map((x) => clip(x, 300)),
    deadline: a.deadline && /^\d{4}-\d{2}(-\d{2})?$/.test(a.deadline.trim()) ? a.deadline.trim() : null,
    technical_plan: a.technical_plan.slice(0, 10).map((x) => clip(x, 400)),
    testing: clip(a.testing, 800),
    agency_angle: clip(a.agency_angle, 800),
    uncertainty: clip(a.uncertainty, 800),
    eligible_plans: [...new Set(a.eligible_plans)].slice(0, 6),
  };
}

export const hoursLabel = (low: number | null, high: number | null) =>
  low === null && high === null ? null : low !== null && high !== null && low !== high ? `${low}–${high} h (estimate)` : `${low ?? high} h (estimate)`;

// Freshness: a daily job that hasn't succeeded in 36 hours is stale.
export function isStale(lastSuccess: string | null, now = Date.now()) {
  return !lastSuccess || now - Date.parse(lastSuccess) > 36 * 3600 * 1000;
}
