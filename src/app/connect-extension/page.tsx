import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ThemeToggle } from "@/components/theme-toggle";
import { ConnectExtension } from "@/components/connect/connect-extension";
import { loadActiveTokens } from "./load";
import { withNext } from "@/lib/auth/next";
import { isAllowedExtensionId } from "@/lib/extension/cors";
import { CONNECT_PATH, NONCE_RE } from "@/lib/extension/connect-protocol";
import { MAX_ACTIVE_TOKENS } from "@/lib/extension/tokens";

// Opened by the extension's "Connect to Hirelight" button. Requires login; asks before
// creating anything. See src/lib/extension/connect-protocol.ts for the whole handshake.

type Props = { searchParams: Promise<{ ext?: string | string[]; nonce?: string | string[] }> };

export default function ConnectExtensionPage({ searchParams }: Props) {
  return (
    <main className="relative flex flex-1 items-center justify-center p-6">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <Suspense fallback={<p className="text-muted">Loading…</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

async function Content({ searchParams }: Props) {
  await connection(); // per-user: render at request time
  const sp = await searchParams;
  const ext = one(sp.ext);
  const nonce = one(sp.nonce);
  const valid = isAllowedExtensionId(ext) && nonce !== null && NONCE_RE.test(nonce);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    const back = valid ? `${CONNECT_PATH}?ext=${ext}&nonce=${nonce}` : CONNECT_PATH;
    redirect(withNext("/login", back));
  }

  if (!valid) {
    return (
      <Card>
        <h1 className="font-display text-xl font-bold text-ink">This connect link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-muted">
          Open the Save to Hirelight extension and click <strong className="text-ink">Connect to Hirelight</strong> again.
        </p>
      </Card>
    );
  }

  const { tokens, loadedAt } = await loadActiveTokens(supabase, user.id);
  const oldest = tokens.find((t) => t.source === "connect") ?? null;

  return (
    <Card>
      <ConnectExtension
        ext={ext}
        nonce={nonce}
        email={user.email ?? null}
        atLimit={tokens.length >= MAX_ACTIVE_TOKENS}
        oldest={oldest && { id: oldest.id, name: oldest.name, created_at: oldest.created_at, last_used_at: oldest.last_used_at }}
        serverNow={loadedAt}
      />
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-7 shadow-card">
      <div className="mb-5 flex items-center gap-2.5 font-display text-xl font-extrabold tracking-[-0.5px] text-ink">
        <svg width="28" height="28" viewBox="0 0 30 30" aria-hidden="true">
          <circle cx="15" cy="15" r="14" className="fill-deep" />
          <circle cx="15" cy="15" r="6.5" fill="#FFB547" />
          <circle cx="15" cy="15" r="10" fill="none" stroke="#FFB547" strokeOpacity="0.35" strokeWidth="1.5" />
        </svg>
        Hirelight
      </div>
      {children}
    </div>
  );
}
