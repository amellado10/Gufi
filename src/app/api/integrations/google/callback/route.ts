// Google sends the person back here after they approve (or cancel) calendar access.
import { NextResponse, type NextRequest } from "next/server";
import { getWorkspace } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { encryptSecret } from "@/integrations/google/crypto";
import { checkCallback, exchangeCode, googleConfigured, OAUTH_COOKIE } from "@/integrations/google/oauth";

export async function GET(request: NextRequest) {
  const back = (result: string) => {
    const res = NextResponse.redirect(new URL(`/calendar?google=${result}`, request.url));
    res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/integrations/google" });
    return res;
  };

  const ws = await getWorkspace();
  if (!ws) return NextResponse.redirect(new URL("/sign-in?next=/calendar", request.url));
  if (!googleConfigured()) return back("not_configured");

  const params = request.nextUrl.searchParams;
  if (params.get("error")) return back(params.get("error") === "access_denied" ? "cancelled" : "error");
  const verifier = checkCallback(request.cookies.get(OAUTH_COOKIE)?.value, params.get("state"), ws.user.id);
  const code = params.get("code");
  if (!verifier || !code) return back("expired");

  try {
    const { refreshToken, email, canReadCalendar, canWrite } = await exchangeCode(code, verifier);
    if (!canReadCalendar) return back("no_calendar_permission");
    const supabase = await createClient();
    const { error } = await supabase.rpc("save_calendar_connection", {
      p_google_email: email ?? "",
      p_token_ciphertext: encryptSecret(refreshToken),
      p_can_write: canWrite,
    });
    if (error) return back("error");
    return back("connected");
  } catch {
    return back("error");
  }
}
