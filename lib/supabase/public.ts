import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Supabase client for public storefront data (products, teams, events, settings).
 * It never reads cookies, so pages using it can be cached and served from
 * Vercel's edge instead of being rebuilt on every visit.
 * Row Level Security still applies: this sees only what any visitor may see.
 */
export function createPublicClient(): SupabaseClient {
  if (!client) {
    client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
  }
  return client;
}
