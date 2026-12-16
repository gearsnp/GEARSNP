import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

type StaffCheck =
  | { ok: true; supabase: Awaited<ReturnType<typeof supabaseServer>>; userId: string }
  | { ok: false; status: 401 | 403; error: string };

/** Verifies the current session belongs to an admin or staff user. */
export async function checkStaff(): Promise<StaffCheck> {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401, error: "Unauthorized" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || !["admin", "staff"].includes(profile.role)) {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  return { ok: true, supabase, userId: user.id };
}

/** For route handlers: returns the session client, or a 401/403 response to send back. */
export async function requireStaff() {
  const check = await checkStaff();
  if (!check.ok) {
    return { response: NextResponse.json({ error: check.error }, { status: check.status }) } as const;
  }
  return { supabase: check.supabase } as const;
}
