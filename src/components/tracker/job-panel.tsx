"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { deleteJob, updateJob } from "@/app/dashboard/tracker/actions";
import { relativeDate } from "@/lib/jobs/board";
import { JOB_STATUSES, JobPatch, STATUS_LABEL, firstIssue, type JobStatus, type TrackerJob } from "@/lib/jobs/schema";
import { fieldInput, fieldLabel, primaryButton, secondaryButton } from "./add-job-dialog";

type Props = {
  job: TrackerJob | null; // non-null = open
  now: number;
  onClose: () => void;
  onSaved: (job: TrackerJob) => void;
  onDeleted: (job: TrackerJob) => void;
};

type Form = { title: string; company: string; post_text: string; status: JobStatus };
const toForm = (j: TrackerJob): Form => ({
  title: j.title,
  company: j.company ?? "",
  post_text: j.post_text ?? "",
  status: j.status,
});

/** Side panel: edit a job, change its status, or delete it. */
export function JobPanel({ job, now, onClose, onSaved, onDeleted }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const jobId = job?.id ?? null;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (jobId && !d.open) d.showModal();
    if (!jobId && d.open) d.close();
  }, [jobId]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="job-panel-title"
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-none border-l border-line bg-surface p-0 text-body shadow-card backdrop:bg-deep/50 sm:w-[460px] sm:rounded-l-3xl"
    >
      {/* keyed so the form resets whenever a different job opens */}
      {job && <PanelBody key={job.id} job={job} now={now} onClose={onClose} onSaved={onSaved} onDeleted={onDeleted} />}
    </dialog>
  );
}

function PanelBody({ job, now, onClose, onSaved, onDeleted }: Props & { job: TrackerJob }) {
  const [form, setForm] = useState<Form>(() => toForm(job));
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, startBusy] = useTransition();

  // If the card moved on the board while the panel is open, follow it (unless the user changed status here).
  const [baseStatus, setBaseStatus] = useState(job.status);
  if (job.status !== baseStatus) {
    setBaseStatus(job.status);
    if (form.status === baseStatus) setForm((f) => ({ ...f, status: job.status }));
  }

  const saved = toForm(job);
  const changed = (Object.keys(form) as (keyof Form)[]).filter((k) => form[k].trim() !== saved[k].trim());

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!changed.length) {
      onClose();
      return;
    }
    const parsed = JobPatch.safeParse(Object.fromEntries(changed.map((k) => [k, form[k]])));
    if (!parsed.success) {
      setError(firstIssue(parsed.error));
      return;
    }
    setError(null);
    startBusy(async () => {
      const res = await updateJob(job.id, parsed.data);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onSaved(res.job);
    });
  }

  function remove() {
    setError(null);
    startBusy(async () => {
      const res = await deleteJob(job.id);
      if (!res.ok) {
        setError(res.message);
        setConfirming(false);
        return;
      }
      onDeleted(job);
    });
  }

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  return (
    <form onSubmit={save} noValidate className="flex h-full flex-col">
      <div className="flex items-start gap-3 border-b border-line px-6 py-5">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.4px] text-accent-text">
            {relativeDate(job.status, job.status_changed_at, now)}
          </p>
          <h2 id="job-panel-title" className="mt-1 font-display text-2xl font-bold tracking-tight text-ink">
            {job.title}
          </h2>
          {job.company && <p className="text-sm text-muted">{job.company}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-line text-ink hover:bg-tint"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
        <label className={fieldLabel}>
          Status
          <select className={fieldInput} value={form.status} onChange={(e) => set({ status: e.target.value as JobStatus })}>
            {JOB_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className={fieldLabel}>
          Job title
          <input className={fieldInput} value={form.title} maxLength={200} required onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className={fieldLabel}>
          Company
          <input className={fieldInput} value={form.company} maxLength={200} onChange={(e) => set({ company: e.target.value })} />
        </label>
        <label className={fieldLabel}>
          Job post
          <textarea
            className={`${fieldInput} min-h-48 resize-y py-3 leading-relaxed`}
            value={form.post_text}
            maxLength={20_000}
            placeholder="Paste the job ad here"
            onChange={(e) => set({ post_text: e.target.value })}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted">Match score</span>
            <span className="flex flex-wrap gap-1">
              <Link href={`/dashboard/match?job=${job.id}`} className="rounded-lg px-2 py-1.5 text-sm font-semibold text-accent-text hover:bg-tint">
                {job.match_score == null ? "Analyse match →" : "View match →"}
              </Link>
              <Link href={`/dashboard/letter?job=${job.id}`} className="rounded-lg px-2 py-1.5 text-sm font-semibold text-accent-text hover:bg-tint">
                Cover letter →
              </Link>
            </span>
          </div>
          {job.match_score == null ? (
            <p className="text-sm text-faint">No match score yet.</p>
          ) : (
            <div className="flex items-center gap-2">
              <span className="block h-1.5 flex-1 rounded-full bg-tint" aria-hidden="true">
                <span className="block h-1.5 rounded-full bg-accent" style={{ width: `${job.match_score}%` }} />
              </span>
              <span className="text-sm font-semibold text-tint-fg">{job.match_score}%</span>
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg">
            {error}
          </p>
        )}
      </div>

      <div className="border-t border-line px-6 py-4">
        {confirming ? (
          <div role="group" aria-labelledby="confirm-delete" className="flex flex-col gap-3 rounded-2xl bg-danger-bg p-4">
            <p id="confirm-delete" className="text-sm text-danger-fg">
              Delete <strong>{job.title}</strong>
              {job.company ? <> at <strong>{job.company}</strong></> : null}? Its cover letters and tailored bullets are
              deleted too. This can&apos;t be undone.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)} disabled={busy} autoFocus className={secondaryButton}>
                Keep job
              </button>
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                className="min-h-11 rounded-xl bg-danger-fg px-4 text-sm font-semibold text-surface hover:opacity-90 disabled:opacity-60"
              >
                {busy ? "Deleting…" : "Delete job"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={busy}
              className="min-h-11 rounded-xl px-3 text-sm font-medium text-danger-fg hover:bg-danger-bg"
            >
              Delete
            </button>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>
                Cancel
              </button>
              <button type="submit" disabled={busy || !changed.length} className={primaryButton}>
                {busy ? "Saving…" : "Save changes"}
              </button>
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
