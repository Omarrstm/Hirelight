"use client";

import { useEffect, useRef } from "react";

type Props = {
  open: boolean;
  label: string; // "English · Warm"
  onConfirm: () => void;
  onCancel: () => void;
};

/** Asks before a new letter replaces one the user edited. */
export function ConfirmReplaceDialog({ open, label, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby="regen-title"
      className="m-auto w-[min(92vw,460px)] rounded-3xl border border-line bg-surface p-0 text-body shadow-card backdrop:bg-deep/50"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id="regen-title" className="font-display text-xl font-bold tracking-tight text-ink">
          Replace your edited letter?
        </h2>
        <p className="text-sm leading-relaxed">
          You edited the <strong className="text-ink">{label}</strong> letter. A new one replaces it, and your changes
          can&apos;t be brought back. Copy it first if you want to keep it.
        </p>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            autoFocus
            className="min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-tint"
          >
            Keep my edits
          </button>
          <button type="button" onClick={onConfirm} className="min-h-11 rounded-xl bg-deep px-4 text-sm font-semibold text-white hover:opacity-90">
            Write a new letter
          </button>
        </div>
      </div>
    </dialog>
  );
}
