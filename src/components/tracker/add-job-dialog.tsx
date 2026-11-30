"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createJob } from "@/app/dashboard/tracker/actions";
import { JobInput, firstIssue, type TrackerJob } from "@/lib/jobs/schema";

export const fieldInput =
  "min-h-[46px] rounded-xl border border-line bg-sunken px-3.5 text-[15px] text-ink placeholder:text-faint focus:outline-2 focus:outline-accent";
export const fieldLabel = "flex flex-col gap-1.5 text-xs font-semibold text-muted";
export const secondaryButton =
  "min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-tint disabled:opacity-60";
export const primaryButton =
  "min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (job: TrackerJob) => void;
};

const EMPTY = { title: "", company: "", post_text: "" };

export function AddJobDialog({ open, onClose, onCreated }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setValues(EMPTY);
      setError(null);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = JobInput.safeParse(values);
    if (!parsed.success) {
      setError(firstIssue(parsed.error));
      return;
    }
    setError(null);
    startSaving(async () => {
      const res = await createJob(parsed.data);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onCreated(res.job);
    });
  }

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      aria-labelledby="add-job-title"
      className="m-auto w-[min(92vw,520px)] rounded-3xl border border-line bg-surface p-0 text-body shadow-card backdrop:bg-deep/50"
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-6">
        <h2 id="add-job-title" className="font-display text-xl font-bold tracking-tight text-ink">
          Add a job
        </h2>
        <label className={fieldLabel}>
          Job title
          <input
            className={fieldInput}
            value={values.title}
            maxLength={200}
            required
            autoFocus
            aria-invalid={error === "Add a job title" || undefined}
            onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))}
          />
        </label>
        <label className={fieldLabel}>
          <span>
            Company <span className="font-normal text-faint">(optional)</span>
          </span>
          <input
            className={fieldInput}
            value={values.company}
            maxLength={200}
            autoComplete="organization"
            onChange={(e) => setValues((v) => ({ ...v, company: e.target.value }))}
          />
        </label>
        <label className={fieldLabel}>
          <span>
            Job post <span className="font-normal text-faint">(optional — paste the ad here)</span>
          </span>
          <textarea
            className={`${fieldInput} min-h-32 resize-y py-3 leading-relaxed`}
            value={values.post_text}
            maxLength={20_000}
            onChange={(e) => setValues((v) => ({ ...v, post_text: e.target.value }))}
          />
        </label>
        {error && (
          <p role="alert" className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButton}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={primaryButton}>
            {saving ? "Adding…" : "Add job"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
