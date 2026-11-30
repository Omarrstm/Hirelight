"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { saveProfile } from "@/app/dashboard/profile/actions";
import type { CvParseResponse } from "@/app/api/cv/parse/route";
import type { DroppedItem } from "@/lib/cv/grounding";
import { partialDateOrderOk } from "@/lib/cv/schema";
import {
  emptyExperience,
  formFromDraft,
  formToInput,
  type ExperienceForm,
  type ProfileFormValues,
} from "@/lib/cv/profile-mapping";
import { ChipInput } from "./chip-input";
import { ExperienceTimeline, type ExperienceErrors } from "./experience-timeline";
import { ReplaceDialog } from "./replace-dialog";

const MAX_BYTES = 5 * 1024 * 1024;
const FIELD_LABELS: Record<string, string> = {
  full_name: "Name", headline: "Headline", email: "Email", location: "Location", languages: "Language",
  skills: "Skill", "experience.role": "Role", "experience.company": "Company",
  "experience.bullet": "Bullet", "experience.start_date": "Start date", "experience.end_date": "End date",
};

type CvInfo = { name: string; kind: "pdf" | "docx"; status: "saved" | "read" | "manual"; detail?: string };
type Notice = { tone: "ok" | "warn" | "error"; text: string };

function kindOf(name: string): "pdf" | "docx" | null {
  const n = name.toLowerCase();
  return n.endsWith(".pdf") ? "pdf" : n.endsWith(".docx") ? "docx" : null;
}

function hasContent(v: ProfileFormValues) {
  return !!(v.full_name || v.headline || v.location || v.languages.length || v.skills.length || v.experiences.length);
}

const validYear = (y: string) => /^\d{4}$/.test(y) && +y >= 1950 && +y <= 2099;

function validate(v: ProfileFormValues): Record<string, ExperienceErrors> {
  const all: Record<string, ExperienceErrors> = {};
  for (const e of v.experiences) {
    const err: ExperienceErrors = {};
    if (!e.role.trim()) err.role = "Add the role title.";
    if (!e.company.trim()) err.company = "Add the company.";
    if (e.startYear && !validYear(e.startYear)) err.start = "Use a 4-digit year.";
    else if (e.startMonth && !e.startYear) err.start = "Add the year.";
    if (!e.current) {
      if (!e.endYear) err.end = "Add an end date, or tick “I still work here”.";
      else if (!validYear(e.endYear)) err.end = "Use a 4-digit year.";
    }
    if (!err.start && !err.end && !e.current) {
      const s = e.startYear ? (e.startMonth ? `${e.startYear}-${e.startMonth}` : e.startYear) : null;
      const en = e.endYear ? (e.endMonth ? `${e.endYear}-${e.endMonth}` : e.endYear) : null;
      if (!partialDateOrderOk(s, en)) err.end = "End date is before the start date.";
    }
    if (Object.keys(err).length) all[e.key] = err;
  }
  return all;
}

