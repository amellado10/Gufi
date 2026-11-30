// Invite / password links sent by hand (e.g. on WhatsApp) open /auth/accept, which only uses up the
// one-time token when the person presses the button: link previews and scanners just load the page.
import { z } from "zod";

export const ACCEPT_TYPES = ["invite", "recovery"] as const;
export type AcceptType = (typeof ACCEPT_TYPES)[number];

export const acceptLinkInput = z.object({
  token_hash: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  type: z.enum(ACCEPT_TYPES),
});

export function acceptLinkUrl(site: string, tokenHash: string, type: AcceptType) {
  const url = new URL("/auth/accept", site);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", type);
  return url.toString();
}
