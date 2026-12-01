"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { analyseMatch, saveMatch, type BulletPatch } from "@/app/dashboard/match/actions";
import type { DroppedBullet, MatchView, PickableJob, ViewBullet } from "@/lib/match/schema";
import { ExportDialog } from "@/components/export/export-dialog";
import { fieldInput, fieldLabel } from "@/components/tracker/add-job-dialog";
import { ScoreRing } from "./score-ring";
import { SkillChips } from "./skill-chips";
import { TailoredBulletCard } from "./tailored-bullet-card";
import { SaveMatchDialog } from "./save-match-dialog";

type Props = {
  jobs: PickableJob[];
  selectedJobId: string | null;
  initialPost: string;
  initialView: MatchView | null;
  /** The selected job couldn't be found (deleted, or not the user's). */
  missingJob: boolean;
};

const NEW = "__new__";
const TILE = "bg-amber text-[#14122b]";

function droppedMessage(dropped: DroppedBullet[]): string | null {
  if (!dropped.length) return null;
  const terms = [...new Set(dropped.flatMap((d) => d.terms))].slice(0, 6);
  const n = dropped.length;
  const what = n === 1 ? "1 suggestion" : `${n} suggestions`;
  return terms.length
    ? `We removed ${what} because ${n === 1 ? "it" : "they"} mentioned things that aren't in your profile: ${terms.join(", ")}.`
    : `We removed ${what} because ${n === 1 ? "it" : "they"} didn't match your profile exactly.`;
}

// The export uses an approval only while the profile bullet it was made for is unchanged.
const usable = (bullets: ViewBullet[]) => bullets.filter((b) => b.accepted_text !== null && !b.stale);

function CvExportSummary({ bullets }: { bullets: ViewBullet[] }) {
  const used = usable(bullets).length;
  const stale = bullets.filter((b) => b.accepted_text !== null && b.stale).length;
  return (
    <>
      <p>
        Your profile, with{" "}
        <strong className="text-ink">{used === 1 ? "1 approved bullet" : `${used} approved bullets`}</strong> for this job and
        your original bullets everywhere else. Skills this job asks for come first. Nothing new is written.
      </p>
      {used === 0 && <p className="mt-2 text-muted">You haven&apos;t approved any bullets, so this is your CV as it is.</p>}
      {stale > 0 && (
        <p className="mt-2 rounded-xl bg-tint px-3 py-2 text-tint-fg">
          {stale === 1 ? "1 approved bullet is" : `${stale} approved bullets are`} out of date: you changed the profile bullet after
          approving it, so the PDF uses your current wording instead. Re-analyse to tailor it again.
        </p>
      )}
    </>
  );
}

function exportWarning(bullets: ViewBullet[]): React.ReactNode {
  const terms = [...new Set(usable(bullets).flatMap((b) => b.warnings))];
  if (!terms.length) return null;
  return (
    <>
      <strong>Not in your profile:</strong> <span dir="auto">{terms.join(", ")}</span>. These come from your own edits, so
      they&apos;re kept, but make sure they&apos;re true before you send the CV.
    </>
  );
}

