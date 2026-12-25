import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { supabaseKey, supabaseUrl } from "./env";

/**
 * Supabase for code that runs on the server: route handlers, server actions,
 * and server components. Make a new one for each request.
 *
 * Supabase's client reads the clock to see whether the session in the cookies has run out
 * (`Date.now()` in its `__loadSession`). Next.js also draws a page ahead of a visit, with the
 * visitor's cookies, and refuses a reading of the clock there: the answer would be kept and
 * reused. `await io()` says that what follows belongs to a real request, so who is signed in is
 * never worked out ahead and kept. In a request, a route handler or a server action it does nothing.
 * See node_modules/next/dist/docs/app/api-reference/functions/io.md, "Synchronous IO after request data".
 */
export async function createClient() {
  const cookieStore = await cookies();
  await io();

  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server components cannot set cookies. That is fine, because
          // proxy.ts refreshes the session on every request.
        }
      },
    },
  });
}

/**
 * Supabase with no session and no cookies, for asking it a question that must not change who is signed in here:
 * whether a password is the right one for an email (changing a password from Account). Whatever sign-in it makes
 * is kept nowhere.
 */
export function createClientWithoutSession() {
  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: { getAll: () => [], setAll: () => {} },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
