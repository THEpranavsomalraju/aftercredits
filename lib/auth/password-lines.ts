// The lines the password screens say, kept in one place so the server and the tests use the same words.

/** The one answer to "Forgot password?", whether or not the email has an account. */
export const RESET_LINK_SENT = "If that email has an account, a link to set a new password is on its way.";

/** For a link that Supabase refuses: it is older than Supabase keeps one, or it was opened before. */
export const RESET_LINK_EXPIRED = "That link has expired or was already used. Ask for a new one.";

/** For an account made with Google alone. Only ever said to the person signed in to it. */
export const NO_PASSWORD_TO_SET = "This account signs in with Google and has no password.";

export const NOT_CURRENT_PASSWORD = "That isn’t your current password.";

const SAME_PASSWORD = "That’s already your password. Choose a different one.";
const WEAK_PASSWORD = "That password is too easy to guess. Choose another.";
const NOT_CHANGED = "Your password didn’t change. Try again.";

/** Why Supabase did not save a new password, in words for the person. Its own words are never shown. */
export function notChangedLine(error: { code?: string } | null | undefined): string {
  if (error?.code === "same_password") return SAME_PASSWORD;
  if (error?.code === "weak_password") return WEAK_PASSWORD;
  // Only when a project is set to ask for the current password itself, and it was wrong.
  if (error?.code === "current_password_mismatch") return NOT_CURRENT_PASSWORD;
  return NOT_CHANGED;
}

/** The same line, for a new password that is the one just typed as the current one. */
export const SAME_AS_CURRENT = SAME_PASSWORD;
