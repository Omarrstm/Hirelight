import { Suspense } from "react";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { ThemeToggle } from "@/components/theme-toggle";

type Search = Promise<{ error?: string | string[] }>;

export default function ForgotPasswordPage({ searchParams }: { searchParams: Search }) {
  return (
    <main className="relative flex flex-1 items-center justify-center p-6">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <Suspense fallback={<ForgotPasswordForm linkProblem={false} />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Form({ searchParams }: { searchParams: Search }) {
  // ?error=link: /auth/callback couldn't use a recovery link (expired, reused, other browser)
  const { error } = await searchParams;
  return <ForgotPasswordForm linkProblem={(Array.isArray(error) ? error[0] : error) === "link"} />;
}
