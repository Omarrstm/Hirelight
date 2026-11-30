"use client";

import { useId } from "react";
import type { ExperienceForm } from "@/lib/cv/profile-mapping";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(year: string, month: string) {
  if (!year) return "";
  return month ? `${MONTHS[Number(month) - 1]} ${year}` : year;
}

export function dateRange(e: ExperienceForm) {
  const start = formatDate(e.startYear, e.startMonth);
  const end = e.current ? "Present" : formatDate(e.endYear, e.endMonth);
  if (!start && !end) return "";
  return `${start || "?"} – ${end || "?"}`;
}

export type ExperienceErrors = Partial<Record<"role" | "company" | "start" | "end", string>>;

type Props = {
  items: ExperienceForm[];
  editing: Set<string>;
  errors: Record<string, ExperienceErrors>;
  onToggleEdit: (key: string) => void;
  onChange: (key: string, patch: Partial<ExperienceForm>) => void;
  onRemove: (key: string) => void;
};

const input =
  "min-h-11 w-full rounded-xl border border-line bg-sunken px-3.5 text-[15px] text-ink placeholder:text-faint focus:outline-2 focus:outline-accent";
const label = "flex flex-col gap-1.5 text-xs font-semibold text-muted";

export function ExperienceTimeline({ items, editing, errors, onToggleEdit, onChange, onRemove }: Props) {
  if (items.length === 0) {
    return (
      <p className="rounded-2xl border-[1.5px] border-dashed border-dash px-5 py-6 text-sm text-muted">
        No roles yet. Upload your CV, or add a role by hand.
      </p>
    );
  }
  return (
    <ol className="flex flex-col">
      {items.map((e, i) => (
        <li key={e.key} className="flex gap-[18px]">
          {/* timeline rail */}
          <div aria-hidden="true" className="flex flex-col items-center pt-1.5">
            <span
              className={
                i === 0
                  ? "block h-3.5 w-3.5 rounded-full border-[3px] border-deep bg-amber"
                  : "block h-3.5 w-3.5 rounded-full border-[3px] border-dash bg-surface"
              }
            />
            {i < items.length - 1 && <span className="my-1 block w-0.5 flex-1 bg-line" />}
          </div>
          <div className={`min-w-0 flex-1 ${i < items.length - 1 ? "pb-[22px]" : ""}`}>
            {editing.has(e.key) ? (
              <ExperienceEditor
                item={e}
                errors={errors[e.key] ?? {}}
                onChange={(patch) => onChange(e.key, patch)}
                onDone={() => onToggleEdit(e.key)}
                onRemove={() => onRemove(e.key)}
              />
            ) : (
              <ExperienceSummary item={e} hasErrors={!!errors[e.key]} onEdit={() => onToggleEdit(e.key)} />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function ExperienceSummary({ item: e, hasErrors, onEdit }: { item: ExperienceForm; hasErrors: boolean; onEdit: () => void }) {
  const bullets = e.bullets.filter((b) => b.trim());
  const needsDate = !!(e.startRaw || e.endRaw) || (!e.current && !e.endYear);
  return (
    <article className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong className="text-base text-ink">
          {e.role || "Untitled role"}
          {e.company && ` · ${e.company}`}
        </strong>
        <span className="flex items-center gap-3 text-[13px] text-muted">
          {dateRange(e)}
          <button
            type="button"
            onClick={onEdit}
            className="min-h-9 rounded-lg px-2.5 font-medium text-accent-text hover:bg-tint"
            aria-label={`Edit ${e.role || "role"}`}
          >
            Edit
          </button>
        </span>
      </div>
      {(needsDate || hasErrors) && (
        <p className="w-fit rounded-lg bg-amber-bg px-2.5 py-1 text-xs font-medium text-amber-fg">
          {hasErrors ? "Needs a fix before saving" : "Check the dates"}
        </p>
      )}
      {bullets.length > 0 ? (
        <ul className="list-disc space-y-0.5 pl-[18px] text-sm leading-[1.7] text-body">
          {bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No bullets</p>
      )}
    </article>
  );
}

function MonthSelect({ value, onChange, labelText }: { value: string; onChange: (v: string) => void; labelText: string }) {
  return (
    <select aria-label={labelText} value={value} onChange={(ev) => onChange(ev.target.value)} className={input}>
      <option value="">Month (optional)</option>
      {MONTHS.map((m, i) => (
        <option key={m} value={String(i + 1).padStart(2, "0")}>
          {m}
        </option>
      ))}
    </select>
  );
}

function ExperienceEditor({
  item: e,
  errors,
  onChange,
  onDone,
  onRemove,
}: {
  item: ExperienceForm;
  errors: ExperienceErrors;
  onChange: (patch: Partial<ExperienceForm>) => void;
  onDone: () => void;
  onRemove: () => void;
}) {
  const id = useId();
  const err = (k: keyof ExperienceErrors) =>
    errors[k] ? (
      <span id={`${id}-${k}-err`} className="text-xs font-medium text-danger-fg">
        {errors[k]}
      </span>
    ) : null;
  const year = (v: string) => v.replace(/\D/g, "").slice(0, 4);

  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-line bg-tint-soft p-4">
      <div className="grid gap-3.5 sm:grid-cols-2">
        <label className={label}>
          Role
          <input
            className={input}
            value={e.role}
            maxLength={150}
            onChange={(ev) => onChange({ role: ev.target.value })}
            aria-invalid={!!errors.role}
            aria-describedby={errors.role ? `${id}-role-err` : undefined}
          />
          {err("role")}
        </label>
        <label className={label}>
          Company
          <input
            className={input}
            value={e.company}
            maxLength={150}
            onChange={(ev) => onChange({ company: ev.target.value })}
            aria-invalid={!!errors.company}
            aria-describedby={errors.company ? `${id}-company-err` : undefined}
          />
          {err("company")}
        </label>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-xs font-semibold text-muted">Start</legend>
          {e.startRaw && (
            <p className="rounded-lg bg-amber-bg px-2.5 py-1.5 text-xs text-amber-fg">
              Your CV says “{e.startRaw}”. Pick the date.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <MonthSelect labelText="Start month" value={e.startMonth} onChange={(v) => onChange({ startMonth: v })} />
            <input
              className={input}
              inputMode="numeric"
              placeholder="Year"
              aria-label="Start year"
              value={e.startYear}
              onChange={(ev) => onChange({ startYear: year(ev.target.value), startRaw: null })}
              aria-invalid={!!errors.start}
            />
          </div>
          {err("start")}
        </fieldset>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-xs font-semibold text-muted">End</legend>
          {e.endRaw && (
            <p className="rounded-lg bg-amber-bg px-2.5 py-1.5 text-xs text-amber-fg">
              Your CV says “{e.endRaw}”. Pick the date.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <MonthSelect
              labelText="End month"
              value={e.current ? "" : e.endMonth}
              onChange={(v) => onChange({ endMonth: v })}
            />
            <input
              className={`${input} disabled:opacity-50`}
              inputMode="numeric"
              placeholder="Year"
              aria-label="End year"
              disabled={e.current}
              value={e.current ? "" : e.endYear}
              onChange={(ev) => onChange({ endYear: year(ev.target.value), endRaw: null })}
              aria-invalid={!!errors.end}
            />
          </div>
          <label className="flex min-h-9 items-center gap-2 text-sm text-body">
            <input
              type="checkbox"
              checked={e.current}
              onChange={(ev) => onChange({ current: ev.target.checked, endRaw: null })}
              className="h-4 w-4 accent-accent"
            />
            I still work here
          </label>
          {err("end")}
        </fieldset>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-xs font-semibold text-muted">Bullets</legend>
        {e.bullets.map((b, i) => (
          <div key={i} className="flex items-start gap-2">
            <textarea
              aria-label={`Bullet ${i + 1}`}
              value={b}
              rows={2}
              maxLength={1000}
              onChange={(ev) => onChange({ bullets: e.bullets.map((x, j) => (j === i ? ev.target.value : x)) })}
              className="min-h-11 w-full resize-y rounded-xl border border-line bg-sunken px-3.5 py-2.5 text-sm leading-relaxed text-ink focus:outline-2 focus:outline-accent"
            />
            <button
              type="button"
              aria-label={`Remove bullet ${i + 1}`}
              onClick={() => onChange({ bullets: e.bullets.filter((_, j) => j !== i) })}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-muted hover:bg-tint"
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => onChange({ bullets: [...e.bullets, ""] })}
          className="min-h-10 w-fit rounded-xl px-3 text-sm font-medium text-accent-text hover:bg-tint"
        >
          + Add bullet
        </button>
      </fieldset>

      <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-3">
        <button
          type="button"
          onClick={onRemove}
          className="min-h-11 rounded-xl px-3 text-sm font-medium text-danger-fg hover:bg-danger-bg"
        >
          Remove role
        </button>
        <button
          type="button"
          onClick={onDone}
          className="min-h-11 rounded-xl bg-tint px-4 text-sm font-semibold text-tint-fg hover:opacity-90"
        >
          Done
        </button>
      </div>
    </article>
  );
}
