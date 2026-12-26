import type { Route } from "next";

/**
 * "Set a new password", where the link in a "forgot password" email ends (app/auth/recover). It is public so
 * that a person with no username yet is not sent to the welcome step first. Who may use it is the sign-in gate's
 * and the page's to say (lib/auth/recovery.ts).
 */
export const NEW_PASSWORD_PATH = "/join/new-password";

/** The same screen for a link that has expired or was used: it says so, and asks for the email again. */
export const EXPIRED_LINK_PARAM = "link";

/** Pages a signed-out visitor may open. Everything else needs sign-in. */
const PUBLIC_PATHS = ["/join", NEW_PASSWORD_PATH, "/promises", "/privacy", "/terms", "/try", "/auth/callback", "/auth/recover", "/auth/sign-out"];

/**
 * A person's profile picture (#371): app/api/v1/people/[username]/picture. It is public because a person's
 * public page shows it. The route itself decides who gets a picture, by the rules of the rest of the profile.
 */
const PERSON_PICTURE = /^\/api\/v1\/people\/[^/]+\/picture$/;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname) || PERSON_PICTURE.test(pathname);
}

/**
 * Where the pages drawn for a visitor who is not signed in live (app/visitor): the public parts of a person's
 * profile (#297). Nobody opens an address under it by typing it. The sign-in gate (proxy.ts) hands a signed-out
 * visitor's request for /@username to it, and answers anyone who asks for it by name as if nothing were there.
 */
export const VISITOR_PAGES = "/visitor";

/** True for an address under VISITOR_PAGES, asked for by name. */
export function isVisitorPagesPath(pathname: string): boolean {
  return pathname === VISITOR_PAGES || pathname.startsWith(`${VISITOR_PAGES}/`);
}

/**
 * The home page a visitor who is not signed in gets (#261). The sign-in gate hands their request for "/" to it,
 * and the address bar keeps "/". A signed-in person's "/" is their own home page, which is a different page.
 */
export const VISITOR_HOME = `${VISITOR_PAGES}/home`;

// A person's page, and one of their lists. One part of the address each, and nothing after.
const PERSON_PAGE = /^\/(?:@|people\/)([^/]+)$/;
const PERSON_LIST_PAGE = /^\/(?:@|people\/)([^/]+)\/lists\/([^/]+)$/;

/**
 * THE ONLY ADDRESSES OF A PERSON THAT A SIGNED-OUT VISITOR MAY OPEN (#297), each as the page under VISITOR_PAGES
 * that answers it: /@username and /@username/lists/<id>, and the same two under /people/. Null for everything
 * else, which still needs sign-in: the whole log (/@username/log), "You and them" (/@username/shared), /people
 * itself, and anything not written here. Whether there is such a person or list is the page's to say.
 */
export function visitorPagePath(pathname: string): string | null {
  const person = PERSON_PAGE.exec(pathname);
  if (person) return `${VISITOR_PAGES}/people/${person[1]}`;
  const list = PERSON_LIST_PAGE.exec(pathname);
  if (list) return `${VISITOR_PAGES}/people/${list[1]}/lists/${list[2]}`;
  return null;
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
  if (url.pathname === "/join" || url.pathname.startsWith("/join/") || url.pathname.startsWith("/auth/")) return "/";
  return next;
}

/** The address of the sign-in page that comes back to `next` afterwards: "/join?next=%2F%40mara". */
export function joinAddress(next: string): Route {
  const safe = safeNextPath(next);
  return (safe === "/" ? "/join" : `/join?next=${encodeURIComponent(safe)}`) as Route;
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
