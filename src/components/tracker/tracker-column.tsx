"use client";

import { useDroppable } from "@dnd-kit/core";
import { STATUS_LABEL, type JobStatus, type TrackerJob } from "@/lib/jobs/schema";
import { JobCard } from "./job-card";

type Look = { bg: string; heading: string; dot: string; count: string; empty: string; emptyText: string };

const LOOK: Record<JobStatus, Look> = {
  saved: {
    bg: "bg-col-saved", heading: "text-ink", dot: "bg-[#8a86a6]", count: "bg-surface text-ink",
    empty: "border-dash text-muted", emptyText: "Save a job to start tracking",
  },
  applied: {
    bg: "bg-col-applied", heading: "text-ink", dot: "bg-accent", count: "bg-surface text-ink",
    empty: "border-dash text-muted", emptyText: "Move jobs here once you apply",
  },
  interview: {
    bg: "bg-deep", heading: "text-white", dot: "bg-amber", count: "bg-[#3a3470] text-white",
    empty: "border-white/25 text-[#c9c4e0]", emptyText: "Interviews show up here",
  },
  offer: {
    bg: "bg-col-offer", heading: "text-ink", dot: "bg-[#1f9a5c]", count: "bg-surface text-ink",
    empty: "border-offer-line text-offer-fg", emptyText: "Your first offer lands here",
  },
  rejected: {
    bg: "bg-col-rejected", heading: "text-ink", dot: "bg-[#c2414b]", count: "bg-surface text-ink",
    empty: "border-line text-muted", emptyText: "Nothing here — keep going",
  },
};

type Props = {
  status: JobStatus;
  jobs: TrackerJob[];
  now: number;
  timeZone: string;
  onOpen: (id: string) => void;
  onMove: (job: TrackerJob, status: JobStatus) => void;
};

export function TrackerColumn({ status, jobs, now, timeZone, onOpen, onMove }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const look = LOOK[status];
  const headingId = `col-${status}`;

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      className={`flex w-[min(78vw,280px)] flex-none snap-start flex-col gap-3 rounded-[22px] p-3.5 transition-shadow xl:w-auto ${look.bg} min-h-[420px] lg:min-h-[560px] ${
        isOver ? "ring-2 ring-accent ring-offset-2 ring-offset-page" : ""
      }`}
    >
      <div className="flex items-center gap-2.5 px-1.5 pb-1 pt-1.5">
        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${look.dot}`} />
        <h2 id={headingId} className={`text-[15px] font-semibold ${look.heading}`}>
          {STATUS_LABEL[status]}
        </h2>
        <span
          aria-label={`${jobs.length} job${jobs.length === 1 ? "" : "s"}`}
          className={`ml-auto flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${look.count}`}
        >
          {jobs.length}
        </span>
      </div>
      {jobs.length ? (
        <ul className="flex flex-col gap-3">
          {jobs.map((job) => (
            <li key={job.id}>
              <JobCard job={job} now={now} timeZone={timeZone} onOpen={onOpen} onMove={onMove} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={`rounded-2xl border-[1.5px] border-dashed px-3 py-6 text-center text-[13px] ${look.empty}`}>
          {look.emptyText}
        </p>
      )}
    </section>
  );
}
