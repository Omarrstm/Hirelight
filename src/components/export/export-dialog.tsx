"use client";

import { useEffect, useRef, useState } from "react";

export type PaperSize = "a4" | "letter";

type Props = {
  open: boolean;
  title: string;
  /** What goes into the PDF. */
  summary: React.ReactNode;
  /** Shown before download, e.g. terms in the user's own edits that aren't in their profile. */
  warning?: React.ReactNode;
  /** The export URL for a paper size. */
  href: (size: PaperSize) => string;
  onClose: () => void;
};

const SIZE_KEY = "hirelight.export-size";

function savedSize(): PaperSize {
  try {
    return localStorage.getItem(SIZE_KEY) === "letter" ? "letter" : "a4";
  } catch {
    return "a4";
  }
}

function filenameOf(res: Response): string {
  const cd = res.headers.get("Content-Disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star) {
    try {
      return decodeURIComponent(star[1]);
    } catch {}
  }
  return /filename="([^"]+)"/i.exec(cd)?.[1] ?? "export.pdf";
}

/** Paper size choice, a summary and any warnings, then downloads the server-made PDF. */
export function ExportDialog({ open, title, summary, warning, href, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [size, setSize] = useState<PaperSize>("a4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setSize(savedSize());
      setError(null);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  function choose(s: PaperSize) {
    setSize(s);
    try {
      localStorage.setItem(SIZE_KEY, s);
    } catch {}
  }

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(href(size));
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? "Couldn't create the PDF. Try again.");
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = filenameOf(res);
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      onClose();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      aria-labelledby="export-title"
      className="m-auto w-[min(92vw,480px)] rounded-3xl border border-line bg-surface p-0 text-body shadow-card backdrop:bg-deep/50"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id="export-title" className="font-display text-xl font-bold tracking-tight text-ink">
          {title}
        </h2>
        <div className="text-sm leading-relaxed">{summary}</div>
        {warning && <div className="rounded-xl bg-amber-bg px-3.5 py-2.5 text-sm text-amber-fg">{warning}</div>}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs font-semibold uppercase tracking-[0.4px] text-muted">Paper size</legend>
          <div className="flex gap-1 rounded-2xl bg-page p-[5px]">
            {(["a4", "letter"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={size === s}
                disabled={busy}
                onClick={() => choose(s)}
                className={`min-h-11 flex-1 rounded-xl text-sm font-semibold ${
                  size === s ? "bg-surface text-ink shadow-[0_2px_8px_rgb(20_18_43/0.10)]" : "text-muted hover:text-ink"
                }`}
              >
                {s === "a4" ? "A4" : "US Letter"}
              </button>
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="rounded-xl bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-tint"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={download}
            disabled={busy}
            autoFocus
            className="min-h-11 rounded-xl bg-deep px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60 dark:bg-accent"
          >
            {busy ? "Creating PDF…" : "Download PDF"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
