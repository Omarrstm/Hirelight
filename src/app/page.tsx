import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

export default function Home() {
  return (
    <main className="relative flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <h1 className="text-4xl font-bold text-ink">
        Hire<span className="text-accent-text">light</span>
      </h1>
      <p className="max-w-md text-muted">
        Tailor your CV and cover letter to every job, using only what is true about you.
      </p>
      <div className="flex gap-3">
        <Link href="/signup" className="rounded-lg bg-accent px-4 py-2 font-semibold text-white hover:opacity-90">
          Get started
        </Link>
        <Link href="/login" className="rounded-lg border border-line bg-surface px-4 py-2 font-medium text-ink hover:bg-tint">
          Log in
        </Link>
      </div>
    </main>
  );
}
