// Password reset: the recovery email links to /auth/callback, which exchanges the code for a
// session and then sends the user to /reset-password to choose a new password.

export const RESET_PATH = "/reset-password";

/** Where the recovery email points. Must be allowed in Supabase → Auth → Redirect URLs. */
export function resetRedirectUrl(siteUrl: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/auth/callback?next=${encodeURIComponent(RESET_PATH)}`;
}

/**
 * Shown after every reset request, whether or not the address has an account, so the form
 * can't be used to find out who has signed up.
 */
export const RESET_SENT_MESSAGE =
  "If an account exists for that email, we've sent a link to reset your password. It expires in an hour. Open it in this browser.";

export const MIN_PASSWORD = 8; // same as sign-up
