import { Suspense } from "react";
import { AuthForm } from "@/components/auth-form";
import { ThemeToggle } from "@/components/theme-toggle";

export default function LoginPage() {
  return (
    <main className="relative flex flex-1 items-center justify-center p-6">
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      {/* AuthForm reads ?next= */}
      <Suspense>
        <AuthForm mode="login" />
      </Suspense>
    </main>
  );
}
