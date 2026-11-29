// Starts "Connect Google Calendar" for the signed-in person (read-only access to their own calendar).
import { NextResponse, type NextRequest } from "next/server";
import { getWorkspace } from "@/lib/auth";
import { authorizationUrl, googleConfigured, newOAuthAttempt, OAUTH_COOKIE } from "@/integrations/google/oauth";

export async function GET(request: NextRequest) {
  const ws = await getWorkspace();
  if (!ws) return NextResponse.redirect(new URL("/sign-in?next=/calendar", request.url));
  if (!googleConfigured()) return NextResponse.redirect(new URL("/calendar?google=not_configured", request.url));

  const attempt = newOAuthAttempt(ws.user.id);
  const res = NextResponse.redirect(authorizationUrl(attempt.state, attempt.challenge));
  res.cookies.set(OAUTH_COOKIE, attempt.cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // Google returns with a top-level GET
    path: "/api/integrations/google",
    maxAge: 600,
  });
  return res;
}
