import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { LETTER_LANGS } from "@/lib/letter/schema";
import { letterHtml, letterTitle, PAPER_SIZES, type LetterDoc } from "@/lib/export/html";
import { htmlToPdf } from "@/lib/export/pdf";
import { claimExport, exportError, pdfResponse, RATE_LIMIT_MESSAGE } from "@/lib/export/respond";

// A saved cover letter as PDF, exactly as stored (including the user's edits). No AI call.
// Loaded through the user's session: RLS (cover_letters_own) only shows letters on their own jobs.

export const maxDuration = 30;

const Query = z.object({
  id: z.uuid(),
  size: z.enum(PAPER_SIZES).default("a4"),
  tz: z.string().max(64).optional(),
});

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const q = Query.safeParse({ id: sp.get("id") ?? undefined, size: sp.get("size") ?? undefined, tz: sp.get("tz") ?? undefined });
  if (!q.success) return exportError("bad_request", "Pick a letter and a paper size.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return exportError("unauthenticated", "Sign in to download your letter.");

  const { data: letter } = await supabase.from("cover_letters").select("id, job_id, language, body").eq("id", q.data.id).maybeSingle();
  const lang = LETTER_LANGS.find((l) => l === letter?.language);
  if (!letter || !lang) return exportError("not_found", "That letter doesn't exist.");

  const [{ data: job }, { data: me }] = await Promise.all([
    supabase.from("jobs").select("title, company").eq("id", letter.job_id as string).maybeSingle(),
    supabase.from("profiles").select("full_name, email, location").maybeSingle(),
  ]);
  if (!job) return exportError("not_found", "That letter doesn't exist.");

  try {
    if (!(await claimExport(supabase, "letter"))) return exportError("rate_limited", RATE_LIMIT_MESSAGE);
  } catch (e) {
    console.error("claim_export failed", e);
    return exportError("render_failed", "Couldn't export right now. Try again.");
  }

  const doc: LetterDoc = {
    lang,
    body: letter.body as string,
    sender: {
      name: (me?.full_name as string | null) ?? null,
      email: (me?.email as string | null) ?? null,
      location: (me?.location as string | null) ?? null,
    },
    job: { title: job.title as string, company: (job.company as string | null) ?? null },
    date: new Date(),
    timeZone: q.data.tz,
  };

  try {
    const pdf = await htmlToPdf(letterHtml(doc, q.data.size), q.data.size);
    return pdfResponse(pdf, `${letterTitle(doc)} (${lang.toUpperCase()}).pdf`);
  } catch (e) {
    console.error("Letter export failed", e);
    return exportError("render_failed", "Couldn't create the PDF. Try again.");
  }
}
