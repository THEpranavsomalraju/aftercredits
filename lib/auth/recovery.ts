import { RECOVERY_SESSION_MINUTES } from "@/lib/config";

// Telling a sign-in that came from a "forgot password" link apart from every other one, and telling which
// accounts have a password at all. Both are read from the claims of the session, which Supabase signs and the
// server checks (getClaims), so nothing a browser can write decides either. No cookie or address of our own says
// "this person may set a password": a person at a browser left signed in could write those.

/** The claims this file reads. Supabase's own type for them is wider. */
export type SessionClaims = {
  sub?: string;
  email?: string;
  /** How the person proved who they are, and when, newest first. A project can also be set to give plain names. */
  amr?: readonly unknown[];
  app_metadata?: { providers?: unknown };
};

/**
 * How Supabase names a session that began with a link or code sent to the account's email. "recovery" is the
 * "forgot password" link when Supabase swaps it for a code itself. "otp" is what it writes when our own route
 * checks the link's token (app/auth/recover), which is how the site is set up. The site sends no other email
 * that signs a person in this way, and either one means the same thing: this person just opened the account's
 * inbox. A session that began with a password or with Google ("password", "oauth") is never one of these.
 */
const EMAIL_PROOF_METHODS = ["recovery", "otp"];

/**
 * True when this session began with the link in a "forgot password" email, no longer ago than
 * RECOVERY_SESSION_MINUTES. Supabase writes how a session began into its claims, with the time, and keeps it
 * when the session is refreshed, so the time is checked here. Only such a session may set a password without the
 * current one.
 */
export function isRecovering(claims: SessionClaims | null | undefined, now = Date.now()): boolean {
  if (!Array.isArray(claims?.amr)) return false;
  const oldest = now / 1000 - RECOVERY_SESSION_MINUTES * 60;
  return claims.amr.some((entry) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (typeof method !== "string" || !EMAIL_PROOF_METHODS.includes(method) || typeof timestamp !== "number") return false;
    // A minute of room for a clock that runs ahead of ours.
    return timestamp >= oldest && timestamp <= now / 1000 + 60;
  });
}

/**
 * True when the account signs in with an email and password. An account made with Google alone has no password
 * to reset or change. Supabase lists the ways in on the account, and the session's claims carry the list.
 */
export function hasPassword(claims: SessionClaims | null | undefined): boolean {
  const providers = claims?.app_metadata?.providers;
  return Array.isArray(providers) && providers.includes("email");
}
