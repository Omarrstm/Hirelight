"use client";

import { useEffect, useRef, useState } from "react";
import { fieldInput, fieldLabel, primaryButton, secondaryButton } from "@/components/tracker/add-job-dialog";

type Props = {
  open: boolean;
  initialTitle: string;
  initialCompany: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (title: string, company: string) => void;
};

/** Title + company for a job created from a pasted post (prefilled from the post when found). */
export function SaveMatchDialog({ open, initialTitle, initialCompany, busy, error, onClose, onSave }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(initialTitle);
  const [company, setCompany] = useState(initialCompany);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setTitle(initialTitle);
      setCompany(initialCompany);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, initialTitle, initialCompany]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="save-match-title"
      className="m-auto w-[min(440px,calc(100vw-32px))] rounded-3xl border border-line bg-surface p-0 text-body shadow-card backdrop:bg-deep/50"
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSave(title, company);
        }}
        className="flex flex-col gap-4 p-6"
      >
        <h2 id="save-match-title" className="font-display text-2xl font-bold tracking-tight text-ink">
          Save to tracker
        </h2>
        <p className="text-sm text-muted">The job goes into your Saved column with this match and its tailored bullets.</p>
        <label className={fieldLabel}>
          Job title
          <input className={fieldInput} value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className={fieldLabel}>
          Company
          <input className={fieldInput} value={company} maxLength={200} onChange={(e) => setCompany(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={busy || !title.trim()}>
            {busy ? "Saving…" : "Save job"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
