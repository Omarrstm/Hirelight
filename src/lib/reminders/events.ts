// The bell lives in the header, the board on the tracker page. When the bell changes a job's
// reminder, it tells the board through this window event so the card updates straight away.
import type { TrackerJob } from "@/lib/jobs/schema";

export const JOB_REMINDERS_EVENT = "hirelight:job-reminders";

export function announceReminderChange(job: TrackerJob) {
  window.dispatchEvent(new CustomEvent<TrackerJob>(JOB_REMINDERS_EVENT, { detail: job }));
}
