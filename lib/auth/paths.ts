/** Pages a signed-out visitor may open. Everything else needs sign-in. */
const PUBLIC_PATHS = ["/join", "/promises", "/try", "/auth/callback", "/auth/sign-out"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}

/**
 * Where to send someone after sign-in. Only paths on our own site are
 * allowed, so a crafted link cannot bounce a person to another website.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next) return "/";
  // Must be "/something". "//evil.com" and "/\evil.com" are other sites.
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  if (next === "/join" || next.startsWith("/auth/")) return "/";
  return next;
}

/** The welcome step, where a new person chooses a username and a name. */
const WELCOME_PATH = "/welcome";

function isWelcomePath(path: string): boolean {
  return path === WELCOME_PATH || path.startsWith(`${WELCOME_PATH}?`);
}

/**
 * Where sign-in ends: the welcome step, carrying the page the person was going to.
 * Every sign-in passes through it, because the profile is kept in the browser for now and the
 * server cannot tell a first sign-in from a later one. The welcome step sends a person who
 * already has a profile straight on. When profiles are saved (#58), decide it here instead.
 */
export function afterSignInPath(next: string | null | undefined): string {
  const safe = safeNextPath(next);
  if (isWelcomePath(safe)) return safe;
  return safe === "/" ? WELCOME_PATH : `${WELCOME_PATH}?next=${encodeURIComponent(safe)}`;
}

/** Where the welcome step sends a person on to. Never back to itself. */
export function afterWelcomePath(next: string | null | undefined): string {
  const safe = safeNextPath(next);
  return isWelcomePath(safe) ? "/" : safe;
}
