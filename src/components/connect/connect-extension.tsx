"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { allowExtension } from "@/app/connect-extension/actions";
import { revokeExtensionToken } from "@/app/dashboard/settings/actions";
import { cancel, connect, sendToExtension } from "@/lib/extension/connect-flow";
import { lastUsedLabel, MAX_ACTIVE_TOKENS, shortDate } from "@/lib/extension/tokens";
import { primaryButton, secondaryButton } from "@/components/tracker/add-job-dialog";

export type OldestToken = { id: string; name: string; created_at: string; last_used_at: string | null };

type Props = { ext: string; nonce: string; email: string | null; atLimit: boolean; oldest: OldestToken | null; serverNow: number };
type View = "ask" | "limit" | "connected" | "cancelled" | "error";

/** "Allow Save to Hirelight to add jobs to your tracker?" and what follows. */
export function ConnectExtension({ ext, nonce, email, atLimit, oldest, serverNow }: Props) {
  const [view, setView] = useState<View>(atLimit ? "limit" : "ask");
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();

  const deps = {
    allow: (replaceOldest: boolean) => allowExtension(ext, nonce, replaceOldest),
    revoke: (id: string) => revokeExtensionToken(id),
    send: (msg: Parameters<typeof sendToExtension>[1]) => sendToExtension(ext, msg),
  };

  function run(replaceOldest: boolean) {
    setError(null);
    startBusy(async () => {
      const out = await connect(nonce, replaceOldest, deps);
      if (out.state === "error") setError(out.message);
      setView(out.state === "error" ? "error" : out.state);
    });
  }

  function onCancel() {
    startBusy(async () => {
      await cancel(nonce, deps.send);
      setView("cancelled");
    });
  }

  if (view === "connected") {
    return (
      <Result tone="ok" title="Connected ✓">
        The extension can now save jobs to your tracker. You can close this tab.
      </Result>
    );
  }
  if (view === "cancelled") {
    return (
      <Result tone="info" title="Nothing was connected">
        You can close this tab. To connect later, click Connect to Hirelight in the extension.
      </Result>
    );
  }
  if (view === "error") {
    return (
      <Result tone="error" title="The extension isn't connected">
        {error}
      </Result>
    );
  }

  if (view === "limit") {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-display text-xl font-bold tracking-tight text-ink">You&apos;ve reached {MAX_ACTIVE_TOKENS} connections</h1>
        {oldest ? (
          <>
            <p className="text-sm leading-relaxed text-muted">Replace the oldest one? It stops working right away.</p>
            <div className="rounded-2xl border border-line bg-sunken px-4 py-3 text-sm">
              <p className="font-semibold text-ink">{oldest.name}</p>
              <p className="text-xs text-muted">
                Created {shortDate(oldest.created_at)} · {lastUsedLabel(oldest.last_used_at, serverNow)}
              </p>
            </div>
          </>
        ) : (
          <p className="text-sm leading-relaxed text-muted">
            All of them are tokens you created in Settings. Revoke one you no longer use there, then click Connect in the extension again.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/dashboard/settings" className={`${secondaryButton} inline-flex items-center`}>
            Manage in Settings
          </Link>
          {oldest && (
            <button type="button" onClick={() => run(true)} disabled={busy} className={primaryButton}>
              {busy ? "Connecting…" : "Replace & connect"}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-xl font-bold tracking-tight text-ink">
        Allow <span className="text-accent-text">Save to Hirelight</span> to add jobs to your tracker?
      </h1>
      <p className="text-sm leading-relaxed text-muted">
        The extension will be able to add jobs to your tracker. It can&apos;t read your profile, cover letters or other jobs, or
        change anything else. You can disconnect it from the extension or in Settings at any time.
      </p>
      {email && (
        <p className="text-xs text-faint">
          Signed in as <span className="font-medium text-muted">{email}</span>
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>
          Cancel
        </button>
        <button type="button" onClick={() => run(false)} disabled={busy} autoFocus className={primaryButton}>
          {busy ? "Connecting…" : "Allow"}
        </button>
      </div>
    </div>
  );
}

const TONE = {
  ok: "bg-green-bg text-green-fg",
  info: "bg-tint text-tint-fg",
  error: "bg-danger-bg text-danger-fg",
} as const;

function Result({ tone, title, children }: { tone: keyof typeof TONE; title: string; children: React.ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-2xl px-5 py-4 ${TONE[tone]}`}>
      <h1 className="font-display text-lg font-bold">{title}</h1>
      <p className="mt-1 text-sm">{children}</p>
    </div>
  );
}
