// The guard against a changed account, as the browser and the routes both name it. Nothing here is server-only.

/**
 * Each GET under /api/v1/me says who the server took the person to be, and every write sends that id back in this
 * header. When it is not who is signed in now, the write is refused. Without it, a tab that still shows one
 * person's things would write them into another person's account after they sign in from a second tab.
 * It is a check before the write and nothing more. Who the write is for always comes from the sign-in.
 */
export const SIGNED_IN_AS_HEADER = "X-Signed-In-As";

/** The line a write is refused with when the header names someone other than the person signed in now. */
export const SIGNED_IN_AS_SOMEONE_ELSE = "You’re signed in as someone else in this browser now. Reload the page.";
