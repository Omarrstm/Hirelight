"use client";

import { useState, useTransition } from "react";
import { editLetter } from "@/app/dashboard/letter/actions";
import { MAX_BODY, TONE_LABEL, type DroppedSentence, type LetterLang, type LetterTone, type LetterView } from "@/lib/letter/schema";
import { primaryButton, secondaryButton } from "@/components/tracker/add-job-dialog";
import { BidiText } from "./bidi-text";

type Props = {
  lang: LetterLang;
  tone: LetterTone;
  letter: LetterView | null;
  sender: { name: string | null; email: string | null; location: string | null };
  busy: boolean;
  /** Shown in the empty state. */
  emptyAction: React.ReactNode;
  onSaved: (l: LetterView) => void;
};

const REASON: Record<DroppedSentence["reason"], string> = {
  ungrounded_number: "a number that isn't in your profile",
  ungrounded_term: "a name or tool that isn't in your profile",
  job_post_term: "something only the job post mentions",
  missing_skill: "a skill the job wants that you haven't listed",
  placeholder: "a placeholder",
  greeting_replaced: "the greeting didn't check out, so we used a standard one",
  sign_off_replaced: "the sign-off didn't check out, so we used a standard one",
};

export function LetterSheet({ lang, tone, letter, sender, busy, emptyAction, onSaved }: Props) {
  const rtl = lang === "ar";
  const dir = rtl ? "rtl" : "ltr";
  const font = rtl ? "font-arabic" : "font-sans";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();

  function beginEdit() {
    if (!letter) return;
    setDraft(letter.body);
    setError(null);
    setEditing(true);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!letter) return;
    const id = letter.id;
    start(async () => {
      const res = await editLetter({ id, body: draft });
      if (!res.ok) return setError(res.message);
      setError(null);
      setEditing(false);
      onSaved(res.letter);
    });
  }

  const dropped = (letter?.dropped ?? []).filter((d) => d.reason !== "greeting_replaced" && d.reason !== "sign_off_replaced");
  const replaced = (letter?.dropped ?? []).filter((d) => d.reason === "greeting_replaced" || d.reason === "sign_off_replaced");
  const contact = [sender.email, sender.location].filter(Boolean).join(" · ");

  return (
    <div className="flex min-w-0 flex-[2_1_520px] flex-col gap-4">
      <article
        lang={lang}
        dir={dir}
        aria-busy={busy}
        aria-label="Cover letter"
        className="min-w-0 overflow-hidden rounded-3xl bg-surface shadow-[0_1px_2px_rgb(20_18_43/0.05),0_24px_60px_rgb(20_18_43/0.10)]"
      >
        <div className="h-2 bg-amber" />
        <div className="flex flex-col gap-6 px-6 pb-10 pt-8 sm:px-14 sm:pb-[52px] sm:pt-11">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div dir="ltr" className={rtl ? "text-right" : undefined}>
              <div className="font-display text-[28px] font-extrabold tracking-[-0.6px] text-ink">{sender.name || "Your name"}</div>
              {contact && <div className="text-[13px] text-muted">{contact}</div>}
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-tint px-3 py-1.5 text-xs font-semibold text-tint-fg" dir="ltr">
                {TONE_LABEL[tone].label} tone
              </span>
              {letter && !editing && (
                <button type="button" className={secondaryButton} onClick={beginEdit} disabled={busy}>
                  Edit
                </button>
              )}
            </div>
          </div>

          {busy ? (
            <p dir="ltr" className="py-16 text-center text-[15px] text-muted">
              Writing your letter from your profile…
            </p>
          ) : !letter ? (
            <div dir="ltr" className="flex flex-col items-center gap-4 py-14 text-center">
              <p className="max-w-sm text-[15px] text-muted">No letter in this language and tone yet. It&apos;s written only from your profile and the bullets you approved.</p>
              {emptyAction}
            </div>
          ) : editing ? (
            <form onSubmit={save} className="flex flex-col gap-3">
              <label className="sr-only" htmlFor="letter-edit">
                Your letter
              </label>
              <textarea
                id="letter-edit"
                dir={dir}
                lang={lang}
                value={draft}
                maxLength={MAX_BODY}
                autoFocus
                onChange={(e) => setDraft(e.target.value)}
                className={`${font} box-border min-h-[420px] w-full resize-y rounded-2xl border border-line bg-sunken p-4 text-base leading-[1.8] text-body [unicode-bidi:plaintext] focus:outline-2 focus:outline-accent`}
              />
              {error && (
                <p role="alert" dir="ltr" className="rounded-xl bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
                  {error}
                </p>
              )}
              <div dir="ltr" className="flex flex-wrap justify-end gap-2">
                <button type="button" className={secondaryButton} disabled={saving} onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button type="submit" className={primaryButton} disabled={saving || !draft.trim()}>
                  {saving ? "Saving…" : "Save letter"}
                </button>
              </div>
            </form>
          ) : (
            <div className={`${font} flex flex-col gap-[1.2em] text-base leading-[1.8] text-body`}>
              {letter.body.split(/\n{2,}/).map((para, i) => (
                <p key={i} className="whitespace-pre-line">
                  <BidiText text={para} rtl={rtl} />
                </p>
              ))}
            </div>
          )}
        </div>
      </article>

      {letter && !editing && (letter.edited || letter.warnings.length > 0) && (
        <div className="flex flex-col gap-2">
          {letter.edited && <p className="text-xs font-semibold text-tint-fg">Edited by you</p>}
          {letter.warnings.length > 0 && (
            <p className="rounded-xl bg-amber-bg px-3.5 py-2.5 text-sm text-amber-fg">
              <strong>Not in your profile:</strong> <span dir="auto">{letter.warnings.join(", ")}</span>. It&apos;s your wording, so it&apos;s
              kept, but make sure it&apos;s true before you send it.
            </p>
          )}
        </div>
      )}

      {letter && !editing && dropped.length > 0 && (
        <details open className="rounded-2xl bg-amber-bg px-4 py-3 text-sm text-amber-fg">
          <summary className="cursor-pointer font-semibold">
            We removed {dropped.length === 1 ? "1 sentence" : `${dropped.length} sentences`} that weren&apos;t backed by your profile
          </summary>
          <ul className="mt-3 flex flex-col gap-3">
            {dropped.map((d, i) => (
              <li key={i} className="flex flex-col gap-1">
                <s dir={dir} lang={lang} className={`${font} opacity-80`}>
                  <BidiText text={d.sentence} rtl={rtl} />
                </s>
                <span className="text-xs">
                  Why: {REASON[d.reason]}
                  {d.terms.length > 0 && (
                    <>
                      {" "}
                      (<span dir="auto">{d.terms.join(", ")}</span>)
                    </>
                  )}
                  .
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {letter && !editing && replaced.length > 0 && (
        <p className="text-xs text-muted">{replaced.map((d) => REASON[d.reason]).join(" · ").replace(/^./, (c) => c.toUpperCase())}.</p>
      )}
    </div>
  );
}
