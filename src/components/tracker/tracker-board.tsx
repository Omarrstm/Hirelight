"use client";

import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { setJobStatus } from "@/app/dashboard/tracker/actions";
import { boardReducer, boardStats, groupByStatus, initialBoard, visibleJobs } from "@/lib/jobs/board";
import { JOB_STATUSES, JobStatus, STATUS_LABEL, type TrackerJob } from "@/lib/jobs/schema";
import { JOB_REMINDERS_EVENT } from "@/lib/reminders/events";
import { AddJobDialog } from "./add-job-dialog";
import { JobCardPreview } from "./job-card";
import { JobPanel } from "./job-panel";
import { ScheduleDialog, type ScheduleRequest } from "./schedule-dialog";
import { TrackerColumn } from "./tracker-column";

type Props = {
  initial: TrackerJob[];
  serverNow: number;
  /** The user's saved IANA zone (same on server and client, so no hydration mismatch). */
  timeZone: string;
  /** From ?job=…: open this job's panel (the bell links here). */
  openJobId: string | null;
};

const MINUTE = 60_000;
const minuteNow = () => Math.floor(Date.now() / MINUTE) * MINUTE; // stable within a minute
const subscribeMinute = (onChange: () => void) => {
  const t = setInterval(onChange, MINUTE);
  return () => clearInterval(t);
};

// Drop into the column under the pointer/finger; fall back to overlap if there's no pointer position.
const columnUnderPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