export function ProfileEditor({
  initial,
  initialCvPath,
  firstName,
}: {
  initial: ProfileFormValues;
  initialCvPath: string | null;
  firstName: string | null;
}) {
  const [values, setValues] = useState(initial);
  const [cvPath, setCvPath] = useState(initialCvPath);
  const [cvInfo, setCvInfo] = useState<CvInfo | null>(() => {
    const kind = initialCvPath ? kindOf(initialCvPath) : null;
    return kind ? { name: `Your CV (${kind.toUpperCase()})`, kind, status: "saved" } : null;
  });
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dropped, setDropped] = useState<DroppedItem[]>([]);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [editing, setEditing] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, ExperienceErrors>>({});
  const [dirty, setDirty] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [saving, startSaving] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (patch: Partial<ProfileFormValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setDirty(true);
  };
  const updateExperience = (key: string, patch: Partial<ExperienceForm>) => {
    setValues((v) => ({ ...v, experiences: v.experiences.map((e) => (e.key === key ? { ...e, ...patch } : e)) }));
    setDirty(true);
    if (errors[key]) setErrors((all) => ({ ...all, [key]: {} }));
  };

  // ---------- upload ----------
  function chooseFile(file: File | undefined) {
    if (!file) return;
    const kind = kindOf(file.name);
    if (!kind || file.size > MAX_BYTES) {
      setNotice({ tone: "error", text: "Upload a PDF or Word (.docx) file up to 5 MB." });
      return;
    }
    if (hasContent(values)) setPendingFile(file); // ask first (ReplaceDialog)
    else void readCv(file);
  }

  async function readCv(file: File) {
    const kind = kindOf(file.name)!;
    setPendingFile(null);
    setReading(true);
    setNotice(null);
    setDropped([]);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/cv/parse", { method: "POST", body });
      const data = (await res.json().catch(() => null)) as CvParseResponse | null;

      if (data?.ok) {
        const next = formFromDraft(data.draft);
        setValues(next);
        setCvPath(data.cv_path);
        setDirty(true);
        setErrors({});
        // Open roles whose dates need a decision, so they're not missed.
        setEditing(new Set(next.experiences.filter((e) => e.startRaw || e.endRaw).map((e) => e.key)));
        setDropped(data.dropped);
        const roles = next.experiences.length;
        setCvInfo({
          name: data.file_name,
          kind,
          status: "read",
          detail: `Read · ${roles} role${roles === 1 ? "" : "s"} · ${next.skills.length} skill${next.skills.length === 1 ? "" : "s"}`,
        });
        setNotice({ tone: "ok", text: "We copied what's in your CV. Check everything, then press Save profile." });
        return;
      }

      // Cap reached or parse failed: the file may still be stored; the form stays as it was.
      if (data?.cv_path) {
        setCvPath(data.cv_path);
        setDirty(true);
        setCvInfo({ name: data.file_name ?? file.name, kind, status: "manual", detail: "Stored · fill in by hand" });
      }
      setNotice({
        tone: data?.code === "ai_limit" ? "warn" : "error",
        text: data?.message ?? "We couldn't read this CV automatically. Try again, or fill in the form by hand.",
      });
    } catch {
      setNotice({ tone: "error", text: "Network problem. Check your connection and try again." });
    } finally {
      setReading(false);
    }
  }

  // ---------- save ----------
  function save() {
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length) {
      setEditing((s) => new Set([...s, ...Object.keys(found)]));
      setNotice({ tone: "error", text: "A few roles need a fix before saving. They're open below." });
      return;
    }
    startSaving(async () => {
      const result = await saveProfile(formToInput(values, cvPath));
      if (!result.ok) {
        setNotice({ tone: "error", text: result.message });
        return;
      }
      setValues(result.values); // fresh DB ids for new roles
      setEditing(new Set());
      setDirty(false);
      setDropped([]);
      setCvInfo((c) => (c ? { ...c, status: "saved", detail: c.status === "read" ? c.detail : undefined } : c));
      setNotice({ tone: "ok", text: "Profile saved." });
    });
  }

  const busy = reading || saving;
  const name = values.full_name.trim();
  const initialLetter = (name || firstName || "?").charAt(0).toUpperCase();
  const subtitle = [values.headline.trim(), values.location.trim()].filter(Boolean).join(" · ");
  const fieldInput =
    "min-h-[46px] rounded-xl border border-line bg-sunken px-3.5 text-[15px] text-ink placeholder:text-faint focus:outline-2 focus:outline-accent";
  const fieldLabel = "flex flex-col gap-1.5 text-xs font-semibold text-muted";
  const card = "flex flex-col rounded-3xl bg-surface p-5 shadow-card sm:p-7";
  const noticeTone = {
    ok: "bg-green-bg text-green-fg",
    warn: "bg-amber-bg text-amber-fg",
    error: "bg-danger-bg text-danger-fg",
  };

  return (
    <>
      {/* ---------- title row ---------- */}
      <div className="flex flex-wrap items-end justify-between gap-4 px-1 pt-2">
        <div>
          <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-accent-text">Step 1 · Your profile</p>
          <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.02] tracking-[-1.2px] text-ink sm:text-[52px] sm:tracking-[-1.6px]">
            Hi{firstName ? `, ${firstName}` : ""}.
            <br />
            <span className="text-accent-text">Let’s light up your CV.</span>
          </h1>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="min-h-12 rounded-[14px] bg-deep px-6 text-[15px] font-semibold text-white shadow-cta hover:opacity-90 disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save profile"}
          </button>
          {dirty && !saving && <span className="text-xs text-muted">Unsaved changes</span>}
        </div>
      </div>

      {notice && (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`rounded-2xl px-4 py-3 text-sm font-medium ${noticeTone[notice.tone]}`}
        >
          {notice.text}
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        {/* ---------- left column ---------- */}
        <section aria-label="CV upload" className="flex flex-col gap-5">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (!busy) chooseFile(e.dataTransfer.files[0]);
            }}
            className={`relative flex cursor-pointer flex-col items-center gap-3 overflow-hidden rounded-3xl border-2 border-dashed px-7 pb-8 pt-10 text-center ${
              dragOver ? "border-accent bg-tint-soft" : "border-dash bg-surface"
            } ${busy ? "pointer-events-none opacity-70" : ""}`}
          >
            <CvIllustration />
            <span className="font-display text-[22px] font-bold tracking-[-0.4px] text-ink">
              {reading ? "Reading your CV…" : "Drop your CV here"}
            </span>
            <span className="text-sm text-muted">PDF or Word · up to 5 MB · we read it, you edit it</span>
            <input
              ref={fileInput}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={busy}
              onChange={(e) => {
                chooseFile(e.target.files?.[0]);
                e.target.value = ""; // allow choosing the same file again
              }}
              className="max-w-full text-[13px] text-muted file:mr-3 file:min-h-10 file:rounded-xl file:border-0 file:bg-tint file:px-3.5 file:font-semibold file:text-tint-fg"
            />
          </label>

          {cvInfo && (
            <div className="flex items-center gap-3.5 rounded-[18px] bg-surface px-4 py-3.5 shadow-card">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-deep text-[11px] font-extrabold tracking-[0.5px] text-amber">
                {cvInfo.kind.toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-ink">{cvInfo.name}</div>
                {reading ? (
                  <div className="text-xs font-medium text-muted">Reading…</div>
                ) : cvInfo.status === "manual" ? (
                  <div className="text-xs font-medium text-amber-fg">{cvInfo.detail}</div>
                ) : cvInfo.detail ? (
                  <div className="text-xs font-medium text-green-fg">✓ {cvInfo.detail}</div>
                ) : (
                  <div className="text-xs font-medium text-muted">Saved</div>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
                className="min-h-11 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink hover:bg-tint disabled:opacity-60"
              >
                Replace
              </button>
            </div>
          )}

          {dropped.length > 0 && (
            <div className="rounded-[18px] bg-amber-bg px-4 py-3.5 text-sm text-amber-fg">
              <p className="font-medium">
                {dropped.length} item{dropped.length === 1 ? "" : "s"} didn&apos;t match your CV text exactly and{" "}
                {dropped.length === 1 ? "was" : "were"} left out. You can add {dropped.length === 1 ? "it" : "them"} by hand.
              </p>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-semibold">Show what was left out</summary>
                <ul className="mt-2 space-y-1 text-xs">
                  {dropped.map((d, i) => (
                    <li key={i}>
                      <span className="font-semibold">{FIELD_LABELS[d.field] ?? d.field}:</span> {d.value}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}

          <div className="flex items-start gap-4 rounded-3xl bg-deep p-6 text-[#e9e6f7]">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#14122B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z" />
                <path d="M9 12l2 2 4-4" />
              </svg>
            </div>
            <div>
              <p className="font-display text-lg font-bold text-white">Your story, better told</p>
              <p className="mt-1.5 text-sm leading-[1.55] text-[#c9c4e0]">
                Hirelight only rewords what you actually did. No made-up jobs, skills, dates or numbers. Ever.
              </p>
            </div>
          </div>
        </section>

        {/* ---------- right column ---------- */}
        <section aria-label="Profile" className="flex min-w-0 flex-col gap-5">
          <div className={`${card} gap-[22px]`}>
            <div className="flex flex-wrap items-center gap-[18px]">
              <div
                aria-hidden="true"
                className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-tint font-display text-3xl font-extrabold text-tint-fg"
              >
                {initialLetter}
              </div>
              <div className="min-w-[200px] flex-1">
                <p className="font-display text-[26px] font-bold tracking-[-0.5px] text-ink">{name || "Your name"}</p>
                <p className="text-[15px] text-muted">{subtitle || "Headline · City"}</p>
              </div>
              {values.languages.length > 0 && (
                <ul aria-label="Languages" className="flex flex-wrap gap-1.5 text-xs font-semibold text-ink">
                  {values.languages.map((l) => (
                    <li key={l} className="rounded-lg bg-page px-2.5 py-1.5">
                      {l}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className={fieldLabel}>
                Full name
                <input className={fieldInput} value={values.full_name} maxLength={120} autoComplete="name"
                  onChange={(e) => update({ full_name: e.target.value })} />
              </label>
              <label className={fieldLabel}>
                Headline
                <input className={fieldInput} value={values.headline} maxLength={200}
                  onChange={(e) => update({ headline: e.target.value })} />
              </label>
              <label className={fieldLabel}>
                Email
                <input className={fieldInput} type="email" value={values.email} maxLength={254} autoComplete="email"
                  onChange={(e) => update({ email: e.target.value })} />
              </label>
              <label className={fieldLabel}>
                Location
                <input className={fieldInput} value={values.location} maxLength={120}
                  onChange={(e) => update({ location: e.target.value })} />
              </label>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-muted">Languages</span>
              <ChipInput label="Languages" values={values.languages} max={20}
                onChange={(languages) => update({ languages })} placeholder="+ Add language" />
            </div>
          </div>

          <div className={`${card} gap-[18px]`}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[22px] font-bold tracking-[-0.4px] text-ink">Experience</h2>
              <button
                type="button"
                onClick={() => {
                  const e = emptyExperience();
                  update({ experiences: [...values.experiences, e] });
                  setEditing((s) => new Set([...s, e.key]));
                }}
                className="min-h-11 rounded-xl bg-tint px-4 text-[13px] font-semibold text-tint-fg hover:opacity-90"
              >
                + Add role
              </button>
            </div>
            <ExperienceTimeline
              items={values.experiences}
              editing={editing}
              errors={errors}
              onToggleEdit={(key) =>
                setEditing((s) => {
                  const next = new Set(s);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                })
              }
              onChange={updateExperience}
              onRemove={(key) => update({ experiences: values.experiences.filter((e) => e.key !== key) })}
            />
          </div>

          <div className={`${card} gap-3.5`}>
            <h2 className="font-display text-[22px] font-bold tracking-[-0.4px] text-ink">Skills</h2>
            <ChipInput label="Skills" values={values.skills} tone="deep" onChange={(skills) => update({ skills })} />
          </div>
        </section>
      </div>

      <ReplaceDialog
        fileName={pendingFile?.name ?? null}
        roles={values.experiences.length}
        skills={values.skills.length}
        hasSavedRoles={values.experiences.some((e) => e.id)}
        onCancel={() => setPendingFile(null)}
        onConfirm={() => pendingFile && void readCv(pendingFile)}
      />
    </>
  );
}

function CvIllustration() {
  return (
    <div aria-hidden="true" className="relative h-[104px] w-[120px]">
      <div className="absolute left-2.5 top-3.5 h-[90px] w-[72px] -rotate-8 rounded-[10px] bg-tint" />
      <div className="absolute left-[34px] top-1 flex h-[90px] w-[72px] flex-col gap-[7px] rounded-[10px] border-[1.5px] border-ink bg-surface px-3 py-3.5">
        <span className="block h-1.5 w-[70%] rounded-[3px] bg-deep" />
        <span className="block h-[5px] w-full rounded-[3px] bg-line" />
        <span className="block h-[5px] w-[85%] rounded-[3px] bg-line" />
        <span className="block h-[5px] w-[92%] rounded-[3px] bg-line" />
      </div>
      <div className="absolute bottom-0 right-0 flex h-[38px] w-[38px] items-center justify-center rounded-full bg-amber">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#14122B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5" />
          <path d="M6 11l6-6 6 6" />
        </svg>
      </div>
    </div>
  );
}
