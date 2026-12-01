"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { generateLetter } from "@/app/dashboard/letter/actions";
import {
  LANG_LABEL,
  LETTER_LANGS,
  LETTER_TONES,
  TONE_LABEL,
  type LetterLang,
  type LetterTone,
  type LetterView,
} from "@/lib/letter/schema";
import { LetterSheet } from "./letter-sheet";
import { ConfirmReplaceDialog } from "./confirm-replace-dialog";
import { ExportDialog } from "@/components/export/export-dialog";

type Props = {
  job: { id: string; title: string; company: string | null; hasPost: boolean };
  letters: LetterView[];
  initialLang: LetterLang;
  initialTone: LetterTone;
  sender: { name: string | null; email: string | null; location: string | null };
  sources: { companies: string[]; approved: number; gaps: string[] };
};

const keyOf = (lang: LetterLang, tone: LetterTone) => `${lang}:${tone}`;

/** So the letter's date is the user's today, not the server's. */
function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function LetterWorkspace({ job, letters, initialLang, initialTone, sender, sources }: Props) {
  const [lang, setLang] = useState(initialLang);
  const [tone, setTone] = useState(initialTone);
  const [byKey, setByKey] = useState(() => new Map(letters.map((l) => [keyOf(l.language, l.tone), l])));
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, start] = useTransition();

  const letter = byKey.get(keyOf(lang, tone)) ?? null;
  const label = `${LANG_LABEL[lang]} · ${TONE_LABEL[tone].label}`;

  function choose(next: { lang?: LetterLang; tone?: LetterTone }) {
    const l = next.lang ?? lang;
    const t = next.tone ?? tone;
    setLang(l);
    setTone(t);
    setError(null);
    setCopied(false);
    // Shareable URL without a server round trip.
    window.history.replaceState(null, "", `/dashboard/letter?job=${job.id}&lang=${l}&tone=${t}`);
  }

  function store(l: LetterView) {
    setByKey((m) => new Map(m).set(keyOf(l.language, l.tone), l));
  }

  function generate(confirmReplace = false) {
    if (letter?.edited && !confirmReplace) return setConfirmOpen(true);
    setConfirmOpen(false);
    setError(null);
    setCopied(false);
    const req = { jobId: job.id, language: lang, tone, confirmReplace };
    start(async () => {
      const res = await generateLetter(req);
      if (res.ok) return store(res.letter);
      if (res.needsConfirm) return setConfirmOpen(true); // edited in another tab meanwhile
      setError(res.message);
    });
  }

  async function copy() {
    if (!letter) return;
    try {
      await navigator.clipboard.writeText(letter.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Your browser didn't allow copying. Select the text and copy it instead.");
    }
  }

  const generateButton = (
    <button
      type="button"
      onClick={() => generate()}
      disabled={busy || !job.hasPost}
      className="min-h-12 rounded-[14px] bg-accent px-6 text-[15px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
    >
      Write {LANG_LABEL[lang]} letter
    </button>
  );

  const gaps = sources.gaps.slice(0, 4);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 px-1 pt-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-accent-text">
            Step 3 · Cover letter · {job.title}
            {job.company ? `, ${job.company}` : ""}
          </p>
          <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.02] tracking-[-1.2px] text-ink sm:text-[52px] sm:tracking-[-1.6px]">
            Your voice.
            <br />
            <span className="text-accent-text">Three languages.</span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {letter && (
            <button
              type="button"
              onClick={() => generate()}
              disabled={busy || !job.hasPost}
              className="min-h-12 rounded-[14px] border border-line bg-surface px-5 text-[15px] font-semibold text-ink hover:bg-tint disabled:opacity-60"
            >
              {busy ? "Writing…" : "Regenerate"}
            </button>
          )}
          <button
            type="button"
            onClick={copy}
            disabled={!letter || busy}
            className="min-h-12 rounded-[14px] border border-line bg-surface px-5 text-[15px] font-semibold text-ink hover:bg-tint disabled:opacity-60"
          >
            {copied ? "Copied ✓" : "Copy letter"}
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            disabled={!letter || busy}
            className="min-h-12 rounded-[14px] bg-deep px-6 text-[15px] font-semibold text-white shadow-cta hover:opacity-90 disabled:opacity-60 dark:bg-accent"
          >
            Download PDF
          </button>
        </div>
      </div>

      <p role="status" className="sr-only">
        {copied ? "Letter copied to the clipboard." : ""}
      </p>
      {error && (
        <p role="alert" className="rounded-2xl bg-danger-bg px-4 py-3 text-sm text-danger-fg">
          {error}
        </p>
      )}
      {!job.hasPost && (
        <p className="rounded-2xl bg-amber-bg px-4 py-3 text-sm text-amber-fg">
          This job has no job post yet.{" "}
          <Link href={`/dashboard/match?job=${job.id}`} className="font-semibold underline">
            Paste it on the Job match page
          </Link>{" "}
          so the letter can speak to the role.
        </p>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <section aria-label="Letter options" className="flex min-w-0 flex-[1_1_300px] flex-col gap-6 rounded-3xl bg-surface p-5 shadow-card sm:p-[26px]">
          <div className="flex flex-col gap-2.5">
            <span id="lang-label" className="text-xs font-semibold uppercase tracking-[0.4px] text-muted">
              Language
            </span>
            <div role="group" aria-labelledby="lang-label" className="flex gap-1 rounded-2xl bg-page p-[5px]">
              {LETTER_LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  lang={l}
                  aria-pressed={lang === l}
                  disabled={busy}
                  onClick={() => choose({ lang: l })}
                  className={`min-h-[46px] flex-1 rounded-xl text-sm font-semibold ${l === "ar" ? "font-arabic" : ""} ${
                    lang === l ? "bg-surface text-ink shadow-[0_2px_8px_rgb(20_18_43/0.10)]" : "text-muted hover:text-ink"
                  }`}
                >
                  {LANG_LABEL[l]}
                  {byKey.has(keyOf(l, tone)) && <span className="sr-only"> (written)</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <span id="tone-label" className="text-xs font-semibold uppercase tracking-[0.4px] text-muted">
              Tone
            </span>
            <div role="group" aria-labelledby="tone-label" className="flex flex-col gap-2">
              {LETTER_TONES.map((t) => {
                const on = tone === t;
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => choose({ tone: t })}
                    className={`flex min-h-14 items-center gap-3 rounded-[14px] px-4 text-left text-ink ${
                      on ? "border-2 border-accent bg-tint-soft" : "border border-line bg-surface hover:bg-tint-soft"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`box-border h-[18px] w-[18px] flex-none rounded-full ${on ? "border-[5px] border-accent" : "border-2 border-dash"}`}
                    />
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold">{TONE_LABEL[t].label}</span>
                      <span className="text-xs text-muted">{TONE_LABEL[t].hint}</span>
                    </span>
                    {byKey.has(keyOf(lang, t)) && <span className="ml-auto text-xs font-semibold text-green-fg">Written</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-[18px] bg-deep p-[18px] text-[13px] leading-relaxed text-[#C9C4E0]">
            <div className="mb-1 font-semibold text-amber">Built only from your profile</div>
            {sources.companies.length ? sources.companies.join(" · ") : "Your profile"} ·{" "}
            {sources.approved === 1 ? "1 approved bullet" : `${sources.approved} approved bullets`}.
            {gaps.length > 0 && <> Gaps like {gaps.join(", ")} are left out.</>}
          </div>

          {sources.approved === 0 && (
            <p className="text-sm text-muted">
              No approved bullets yet, so Claude picks from your whole profile.{" "}
              <Link href={`/dashboard/match?job=${job.id}`} className="font-semibold text-accent-text">
                Approve bullets on Job match
              </Link>{" "}
              to steer the letter.
            </p>
          )}
          <Link href="/dashboard/letter" className="text-sm font-semibold text-accent-text">
            ← Pick another job
          </Link>
        </section>

        <LetterSheet
          key={keyOf(lang, tone)}
          lang={lang}
          tone={tone}
          letter={letter}
          sender={sender}
          busy={busy}
          emptyAction={generateButton}
          onSaved={store}
        />
      </div>

      <ConfirmReplaceDialog open={confirmOpen} label={label} onConfirm={() => generate(true)} onCancel={() => setConfirmOpen(false)} />

      {letter && (
        <ExportDialog
          open={exportOpen}
          title={`Download ${label} letter`}
          summary={
            <p>
              Your saved letter{letter.edited ? ", with your edits," : ""} as a PDF, with today&apos;s date and the job it&apos;s for.
              {lang === "ar" && " It's laid out right to left."} Unsaved changes in the editor aren&apos;t included.
            </p>
          }
          warning={
            letter.warnings.length > 0 ? (
              <>
                <strong>Not in your profile:</strong> <span dir="auto">{letter.warnings.join(", ")}</span>. It&apos;s your wording, so
                it&apos;s kept, but make sure it&apos;s true before you send it.
              </>
            ) : null
          }
          href={(size) => `/api/export/letter?id=${letter.id}&size=${size}&tz=${encodeURIComponent(browserTimeZone())}`}
          onClose={() => setExportOpen(false)}
        />
      )}
    </>
  );
}
