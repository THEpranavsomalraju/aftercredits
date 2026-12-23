import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/auth/paths";
import { signInFirst } from "@/lib/auth/sign-in-first";
import { supabaseConfigured, supabaseKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * The sign-in gate. Runs before every page and API route.
 *
 * It does two jobs:
 * 1. Keeps the person's session fresh.
 * 2. Sends signed-out visitors to /join.
 *
 * This is the first check, not the only one. Every API route must still
 * check the user itself before reading or changing data.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (!supabaseConfigured) {
    // A teammate without Supabase keys can still run the app locally.
    // A deployed site with missing keys stays locked.
    if (process.env.NODE_ENV !== "production" || isPublicPath(pathname)) {
      return NextResponse.next();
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

  if (!signedIn && !isPublicPath(pathname)) {
    return blocked(request, response, pathname + search);
  }

  if (signedIn && pathname === "/join") {
    return withCookies(NextResponse.redirect(new URL("/", request.url)), response);
  }

  // The public screen for seeing a history before signing in. A signed-in person has the real import screen.
  if (signedIn && pathname === "/try") {
    return withCookies(NextResponse.redirect(new URL("/import", request.url)), response);
  }

  return response;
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

/** Carries refreshed session cookies over to a different response. */
function withCookies(target: NextResponse, source: NextResponse) {
  for (const cookie of source.cookies.getAll()) target.cookies.set(cookie);
  return target;
}

export const config = {
  // Run on everything except Next.js internals and image files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
