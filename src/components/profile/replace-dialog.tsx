"use client";

import { useEffect, useRef } from "react";

type Props = {
  fileName: string | null; // non-null = open
  roles: number;
  skills: number;
  hasSavedRoles: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Asks before a new CV replaces what's already in the profile form. */
export function ReplaceDialog({ fileName, roles, skills, hasSavedRoles, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (fileName && !d.open) d.showModal();
    if (!fileName && d.open) d.close();
  }, [fileName]);

  const parts = [roles ? `${roles} role${roles === 1 ? "" : "s"}` : null, skills ? `${skills} skill${skills === 1 ? "" : "s"}` : null]
    .filter(Boolean)
    .join(" and ");

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby="replace-title"
      className="m-auto w-[min(92vw,460px)] rounded-3xl border border-line bg-surface p-0 text-body shadow-card backdrop:bg-deep/50"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id="replace-title" className="font-display text-xl font-bold tracking-tight text-ink">
          Replace your profile with this CV?
        </h2>
        <p className="text-sm leading-relaxed">
          We&apos;ll read <strong className="text-ink">{fileName}</strong> and fill the form with what&apos;s in it.
          Your current details{parts ? `, ${parts}` : ""} will be replaced. Nothing is saved until you press{" "}
          <strong className="text-ink">Save profile</strong>.
        </p>
        {hasSavedRoles && (
          <p className="rounded-xl bg-amber-bg px-3.5 py-2.5 text-sm text-amber-fg">
            When you save, tailored bullets made from your current roles will be deleted too.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-tint"
          >
            Keep current profile
          </button>
          <button
            type="button"
            onClick={onConfirm}
            autoFocus
            className="min-h-11 rounded-xl bg-deep px-4 text-sm font-semibold text-white hover:opacity-90"
          >
            Read new CV
          </button>
        </div>
      </div>
    </dialog>
  );
}
