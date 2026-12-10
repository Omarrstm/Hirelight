import "server-only"; // build fails if this is ever imported from client code
import { adminClient as admin } from "@/lib/supabase/admin";

export class AiLimitError extends Error {
  constructor() {
    super("Monthly AI usage limit reached");
  }
}

/**
 * Reserve the call's MAXIMUM possible cost before calling Claude.
 * The monthly limit lives in the DB (app_config), and the check is one atomic
 * conditional update, so parallel requests can't overshoot it.
 * `userId` must come from a verified session (supabase.auth.getUser()), never from request input.
 * Throws AiLimitError if refused.
 */
export async function reserveAiUsage(userId: string, estimateCents: number): Promise<string> {
  const { data, error } = await admin().rpc("reserve_ai_usage", {
    p_user_id: userId,
    p_estimate_cents: estimateCents,
  });
  if (error) throw error;
  if (!data) throw new AiLimitError();
  return data as string;
}

/** After the call: replace the reserved estimate with the real cost (capped at the estimate). */
export async function settleAiUsage(
  userId: string,
  reservationId: string,
  actualCents: number,
): Promise<void> {
  const { error } = await admin().rpc("settle_ai_usage", {
    p_user_id: userId,
    p_reservation_id: reservationId,
    p_actual_cents: actualCents,
  });
  if (error) throw error;
}
