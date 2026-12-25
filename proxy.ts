import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAdmin, isAdminPath } from "@/lib/admin/ids";
import {
  afterWelcomePath,
  EXPIRED_LINK_PARAM,
  isPublicPath,
  isVisitorPagesPath,
  NEW_PASSWORD_PATH,
  VISITOR_HOME,
  visitorPagePath,
  WELCOME_PATH,
  welcomePath,
} from "@/lib/auth/paths";
import { isRecovering } from "@/lib/auth/recovery";
import { signInFirst } from "@/lib/auth/sign-in-first";
import { HAS_USERNAME_COOKIE, HAS_USERNAME_COOKIE_MAX_AGE_SECONDS } from "@/lib/config";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { hasUsername } from "@/lib/profile/saved";
import { supabaseConfigured, supabaseKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * The sign-in gate. Runs before every page and API route.
 *
 * It does five jobs:
 * 1. Keeps the person's session fresh.
 * 2. Sends signed-out visitors to /join, from every page but the ones in jobs 5 and 6.
 * 3. Answers anyone who is not an admin, at any address under /api/v1/admin or /admin, as if nothing were there.
 * 4. Sends a signed-in person with no username to the welcome step, and one who has a username on from it.
 * 5. Hands a signed-out visitor who opens a person's page (/@username) the public version of it, which is a
 *    different page (app/visitor) from the one a signed-in person gets at the same address. The two share no
 *    code that reads a session, so neither can be drawn for the other.
 * 6. Hands a signed-out visitor who opens "/" the home page written for them (#261), in the same way.
 * 7. Opens "Set a new password" only for a sign-in that began from the emailed link (#340). A signed-out
 *    visitor goes to /join, and a person who is simply signed in goes to Account, which asks for the current
 *    password. The same screen saying a link has expired is open to anyone.
 *
 * Each of these is decided here, before a page is drawn, so nobody sees a page for a moment and is then moved.
 *
 * This is the first check, not the only one. Every API route must still
 * check the user itself before reading or changing data.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // The pages for signed-out visitors are reached only by being handed a request below, never by name.
  if (isVisitorPagesPath(pathname)) return noSuchRoute(request);

  if (!supabaseConfigured) {
    // A teammate without Supabase keys can still run the app locally.
    // A deployed site with missing keys stays locked.
    if (process.env.NODE_ENV !== "production" || isPublicPath(pathname)) {
      // With no sign-in there are no admins.
      return isAdminPath(pathname) ? noSuchRoute(request) : NextResponse.next();
    }
    return blocked(request, NextResponse.next());
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      // Supabase calls this when it refreshes the session.
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Do not add code between creating the client and this call. It checks
  // the session and refreshes it when needed.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);

  const reading = request.method === "GET" || request.method === "HEAD";

  // The home page a first visitor gets (#261). Search engines may list it: it is the site's front door.
  if (!signedIn && reading && pathname === "/") {
    const page = new URL(request.url);
    page.pathname = VISITOR_HOME;
    return withCookies(NextResponse.rewrite(page), response);
  }

  // The public parts of a person's profile (#297). Only reading: anything else at these addresses needs sign-in.
  const forVisitors = !signedIn && reading ? visitorPagePath(pathname) : null;
  if (forVisitors !== null) {
    const page = new URL(request.url);
    page.pathname = forVisitors;
    const handed = withCookies(NextResponse.rewrite(page), response);
    // Whether search engines may list people's pages is not decided, so for now they are asked not to.
    handed.headers.set("X-Robots-Tag", "noindex");
    return handed;
  }

  if (reading && pathname === NEW_PASSWORD_PATH && !request.nextUrl.searchParams.has(EXPIRED_LINK_PARAM)) {
    if (!signedIn) return withCookies(NextResponse.redirect(new URL("/join", request.url)), response);
    if (!isRecovering(data?.claims)) return withCookies(NextResponse.redirect(new URL("/profile/account", request.url)), response);
  }

  if (!signedIn && !isPublicPath(pathname)) {
    return blocked(request, response, pathname + search);
  }

  if (isAdminPath(pathname) && !isAdmin(data?.claims.sub)) {
    return withCookies(noSuchRoute(request), response);
  }

  if (signedIn && pathname === "/join") {
    return withCookies(NextResponse.redirect(new URL("/", request.url)), response);
  }

  // The public screen for seeing a history before signing in. A signed-in person has the real import screen.
  if (signedIn && pathname === "/try") {
    return withCookies(NextResponse.redirect(new URL("/import", request.url)), response);
  }

  const userId = data?.claims.sub;
  if (userId && needsAccount(request)) {
    const named = await isNamed(request, userId);
    const atWelcome = pathname === WELCOME_PATH;
    // The same two rules as WelcomeGate and WelcomeScreen, which stay as the second check.
    if (named === false && !atWelcome) {
      return withCookies(NextResponse.redirect(new URL(welcomePath(pathname + search), request.url)), response);
    }
    if (named && atWelcome) {
      const onward = afterWelcomePath(request.nextUrl.searchParams.get("next"));
      response = withCookies(NextResponse.redirect(new URL(onward, request.url)), response);
    }
    if (named) rememberNamed(request, response, userId);
  }

  return response;
}

/** True for a request to open a page that only a signed-in person may open. Those are the pages the welcome step comes before. */
function needsAccount(request: NextRequest): boolean {
  const { pathname } = request.nextUrl;
  return (request.method === "GET" || request.method === "HEAD") && !pathname.startsWith("/api/") && !isPublicPath(pathname);
}

/**
 * Whether the person has a username. Null when that is not known: on a copy of the site with no database, where
 * the browser keeps the profile, and when the database did not answer. Nobody is moved then.
 *
 * The cookie only saves asking again. It holds the id of the person it is about, so it says nothing about the
 * next person to sign in on this browser. Someone who writes it by hand skips nothing: WelcomeGate still asks.
 */
async function isNamed(request: NextRequest, userId: string): Promise<boolean | null> {
  if (request.cookies.get(HAS_USERNAME_COOKIE)?.value === userId) return true;
  if (!databaseConfigured()) return null;
  try {
    return await hasUsername(userId);
  } catch (error) {
    logDatabaseFailure(error);
    return null;
  }
}

/** Keeps the answer in the browser, so the next page is not held up by the same question. */
function rememberNamed(request: NextRequest, response: NextResponse, userId: string) {
  if (request.cookies.get(HAS_USERNAME_COOKIE)?.value === userId) return;
  response.cookies.set(HAS_USERNAME_COOKIE, userId, {
    maxAge: HAS_USERNAME_COOKIE_MAX_AGE_SECONDS,
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
  });
}

/** API routes get a 401. Pages get sent to /join, remembering where they were going. */
function blocked(request: NextRequest, response: NextResponse, next?: string) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return withCookies(signInFirst(), response);
  }
  const url = new URL("/join", request.url);
  if (next && next !== "/") url.searchParams.set("next", next);
  return withCookies(NextResponse.redirect(url), response);
}

/**
 * Next's own 404 for this address, whatever the method: the answer of an address with no route behind it. The
 * request is handed to an address that can never have a route, because a folder that starts with an underscore
 * is never one. So an admin route and a mistyped address look the same to everyone but an admin: the same
 * status and the same page. Next adds a header that names the hand-over, and it is the same at every address
 * under /api/v1/admin, route or not.
 */
function noSuchRoute(request: NextRequest) {
  return NextResponse.rewrite(new URL("/_no-such-route", request.url));
}

/** Carries refreshed session cookies over to a different response. */
function withCookies(target: NextResponse, source: NextResponse) {
  for (const cookie of source.cookies.getAll()) target.cookies.set(cookie);
  return target;
}

export const config = {
  // Run on everything except Next.js internals and image files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
