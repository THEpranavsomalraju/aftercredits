/** Pages a signed-out visitor may open. Everything else needs sign-in. */
const PUBLIC_PATHS = ["/join", "/promises", "/try", "/auth/callback", "/auth/sign-out"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}

/** Stands in for our own address, which this file does not know. */
const ANY_SITE = "https://site.invalid";

/**
 * Where to send someone after sign-in. Only paths on our own site are
 * allowed, so a crafted link cannot bounce a person to another website.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next?.startsWith("/") || !URL.canParse(next, ANY_SITE)) return "/";
  // Read it the way a browser will: "//evil.com", "/\evil.com" and "/<tab>/evil.com" are all another site.
  const url = new URL(next, ANY_SITE);
  if (url.origin !== ANY_SITE) return "/";
  if (url.pathname === "/join" || url.pathname.startsWith("/auth/")) return "/";
  return next;
}

/** The welcome step, where a new person chooses a username and a name. */
export const WELCOME_PATH = "/welcome";

function isWelcomePath(path: string): boolean {
  return path === WELCOME_PATH || path.startsWith(`${WELCOME_PATH}?`);
}

/** The address of the welcome step, carrying the page the person was going to. */
export function welcomePath(next: string | null | undefined): string {
  const safe = safeNextPath(next);
  if (isWelcomePath(safe)) return safe;
  return safe === "/" ? WELCOME_PATH : `${WELCOME_PATH}?next=${encodeURIComponent(safe)}`;
}

/** The import screen, where a file chosen before sign-in is waiting. */
const IMPORT_PATH = "/import";

/**
 * Where the welcome step sends a person on to, whether they kept a profile or left it for later.
 * - The page they were going to, when sign-in carried one.
 * - Otherwise Home. One exception: a person holding a file they chose before signing in (/try)
 *   goes to the import screen, where it is waiting.
 * Never back to the welcome step, and never to another website.
 */
export function afterWelcomePath(next: string | null | undefined, heldFile = false): string {
  const safe = safeNextPath(next);
  if (isWelcomePath(safe)) return "/";
  if (safe === "/" && heldFile) return IMPORT_PATH;
  return safe;
}
