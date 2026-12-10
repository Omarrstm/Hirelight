"use client";

import Link from "next/link";
import { useDraggable } from "@dnd-kit/core";
import { initialOf, tileIndex } from "@/lib/jobs/board";
import { JOB_STATUSES, STATUS_LABEL, type JobStatus, type TrackerJob } from "@/lib/jobs/schema";
import { followUpBadge, statusLine, type FollowUpBadge } from "@/lib/reminders/badge";

const BADGE_TONE: Record<FollowUpBadge["tone"], string> = {
  overdue: "bg-danger-bg text-danger-fg",
  today: "bg-amber-bg text-amber-fg",
  soon: "bg-tint text-tint-fg",
};

function FollowUp({ job, timeZone, now }: { job: TrackerJob; timeZone: string; now: number }) {
  const badge = followUpBadge(job, timeZone, now);
  if (!badge) return null;
  return (
    <p className="flex">
      <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${BADGE_TONE[badge.tone]}`}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        {badge.label}
      </span>
    </p>
  );
}

// Tile pairs from the design; amber stays the same in both themes, so its text is a fixed dark ink.
const TILES = ["bg-amber text-[#14122b]", "bg-deep text-amber", "bg-tint text-tint-fg", "bg-accent text-white"];

const cardBase = "relative flex flex-col gap-3 rounded-2xl bg-surface p-4 text-ink shadow-[0_1px_2px_rgb(20_18_43/0.06),0_6px_16px_rgb(20_18_43/0.05)]";

function CardTop({ job }: { job: TrackerJob }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className={`flex h-9 w-9 flex-none items-center justify-center rounded-[11px] font-display text-base font-extrabold ${TILES[tileIndex(job.id)]}`}
      >
        {initialOf(job)}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{job.title}</p>
        {(job.company || job.location) && (
          <p className="truncate text-xs text-muted">{[job.company, job.location].filter(Boolean).join(" · ")}</p>
        )}
      </div>
    </div>
  );
}

function ScoreBar({ score }: { score: number | null }) {
  if (score == null) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="block h-1.5 flex-1 rounded-full bg-tint" aria-hidden="true">
        <span className="block h-1.5 rounded-full bg-accent" style={{ width: `${score}%` }} />
      </span>
      <span className="text-xs font-semibold text-tint-fg">
        {score}%<span className="sr-only"> match</span>
      </span>
    </div>
  );
}

/** What the drag overlay shows under the pointer. */
export function JobCardPreview({ job, width, now, timeZone }: { job: TrackerJob; width: number; now: number; timeZone: string }) {
  return (
    <div className={`${cardBase} rotate-2 cursor-grabbing shadow-cta`} style={{ width }}>
      <CardTop job={job} />
      <ScoreBar score={job.match_score} />
      <FollowUp job={job} timeZone={timeZone} now={now} />
      <p className="text-xs text-muted">{statusLine(job, timeZone, now)}</p>
    </div>
  );
}

type Props = {
  job: TrackerJob;
  now: number;
  timeZone: string;
  onOpen: (id: string) => void;
  onMove: (job: TrackerJob, status: JobStatus) => void;
};

export function JobCard({ job, now, timeZone, onOpen, onMove }: Props) {
  // Pointer/touch dragging only. Keyboard and screen-reader users move cards with the
  // status menu, so dnd-kit's role/tabIndex attributes are deliberately not spread here.
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: job.id, data: { job } });
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return (
    <article
      ref={setNodeRef}
      {...listeners}
      className={`${cardBase} cursor-grab touch-manipulation ${isDragging ? "opacity-40" : ""}`}
    >
      <CardTop job={job} />
      <ScoreBar score={job.match_score} />
      <FollowUp job={job} timeZone={timeZone} now={now} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">{statusLine(job, timeZone, now)}</p>
        <Link
          href={`/dashboard/match?job=${job.id}`}
          onPointerDown={stop}
          onMouseDown={stop}
          onTouchStart={stop}
          onKeyDown={stop}
          className="relative z-10 ml-auto flex min-h-9 items-center rounded-lg px-2 text-xs font-semibold text-accent-text hover:bg-tint focus:outline-2 focus:outline-accent"
        >
          Analyse<span className="sr-only"> {job.title}</span>
        </Link>
        <select
          aria-label={`Status of ${job.title}`}
          data-job-status={job.id}
          value={job.status}
          onChange={(e) => onMove(job, e.target.value as JobStatus)}
          onPointerDown={stop}
          onMouseDown={stop}
          onTouchStart={stop}
          onKeyDown={stop}
          className="relative z-10 min-h-9 cursor-pointer rounded-lg border border-line bg-sunken px-2 text-xs font-medium text-ink focus:outline-2 focus:outline-accent"
        >
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      {/* Stretched button: the whole card opens the panel, the select above it stays usable. */}
      <button
        type="button"
        onClick={() => onOpen(job.id)}
        className="absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="sr-only">
          Open {job.title}
          {job.company ? ` at ${job.company}` : ""}
        </span>
      </button>
    </article>
  );
}
