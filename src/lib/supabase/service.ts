import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

// Privileged database client (bypasses RLS). Server-only, and used ONLY by background jobs that
// write public knowledge or run without a signed-in user (the daily Shopify job). Never import it
// from pages, actions or anything that handles a person's request.
export function serviceClient(): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("The background job isn't configured (SUPABASE_SECRET_KEY is missing).");
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