export function MatchWorkspace({ jobs, selectedJobId, initialPost, initialView, missingJob }: Props) {
  const router = useRouter();
  const [post, setPost] = useState(initialPost);
  const [view, setView] = useState<MatchView | null>(initialView);
  const [error, setError] = useState<string | null>(missingJob ? "That job no longer exists. Pick another or paste a post." : null);
  const [notice, setNotice] = useState<string | null>(null);
  const [analysing, startAnalyse] = useTransition();
  const [saving, startSave] = useTransition();
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const selected = jobs.find((j) => j.id === selectedJobId) ?? null;
  const heading = view?.title ?? selected?.title ?? "New job post";
  const sub = view ? view.company : selected?.company;
  const approvedCount = view?.bullets.filter((b) => b.accepted_text !== null).length ?? 0;

  function pick(id: string) {
    router.push(id === NEW ? "/dashboard/match" : `/dashboard/match?job=${id}`);
  }

  function analyse() {
    setError(null);
    setNotice(null);
    startAnalyse(async () => {
      const res = await analyseMatch({ jobId: selectedJobId, postText: post });
      if (!res.ok) return setError(res.message);
      setView(res.view);
      if (res.view.jobId) router.refresh(); // keep the server-rendered score/list in sync
    });
  }

  function save(title: string, company: string) {
    if (!view) return;
    setSaveError(null);
    startSave(async () => {
      const res = await saveMatch({
        postText: view.postText,
        title,
        company,
        result: {
          match_score: view.score,
          matched_skills: view.matched_skills,
          missing_skills: view.missing_skills,
          tailored: view.bullets.map((b) => ({ experience_id: b.experience_id, original: b.original, rewritten: b.rewritten })),
          dropped: view.dropped,
        },
      });
      if (!res.ok) return setSaveError(res.message);
      setSaveOpen(false);
      setView(res.view);
      setNotice("Saved to your tracker.");
      router.replace(`/dashboard/match?job=${res.view.jobId}`);
    });
  }

  function patchBullet(p: BulletPatch) {
    setView((v) => (v ? { ...v, bullets: v.bullets.map((b) => (b.id === p.id ? { ...b, ...p } : b)) } : v));
  }

  function needsSave() {
    setNotice("Save this job to your tracker first. Your edits and choices are stored with it.");
    setSaveError(null);
    setSaveOpen(true);
  }

  const dropped = view ? droppedMessage(view.dropped) : null;
  const postChanged = view !== null && post.trim() !== view.postText.trim();

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 px-1 pt-2">
        <div>
          <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-accent-text">Step 2 · Job match</p>
          <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.02] tracking-[-1.2px] text-ink sm:text-[52px] sm:tracking-[-1.6px]">
            See how you fit,
            <br />
            <span className="text-accent-text">before you apply.</span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {view?.jobId && (
            <Link
              href={`/dashboard/letter?job=${view.jobId}`}
              className="flex min-h-12 items-center rounded-[14px] border border-line bg-surface px-5 text-[15px] font-semibold text-ink hover:bg-tint"
            >
              Write cover letter →
            </Link>
          )}
          {view && !view.jobId && (
            <button
              type="button"
              onClick={() => {
                setSaveError(null);
                setSaveOpen(true);
              }}
              className="min-h-12 rounded-[14px] border border-line bg-surface px-5 text-[15px] font-semibold text-ink hover:bg-tint"
            >
              Save to tracker
            </button>
          )}
          <button
            type="button"
            disabled={!view?.jobId || analysing}
            title={view?.jobId ? "Exports only the bullets you approved" : "Save this job to your tracker first"}
            onClick={() => setExportOpen(true)}
            className="min-h-12 rounded-[14px] bg-deep px-6 text-[15px] font-semibold text-white shadow-cta hover:opacity-90 disabled:opacity-60 dark:bg-accent"
          >
            Export tailored CV{approvedCount ? ` (${approvedCount})` : ""}
          </button>
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-2xl bg-tint px-4 py-3 text-sm font-medium text-tint-fg">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-stretch gap-6">
        <section
          aria-labelledby="job-heading"
          className="flex min-w-0 flex-[1_1_360px] flex-col gap-4 rounded-3xl bg-surface p-5 shadow-card sm:p-6"
        >
          <div className="flex items-center gap-3.5">
            <span aria-hidden="true" className={`flex h-[52px] w-[52px] flex-none items-center justify-center rounded-2xl font-display text-[22px] font-extrabold ${TILE}`}>
              {(sub || heading).charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <h2 id="job-heading" className="truncate font-display text-xl font-bold tracking-[-0.3px] text-ink">
                {heading}
              </h2>
              {sub && <p className="truncate text-sm text-muted">{sub}</p>}
            </div>
          </div>

          <label className={fieldLabel}>
            Job
            <select className={fieldInput} value={selectedJobId ?? NEW} onChange={(e) => pick(e.target.value)} disabled={analysing}>
              <option value={NEW}>Paste a new job post</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                  {j.company ? ` · ${j.company}` : ""}
                  {j.match_score != null ? ` · ${j.match_score}%` : ""}
                </option>
              ))}
            </select>
          </label>

          <label className={fieldLabel}>
            Job post
            <textarea
              rows={9}
              value={post}
              maxLength={20_000}
              placeholder="Paste the full job ad here: the role, requirements and nice-to-haves."
              onChange={(e) => setPost(e.target.value)}
              className="box-border w-full resize-y rounded-2xl border border-line bg-sunken p-4 text-[13px] leading-relaxed text-body placeholder:text-faint focus:outline-2 focus:outline-accent"
            />
          </label>

          {error && (
            <p role="alert" className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={analyse}
            disabled={analysing || post.trim().length === 0}
            className="min-h-12 rounded-[14px] bg-accent text-[15px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {analysing ? "Reading the job post…" : view ? "Re-analyse match" : "Analyse match"}
          </button>
          {view?.jobId && <p className="text-xs text-muted">Re-analysing replaces this job&apos;s score and tailored bullets.</p>}
          {postChanged && <p className="text-xs text-muted">You changed the post since the last analysis.</p>}
        </section>

        <section
          aria-label="Match result"
          aria-busy={analysing}
          className="flex min-w-0 flex-[1.3_1_440px] flex-wrap items-center justify-center gap-8 rounded-3xl bg-deep p-6 text-white sm:justify-start sm:p-8"
        >
          {view ? (
            <>
              <ScoreRing score={view.score} />
              <SkillChips matched={view.matched_skills} missing={view.missing_skills} />
            </>
          ) : (
            <p className="max-w-sm text-[15px] leading-relaxed text-[#C9C4E0]">
              {analysing
                ? "Comparing the post with your profile…"
                : "Paste a job post, or pick one from your tracker, then press Analyse match. You'll see your fit, your gaps, and bullets reworded from your own profile."}
            </p>
          )}
        </section>
      </div>

      {view && (
        <section aria-labelledby="tailored-heading" className="flex flex-col gap-[18px] rounded-3xl bg-surface p-5 shadow-card sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="tailored-heading" className="font-display text-2xl tracking-[-0.4px] text-ink">
              Tailored bullets
            </h2>
            <span className="rounded-full bg-green-bg px-3 py-1.5 text-xs font-semibold text-green-fg">Reworded from your profile only</span>
          </div>
          {dropped && <p className="rounded-xl bg-amber-bg px-3.5 py-2.5 text-sm text-amber-fg">{dropped}</p>}
          {view.bullets.length ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {view.bullets.map((b) => (
                <TailoredBulletCard key={b.id ?? `${b.experience_id}-${b.bullet_index}`} bullet={b} onNeedsSave={needsSave} onChange={patchBullet} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">
              No safe rewrites for this job. Your bullets may already say it best, or there wasn&apos;t enough in your profile
              to reword without adding things.
            </p>
          )}
        </section>
      )}

      <SaveMatchDialog
        open={saveOpen}
        initialTitle={view?.title ?? ""}
        initialCompany={view?.company ?? ""}
        busy={saving}
        error={saveError}
        onClose={() => setSaveOpen(false)}
        onSave={save}
      />

      {view?.jobId && (
        <ExportDialog
          open={exportOpen}
          title="Export tailored CV"
          summary={<CvExportSummary bullets={view.bullets} />}
          warning={exportWarning(view.bullets)}
          href={(size) => `/api/export/cv?jobId=${view.jobId}&size=${size}`}
          onClose={() => setExportOpen(false)}
        />
      )}
    </>
  );
}
