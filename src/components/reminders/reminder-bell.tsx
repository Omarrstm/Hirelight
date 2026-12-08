"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { completeFollowUp, dismissInterview, snoozeFollowUp, type JobResult } from "@/app/dashboard/tracker/actions";
import { SNOOZE_DAYS, type ReminderItem } from "@/lib/reminders/badge";
import { announceReminderChange } from "@/lib/reminders/events";

type Props = { items: ReminderItem[] | null }; // null = couldn't load

const keyOf = (i: ReminderItem) => `${i.kind}:${i.jobId}`;
const smallButton =
  "min-h-9 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-tint disabled:opacity-60 focus:outline-2 focus:outline-accent";

/** Header bell: due/overdue follow-ups and interviews in the next 48 h. */
export function ReminderBell({ items }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // Fresh server items (after router.refresh) already leave out what was done or snoozed.
  const [prevItems, setPrevItems] = useState(items);
  if (items !== prevItems) {
    setPrevItems(items);
    setHidden(new Set());
  }

  const visible = (items ?? []).filter((i) => !hidden.has(keyOf(i)));
  const count = visible.length;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function act(item: ReminderItem, run: (id: string) => Promise<JobResult>, done: string) {
    const key = keyOf(item);
    setBusy(key);
    setError(null);
    run(item.jobId)
      .then((res) => {
        if (!res.ok) {
          setError(res.message);
          setAnnouncement(res.message);
          return;
        }
        setHidden((h) => new Set(h).add(key));
        setAnnouncement(done);
        announceReminderChange(res.job);
        router.refresh();
      })
      .catch(() => {
        const text = "Couldn't update this reminder. Check your connection and try again.";
        setError(text);
        setAnnouncement(text);
      })
      .finally(() => setBusy(null));
  }

  const label = items === null ? "Reminders (couldn't load)" : count ? `Reminders, ${count} due` : "Reminders, none due";

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface text-ink hover:bg-tint focus:outline-2 focus:outline-accent"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {count > 0 && (
          <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-white">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div
        id={panelId}
        hidden={!open}
        role="region"
        aria-label="Reminders"
        className="absolute right-0 top-full z-50 mt-2 w-[min(calc(100vw-32px),360px)] rounded-2xl border border-line bg-surface p-3 text-body shadow-card"
      >
        <h2 className="px-1.5 pb-2 pt-1 text-sm font-semibold text-ink">Reminders</h2>
        {error && (
          <p role="alert" className="mb-2 rounded-xl bg-danger-bg px-3 py-2 text-xs text-danger-fg">
            {error}
          </p>
        )}
        {items === null ? (
          <p className="px-1.5 pb-2 text-sm text-muted">We couldn&apos;t load your reminders. Refresh the page to try again.</p>
        ) : count === 0 ? (
          <p className="px-1.5 pb-2 text-sm text-muted">You&apos;re all caught up.</p>
        ) : (
          <ul className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
            {visible.map((item) => {
              const key = keyOf(item);
              const isBusy = busy === key;
              return (
                <li key={key} className="flex flex-col gap-2 rounded-xl bg-sunken p-3">
                  <Link
                    href={`/dashboard/tracker?job=${item.jobId}`}
                    onClick={() => setOpen(false)}
                    className="rounded-md focus:outline-2 focus:outline-accent"
                  >
                    <span className="block truncate text-sm font-semibold text-ink hover:underline">{item.title}</span>
                    {item.company && <span className="block truncate text-xs text-muted">{item.company}</span>}
                  </Link>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        item.overdue ? "bg-danger-bg text-danger-fg" : item.kind === "interview" ? "bg-tint text-tint-fg" : "bg-amber-bg text-amber-fg"
                      }`}
                    >
                      {item.label}
                    </span>
                    <span className="ml-auto flex gap-1.5">
                      {item.kind === "follow-up" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => act(item, snoozeFollowUp, `Snoozed ${item.title} for ${SNOOZE_DAYS} days.`)}
                          className={smallButton}
                        >
                          Snooze {SNOOZE_DAYS} days<span className="sr-only">: {item.title}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          act(item, item.kind === "follow-up" ? completeFollowUp : dismissInterview, `Marked ${item.title} done.`)
                        }
                        className={smallButton}
                      >
                        Done<span className="sr-only">: {item.title}</span>
                      </button>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
