import "server-only"; // build fails if this is ever imported from client code
import { createClient } from "@supabase/supabase-js";

// The ONLY place a SUPABASE_SERVICE_ROLE_KEY client is created. It bypasses RLS, so it is used
// for nothing but calling the service_role-only functions (reserve/settle_ai_usage in
// src/lib/ai/usage.ts, extension_save_job in src/lib/extension/save.ts). Never run a
// table query through it, and never hand it user-controlled filters.
export function adminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
