"use client";

import { useState, useTransition } from "react";
import { editTailoredBullet, setBulletApproval, type BulletPatch } from "@/app/dashboard/match/actions";
import type { ViewBullet } from "@/lib/match/schema";
import { fieldInput, primaryButton, secondaryButton } from "@/components/tracker/add-job-dialog";

type Props = {
  bullet: ViewBullet;
  /** Saving the job first is required before edits/approvals can be stored. */
  onNeedsSave: () => void;
  onChange: (patch: BulletPatch) => void;
};

const deepButton =
  "min-h-11 rounded-xl bg-deep px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-60 dark:bg-accent";

export function TailoredBulletCard({ bullet, onNeedsSave, onChange }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(bullet.rewritten);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const approved = bullet.accepted_text !== null && bullet.accepted_text === bullet.rewritten;

  function beginEdit() {
    if (!bullet.id) return onNeedsSave();
    setDraft(bullet.rewritten);
    setError(null);
    setEditing(true);
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!bullet.id) return;
    const id = bullet.id;
    start(async () => {
      const res = await editTailoredBullet({ id, text: draft });
      if (!res.ok) return setError(res.message);
      setError(null);
      setEditing(false);
      onChange(res.bullet);
    });
  }

  function approve(next: boolean) {
    if (!bullet.id) return onNeedsSave();
    const id = bullet.id;
    start(async () => {
      const res = await setBulletApproval(id, next);
      if (!res.ok) return setError(res.message);
      setError(null);
      onChange(res.bullet);
    });
  }

  return (
    <article
      className={`flex flex-col gap-3 rounded-[18px] border bg-sunken p-5 ${approved ? "border-green-fg/40" : "border-tint"}`}
      aria-label={`Tailored bullet ${bullet.bullet_index} from ${bullet.role}`}
    >
      <p className="text-[13px] text-faint line-through">
        <span className="sr-only">Original: </span>
        {bullet.original}
      </p>

      {editing ? (
        <form onSubmit={saveEdit} className="flex flex-col gap-2">
          <label className="sr-only" htmlFor={`edit-${bullet.id}`}>
            Your wording
          </label>
          <textarea
            id={`edit-${bullet.id}`}
            className={`${fieldInput} min-h-28 resize-y py-3 leading-relaxed`}
            value={draft}
            maxLength={600}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className={primaryButton} disabled={busy || !draft.trim()}>
              {busy ? "Saving…" : "Save edit"}
            </button>
          </div>
        </form>
      ) : (
        <p className="text-base font-medium leading-normal text-ink">
          <span className="sr-only">Suggested: </span>
          {bullet.rewritten}
        </p>
      )}

      {bullet.edited && (
        <p className="text-xs font-semibold text-tint-fg">
          Edited by you
        </p>
      )}
      {bullet.warnings.length > 0 && (
        <p className="rounded-xl bg-amber-bg px-3 py-2 text-[13px] text-amber-fg">
          <strong>Not in your profile:</strong> {bullet.warnings.join(", ")}. It&apos;s your wording, so it&apos;s kept, but
          make sure it&apos;s true before you use it.
        </p>
      )}
      {bullet.stale && (
        <p className="rounded-xl bg-amber-bg px-3 py-2 text-[13px] text-amber-fg">
          This bullet changed in your profile after the analysis. Re-analyse to get a fresh suggestion.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
          {error}
        </p>
      )}

      {!editing && (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-tint-fg" title={bullet.company}>
            ↳ From: {bullet.role} · bullet {bullet.bullet_index}
          </span>
          <div className="flex gap-2">
            <button type="button" className={secondaryButton} disabled={busy} onClick={beginEdit}>
              Edit
            </button>
            {approved ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => approve(false)}
                aria-label="Approved. Press to undo."
                className="min-h-11 rounded-xl bg-green-bg px-4 text-[13px] font-semibold text-green-fg hover:opacity-90 disabled:opacity-60"
              >
                Approved ✓
              </button>
            ) : (
              <button type="button" className={deepButton} disabled={busy || bullet.stale} onClick={() => approve(true)}>
                Use this
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
