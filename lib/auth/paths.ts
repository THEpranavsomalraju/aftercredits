/** Pages a signed-out visitor may open. Everything else needs sign-in. */
const PUBLIC_PATHS = ["/join", "/promises", "/try", "/auth/callback", "/auth/sign-out"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}

/** Stands in for our own address, which this file does not know. A path that leaves it leaves our site too. */
const ANY_SITE = "https://site.invalid";

/**
 * Where to send someone after sign-in. Only paths on our own site are
 * allowed, so a crafted link cannot bounce a person to another website.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next?.startsWith("/")) return "/";
  // Read it the way a browser will. "//evil.com" and "/\evil.com" are other sites, and so is "/<tab>/evil.com",
  // because a browser drops tabs and line breaks from an address.
  let url: URL;
  try {
    url = new URL(next, ANY_SITE);
  } catch {
    return "/";
  }
  if (url.origin !== ANY_SITE) return "/";
  if (url.pathname === "/join" || url.pathname.startsWith("/auth/")) return "/";
  return next;
}

/** The welcome step, where a new person chooses a username and a name. */
const WELCOME_PATH = "/welcome";

function isWelcomePath(path: string): boolean {
  return path === WELCOME_PATH || path.startsWith(`${WELCOME_PATH}?`);
}

/** The address of the welcome step, carrying the page the person was going to. */
export function welcomePath(next: string | null | undefined): string {
  const safe = safeNextPath(next);
  if (isWelcomePath(safe)) return safe;
  return safe === "/" ? WELCOME_PATH : `${WELCOME_PATH}?next=${encodeURIComponent(safe)}`;
}

/** Where the welcome step sends a person on to. Never back to itself. */
export function afterWelcomePath(next: string | null | undefined): string {
  const safe = safeNextPath(next);
  return isWelcomePath(safe) ? "/" : safe;
}