export function TrackerBoard({ initial, serverNow, timeZone, openJobId }: Props) {
  const router = useRouter();
  const [state, dispatch] = useReducer(boardReducer, initial, initialBoard);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(openJobId);
  const [schedule, setSchedule] = useState<ScheduleRequest | null>(null);

  // A bell link to ?job=… while already on this page: open that job.
  const [linkedId, setLinkedId] = useState(openJobId);
  if (openJobId !== linkedId) {
    setLinkedId(openJobId);
    if (openJobId) setOpenId(openJobId);
  }

  // The bell changed a reminder: update the card without touching its column.
  useEffect(() => {
    const onChange = (e: Event) => dispatch({ type: "reminders", job: (e as CustomEvent<TrackerJob>).detail });
    window.addEventListener(JOB_REMINDERS_EVENT, onChange);
    return () => window.removeEventListener(JOB_REMINDERS_EVENT, onChange);
  }, []);

  /** Close the panel; drop ?job= so the same bell link works again. */
  function closePanel() {
    setOpenId(null);
    if (openJobId) router.replace("/dashboard/tracker", { scroll: false });
  }

  /** The bell is rendered on the server: refresh it after reminder-relevant changes. */
  const refreshBell = () => router.refresh();
  const [dragging, setDragging] = useState<{ job: TrackerJob; width: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const reqSeq = useRef(0);

  // Server render and hydration use the server's clock (same text on both sides),
  // then the browser's clock, refreshed every minute.
  const now = useSyncExternalStore(subscribeMinute, minuteNow, () => serverNow);

  const jobs = useMemo(() => visibleJobs(state), [state]);
  const columns = useMemo(() => groupByStatus(jobs), [jobs]);
  const stats = boardStats(jobs);
  const openJob = openId ? (jobs.find((j) => j.id === openId) ?? null) : null;

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short press before dragging, so swiping still scrolls the columns on phones.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  function move(job: TrackerJob, to: JobStatus) {
    if (job.status === to) return;
    const reqId = ++reqSeq.current;
    const hadFocus = document.activeElement?.getAttribute("data-job-status") === job.id;
    setError(null);
    dispatch({ type: "move-start", id: job.id, status: to, reqId, at: new Date().toISOString() });
    setAnnouncement(`Moved ${job.title} to ${STATUS_LABEL[to]}.`);
    if (hadFocus) refocus(job.id);
    if (to === "applied") setSchedule({ job, kind: "follow-up" });
    else if (to === "interview") setSchedule({ job, kind: "interview" });
    const rollback = (text: string) => {
      dispatch({ type: "move-fail", id: job.id, reqId });
      fail(text);
      if (hadFocus) refocus(job.id);
    };
    setJobStatus(job.id, to)
      .then((res) => {
        if (res.ok) {
          dispatch({ type: "move-ok", job: res.job, reqId });
          refreshBell(); // e.g. moving to Rejected drops its reminders
        } else rollback(`Couldn't move “${job.title}” to ${STATUS_LABEL[to]}. ${res.message}`);
      })
      .catch(() => rollback(`Couldn't move “${job.title}” to ${STATUS_LABEL[to]}. Check your connection and try again.`));
  }

  /** The card re-mounts in its new column, which drops keyboard focus; put it back on the card's status menu. */
  function refocus(id: string) {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.getAttribute("data-job-status") !== id) return; // user moved on
      document.querySelector<HTMLSelectElement>(`[data-job-status="${CSS.escape(id)}"]`)?.focus();
    });
  }

  function fail(text: string) {
    setError(text);
    setAnnouncement(text);
  }

  function onDragStart(e: DragStartEvent) {
    const job = e.active.data.current?.job as TrackerJob | undefined;
    setDragging(job ? { job, width: e.active.rect.current.initial?.width ?? 260 } : null);
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const to = JobStatus.safeParse(e.over?.id);
    const job = jobs.find((j) => j.id === e.active.id);
    if (to.success && job) move(job, to.data);
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 px-1 pt-2">
        <div>
          <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-accent-text">Step 4 · Tracker</p>
          <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.02] tracking-[-1.2px] text-ink sm:text-[52px] sm:tracking-[-1.6px]">
            Every application,
            <br />
            <span className="text-accent-text">one glance.</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col rounded-2xl bg-surface px-[18px] py-3">
            <span className="font-display text-[26px] font-extrabold text-ink">{stats.active}</span>
            <span className="text-xs text-muted">active</span>
          </div>
          <div className="flex flex-col rounded-2xl bg-deep px-[18px] py-3">
            <span className="font-display text-[26px] font-extrabold text-amber">{stats.interview}</span>
            <span className="text-xs text-[#c9c4e0]">interview{stats.interview === 1 ? "" : "s"}</span>
          </div>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="min-h-12 rounded-[14px] bg-accent px-6 text-[15px] font-semibold text-white shadow-cta hover:opacity-90"
          >
            + Add job
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-danger-bg px-4 py-3 text-sm font-medium text-danger-fg">
          <p className="flex-1">{error}</p>
          <button type="button" onClick={() => setError(null)} className="min-h-6 rounded-md px-1 underline">
            Dismiss
          </button>
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <DndContext id="tracker-dnd" sensors={sensors} collisionDetection={columnUnderPointer} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
        <div className="-mx-4 snap-x snap-mandatory overflow-x-auto px-4 pb-2 sm:-mx-7 sm:px-7 xl:mx-0 xl:snap-none xl:px-0">
          <div className="flex gap-4 xl:grid xl:grid-cols-5">
            {JOB_STATUSES.map((s) => (
              <TrackerColumn key={s} status={s} jobs={columns[s]} now={now} timeZone={timeZone} onOpen={setOpenId} onMove={move} />
            ))}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging ? <JobCardPreview job={dragging.job} width={dragging.width} now={now} timeZone={timeZone} /> : null}
        </DragOverlay>
      </DndContext>

      <AddJobDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(job) => {
          dispatch({ type: "add", job });
          setAdding(false);
          setError(null);
          setAnnouncement(`Added ${job.title} to Saved.`);
        }}
      />
      <JobPanel
        job={openJob}
        now={now}
        timeZone={timeZone}
        onClose={closePanel}
        onSaved={(job) => {
          dispatch({ type: "replace", job });
          closePanel();
          setError(null);
          setAnnouncement(`Saved ${job.title}.`);
          refreshBell();
        }}
        onDeleted={(job) => {
          dispatch({ type: "remove", id: job.id });
          closePanel();
          setError(null);
          setAnnouncement(`Deleted ${job.title}.`);
          refreshBell();
        }}
      />
      <ScheduleDialog
        request={schedule}
        timeZone={timeZone}
        now={now}
        onClose={() => setSchedule(null)}
        onSaved={(job) => {
          // Only the reminder fields: the move itself may still be in flight.
          dispatch({ type: "reminders", job });
          setAnnouncement(schedule?.kind === "interview" ? `Saved the interview time for ${job.title}.` : `Saved the reminder for ${job.title}.`);
          setSchedule(null);
          refreshBell();
        }}
      />
    </>
  );
}
