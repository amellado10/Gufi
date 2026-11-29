import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { siteUrl } from "@/lib/env";

// Google sign-in for a person's own calendar. Authorization-code flow with PKCE and a one-time
// `state`, both kept in a short-lived httpOnly cookie. Plain fetch, no Google SDK.
// Scope `calendar.events` (owner decision 2026-11-29): read events, and create/update/cancel the
// meeting invites the person explicitly sends from Güfi OS. Nothing is written automatically.

export const WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const READ_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
export const GOOGLE_SCOPES = ["openid", "email", WRITE_SCOPE];
export const OAUTH_COOKIE = "gufi_google_oauth";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_TOKEN_KEY);
}

export function redirectUri(): string {
  return `${siteUrl()}/api/integrations/google/callback`;
}

// Google said the refresh token no longer works (revoked, expired or password changed).
export class GoogleReconnectNeeded extends Error {}

const b64url = (buf: Buffer) => buf.toString("base64url");

export function newOAuthAttempt(userId: string) {
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { cookie: JSON.stringify({ state, verifier, uid: userId }), state, challenge };
}

export function authorizationUrl(state: string, challenge: string): string {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline", // gives a refresh token
    prompt: "consent", // …every time, so reconnecting always works
    include_granted_scopes: "false",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

// Checks the callback against the cookie set when the flow started. Returns the PKCE verifier.
export function checkCallback(cookieValue: string | undefined, returnedState: string | null, userId: string): string | null {
  if (!cookieValue || !returnedState) return null;
  let saved: { state?: unknown; verifier?: unknown; uid?: unknown };
  try {
    saved = JSON.parse(cookieValue);
  } catch {
    return null;
  }
  if (typeof saved.state !== "string" || typeof saved.verifier !== "string" || saved.uid !== userId) return null;
  const a = Buffer.from(saved.state);
  const b = Buffer.from(returnedState);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return saved.verifier;
}

type TokenResponse = { access_token?: string; refresh_token?: string; id_token?: string; scope?: string; error?: string; error_description?: string };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", ...params }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || body.error) {
    if (body.error === "invalid_grant") throw new GoogleReconnectNeeded("Google needs you to connect again.");
    throw new Error(`Google sign-in failed (${body.error ?? res.status}).`);
  }
  return body;
}

// The email in an ID token that came straight from Google's token endpoint over TLS (Google
// documents that such tokens don't need their signature re-checked).
export function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown };
    return typeof claims.email === "string" ? claims.email : null;
  } catch {
    return null;
  }
}

export async function exchangeCode(code: string, verifier: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri() });
  if (!t.refresh_token) throw new Error("Google didn't return offline access.");
  const scopes = (t.scope ?? "").split(" ");
  const canWrite = scopes.includes(WRITE_SCOPE);
  return { refreshToken: t.refresh_token, email: emailFromIdToken(t.id_token), canReadCalendar: canWrite || scopes.includes(READ_SCOPE), canWrite };
}

export async function accessTokenFrom(refreshToken: string): Promise<string> {
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
  if (!t.access_token) throw new Error("Google didn't return an access token.");
  return t.access_token;
}

// Best effort: disconnecting still removes the token from Güfi OS if Google can't be reached.
export async function revokeToken(token: string): Promise<void> {
  await fetch(REVOKE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}
