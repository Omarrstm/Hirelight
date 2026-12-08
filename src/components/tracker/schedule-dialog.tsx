"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { updateJob } from "@/app/dashboard/tracker/actions";
import { firstIssue, JobPatch, type TrackerJob } from "@/lib/jobs/schema";
import { SUGGESTED_FOLLOW_UP_DAYS } from "@/lib/reminders/badge";
import { addDays, formatDay, isDateString, localInputToUtc, todayIn, utcToLocalInput } from "@/lib/reminders/time";
import { fieldInput, fieldLabel, primaryButton, secondaryButton } from "./add-job-dialog";

export type ScheduleRequest = { job: TrackerJob; kind: "follow-up" | "interview" };

type Props = {
  request: ScheduleRequest | null; // non-null = open
  timeZone: string;
  now: number;
  onClose: () => void;
  onSaved: (job: TrackerJob) => void;
};

/** Opens right after a card moves to Applied (suggest a follow-up) or Interview (ask when). */
export function ScheduleDialog({ request, timeZone, now, onClose, onSaved }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const key = request ? `${request.kind}:${request.job.id}` : null;
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (key && !d.open) d.showModal();
    if (!key && d.open) d.close();
  }, [key]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      aria-labelledby="schedule-title"
      className="m-auto w-[min(92vw,440px)] rounded-3xl border border-line bg-surface p-0 text-body shadow-card backdrop:bg-deep/50"
    >
      {request && (
        <ScheduleBody key={key} request={request} timeZone={timeZone} now={now} onClose={onClose} onSaved={onSaved} onBusy={setBusy} />
      )}
    </dialog>
  );
}

function ScheduleBody({
  request: { job, kind },
  timeZone,
  now,
  onClose,
  onSaved,
  onBusy,
}: Omit<Props, "request"> & { request: ScheduleRequest; onBusy: (b: boolean) => void }) {
  const [value, setValue] = useState(() =>
    kind === "follow-up"
      ? (job.follow_up_on ?? addDays(todayIn(timeZone, now), SUGGESTED_FOLLOW_UP_DAYS))
      : job.interview_at
        ? utcToLocalInput(job.interview_at, timeZone)
        : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  useEffect(() => onBusy(saving), [saving, onBusy]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    let patch: Record<string, unknown>;
    if (kind === "follow-up") {
      patch = { follow_up_on: value || null };
    } else {
      const at = value ? localInputToUtc(value, timeZone) : null;
      if (!at) {
        setError("Pick the interview date and time.");
        return;
      }
      patch = { interview_at: at };
    }
    const parsed = JobPatch.safeParse(patch);
    if (!parsed.success) {
      setError(firstIssue(parsed.error));
      return;
    }
    setError(null);
    startSaving(async () => {
      try {
        const res = await updateJob(job.id, parsed.data);
        if (!res.ok) setError(res.message);
        else onSaved(res.job);
      } catch {
        setError("We couldn't save this. Check your connection and try again.");
      }
    });
  }

  const isFollowUp = kind === "follow-up";
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-6">
      <div>
        <h2 id="schedule-title" className="font-display text-xl font-bold tracking-tight text-ink">
          {isFollowUp ? "Set a follow-up reminder?" : "When is the interview?"}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {job.title}
          {job.company ? ` · ${job.company}` : ""}
        </p>
      </div>
      {isFollowUp ? (
        <label className={fieldLabel}>
          Follow up on
          <input type="date" className={fieldInput} value={value} autoFocus onChange={(e) => setValue(e.target.value)} />
          <span className="font-normal text-faint">
            {isDateString(value) ? `We'll remind you on ${formatDay(value)}.` : "Leave empty for no reminder."}
          </span>
        </label>
      ) : (
        <label className={fieldLabel}>
          Interview date and time
          <input type="datetime-local" className={fieldInput} value={value} autoFocus required onChange={(e) => setValue(e.target.value)} />
          <span className="font-normal text-faint">Your time zone: {timeZone.replace(/_/g, " ")}</span>
        </label>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} disabled={saving} className={secondaryButton}>
          Skip
        </button>
        <button type="submit" disabled={saving} className={primaryButton}>
          {saving ? "Saving…" : isFollowUp ? "Save reminder" : "Save interview"}
        </button>
      </div>
    </form>
  );
}
