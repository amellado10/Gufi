import { timingSafeEqual } from "node:crypto";

// Vercel Cron calls the job with "Authorization: Bearer <CRON_SECRET>". Anything else is refused.
export function isAuthorizedCron(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
