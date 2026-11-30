// Daily Shopify intelligence job, called by Vercel Cron (see vercel.json). Protected by CRON_SECRET.
import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/features/shopify/cron-auth";
import { runShopifyJob } from "@/features/shopify/job";

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  try {
    const result = await runShopifyJob({ trigger: "cron" });
    if (result.skipped) return NextResponse.json({ ok: true, skipped: "another run is in progress" });
    const s = result.stats;
    return NextResponse.json({ ok: result.errors.length === 0, inserted: s.inserted, changed: s.changed, analyzed: s.analyzed, reviewed: s.reviewed, matches: s.matches, briefings: s.briefings, errors: result.errors.length });
  } catch {
    return NextResponse.json({ ok: false, error: "The job failed to start." }, { status: 500 });
  }
}
