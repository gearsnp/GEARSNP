import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Site settings (single row, id = 1). Wrapped in React cache() so the root layout,
 * store layout, metadata and page share ONE query per page render instead of four.
 */
export const getSiteSettings = cache(async () => {
  const { data } = await createPublicClient()
    .from("settings")
    .select("*")
    .eq("id", 1)
    .single();
  return data;
});
