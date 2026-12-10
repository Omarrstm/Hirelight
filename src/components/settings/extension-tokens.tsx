"use client";

import { useEffect, useState, useTransition } from "react";
import { createExtensionToken, revokeExtensionToken } from "@/app/dashboard/settings/actions";
import { lastUsedLabel, shortDate, TokenName, type ExtensionTokenRow } from "@/lib/extension/tokens";
import { firstIssue } from "@/lib/jobs/schema";
import { fieldInput, fieldLabel, primaryButton, secondaryButton } from "@/components/tracker/add-job-dialog";

type Props = { initial: ExtensionTokenRow[]; serverNow: number };

/** Settings → Browser extension: create (shown once), list and revoke personal extension tokens. */
export function ExtensionTokens({ initial, serverNow }: Props) {
  const [tokens, setTokens] = useState(initial);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ id: string; token: string } | null>(null);
  const [now, setNow] = useState(serverNow);
  const [creating, startCreating] = useTransition();

  // keep "Used 5 minutes ago" honest while the page stays open
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  function create(e: React.FormEvent) {
    e.preventDefault();
    const parsed = TokenName.safeParse(name);
    if (!parsed.success) {
      setError(firstIssue(parsed.error));
      return;
    }
    setError(null);
    startCreating(async () => {
      const res = await createExtensionToken(parsed.data);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setTokens((list) => [res.row, ...list]);
      setFresh({ id: res.row.id, token: res.token });
      setName("");
    });
  }

  return (
    <section aria-labelledby="extension-heading" className="flex max-w-3xl flex-col gap-5 rounded-3xl bg-surface p-6 shadow-card sm:p-8">
      <div className="flex flex-col gap-2">
        <h2 id="extension-heading" className="font-display text-xl font-bold tracking-tight text-ink">
          Browser extension
        </h2>
        <p className="text-sm leading-relaxed text-muted">
          The <strong className="font-semibold text-ink">Save to Hirelight</strong> Chrome extension adds the job you&apos;re viewing
          (on LinkedIn or any other site) to your tracker in one click. Create a token here and paste it into the extension.
          A token can only add jobs to your tracker. It can&apos;t read your profile or change anything else.
        </p>
      </div>

      {fresh && <FreshToken token={fresh.token} onDone={() => setFresh(null)} />}

      <form onSubmit={create} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className={`${fieldLabel} flex-1`}>
          Token name
          <input
            className={fieldInput}
            value={name}
            maxLength={60}
            placeholder="Chrome on my laptop"
            aria-invalid={error ? true : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button type="submit" disabled={creating} className={`${primaryButton} min-h-[46px]`}>
          {creating ? "Creating…" : "Create token"}
        </button>
      </form>
      {error && (
        <p role="alert" className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.4px] text-muted">Active tokens</h3>
        {tokens.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-dash px-4 py-5 text-sm text-faint">No tokens yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line">
            {tokens.map((t) => (
              <TokenItem key={t.id} token={t} now={now} onRevoked={() => {
                setTokens((list) => list.filter((x) => x.id !== t.id));
                if (fresh?.id === t.id) setFresh(null);
              }} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function FreshToken({ token, onDone }: { token: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div role="status" className="flex flex-col gap-3 rounded-2xl bg-green-bg p-4 text-green-fg">
      <p className="text-sm font-semibold">Copy your new token now. You won&apos;t be able to see it again.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={token}
          aria-label="New extension token"
          onFocus={(e) => e.currentTarget.select()}
          className={`${fieldInput} min-w-0 flex-1 font-mono text-sm`}
        />
        <button type="button" onClick={copy} className={primaryButton}>
          {copied ? "Copied ✓" : "Copy"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButton}>
          Done
        </button>
      </div>
    </div>
  );
}

function TokenItem({ token, now, onRevoked }: { token: ExtensionTokenRow; now: number; onRevoked: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();

  function revoke() {
    setError(null);
    startBusy(async () => {
      const res = await revokeExtensionToken(token.id);
      if (!res.ok) {
        setError(res.message);
        setConfirming(false);
        return;
      }
      onRevoked();
    });
  }

  return (
    <li className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">
            {token.name} <span className="font-mono text-xs font-normal text-faint">{token.prefix}…</span>
          </p>
          <p className="text-xs text-muted">
            Created {shortDate(token.created_at)} · {lastUsedLabel(token.last_used_at, now)}
          </p>
        </div>
        {!confirming && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="min-h-11 rounded-xl px-3 text-sm font-medium text-danger-fg hover:bg-danger-bg"
          >
            Revoke<span className="sr-only"> {token.name}</span>
          </button>
        )}
      </div>
      {confirming && (
        <div role="group" aria-label={`Revoke ${token.name}`} className="flex flex-col gap-3 rounded-xl bg-danger-bg p-3.5">
          <p className="text-sm text-danger-fg">
            Revoke <strong>{token.name}</strong>? The extension using it stops working right away. This can&apos;t be undone.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} autoFocus className={secondaryButton}>
              Keep token
            </button>
            <button
              type="button"
              onClick={revoke}
              disabled={busy}
              className="min-h-11 rounded-xl bg-danger-fg px-4 text-sm font-semibold text-surface hover:opacity-90 disabled:opacity-60"
            >
              {busy ? "Revoking…" : "Revoke token"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      )}
    </li>
  );
}
