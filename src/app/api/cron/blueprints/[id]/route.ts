// Starts a store blueprint's writing stage in its own function invocation (called by the server
// itself after the research stage). Protected by CRON_SECRET.
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAuthorizedCron } from "@/features/shopify/cron-auth";
import { runBlueprintStage } from "@/features/shopify/blueprint";

export const maxDuration = 300;

export async function POST(request: NextRequest, ctx: RouteContext<"/api/cron/blueprints/[id]">) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Unknown blueprint." }, { status: 404 });
  after(() => runBlueprintStage(id));
  return NextResponse.json({ ok: true }, { status: 202 });
}
