import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { loadApprovedBullets } from "@/app/dashboard/match/load";
import { loadLetterProfile } from "@/app/dashboard/letter/load";
import { buildTailoredCv } from "@/lib/export/cv";
import { cvHtml, cvTitle, PAPER_SIZES } from "@/lib/export/html";
import { htmlToPdf } from "@/lib/export/pdf";
import { claimExport, exportError, pdfResponse, RATE_LIMIT_MESSAGE } from "@/lib/export/respond";

// Tailored CV as PDF: the profile, with the bullets the user APPROVED for this job and the
// original bullets everywhere else. Built from stored data only; no AI call.
// Every query runs through the user's session, so RLS limits it to their own rows.

export const maxDuration = 30;

const Query = z.object({ jobId: z.uuid(), size: z.enum(PAPER_SIZES).default("a4") });

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const q = Query.safeParse({ jobId: sp.get("jobId") ?? undefined, size: sp.get("size") ?? undefined });
  if (!q.success) return exportError("bad_request", "Pick a saved job and a paper size.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return exportError("unauthenticated", "Sign in to export your CV.");

  // The job must be visible to the caller. Without this check another user's job id would
  // quietly export the caller's own CV (RLS hides that job's approvals), so refuse instead.
  // Someone else's job and a missing job get the same answer.
  const { data: job } = await supabase.from("jobs").select("id, title, company, analysis").eq("id", q.data.jobId).maybeSingle();
  if (!job) return exportError("not_found", "That job doesn't exist.");

  const [profile, approved] = await Promise.all([loadLetterProfile(supabase), loadApprovedBullets(supabase, job.id as string)]);
  if (!profile) return exportError("no_profile", "Fill in your profile first.");

  try {
    if (!(await claimExport(supabase, "cv"))) return exportError("rate_limited", RATE_LIMIT_MESSAGE);
  } catch (e) {
    console.error("claim_export failed", e);
    return exportError("render_failed", "Couldn't export right now. Try again.");
  }

  const analysis = (job.analysis ?? {}) as { matched_skills?: unknown };
  const matched = Array.isArray(analysis.matched_skills) ? analysis.matched_skills.filter((s): s is string => typeof s === "string") : [];
  const doc = buildTailoredCv(profile, approved, matched);

  try {
    const pdf = await htmlToPdf(cvHtml(doc, q.data.size), q.data.size);
    const company = (job.company as string | null)?.trim();
    return pdfResponse(pdf, `${cvTitle(doc)}${company ? ` – ${company}` : ""}.pdf`);
  } catch (e) {
    console.error("CV export failed", e);
    return exportError("render_failed", "Couldn't create the PDF. Try again.");
  }
}
