import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { RESET_PATH } from "@/lib/auth/reset";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // Only allow same-site relative redirects.
  const rawNext = searchParams.get("next") ?? "/dashboard";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/dashboard";

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }
  // A recovery link that didn't work (expired, already used, opened in another browser):
  // send the user back to request a new one rather than to a generic login error.
  if (next === RESET_PATH) return NextResponse.redirect(`${origin}/forgot-password?error=link`);
  return NextResponse.redirect(`${origin}/login?error=auth`);
}
