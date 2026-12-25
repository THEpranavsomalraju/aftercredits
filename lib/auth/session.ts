import type { SessionClaims } from "@/lib/auth/recovery";
import { signInFirst } from "@/lib/auth/sign-in-first";
import { isLiveSite } from "@/lib/env";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/** The person making the request. The id is their Supabase user id. */
export type SignedInUser = { id: string };

/**
 * Asks Supabase who is making this request. Null when nobody is signed in, and
 * also when Supabase answers with an error or cannot be reached.
 *
 * Always getUser(), never getSession(): getSession() trusts whatever is in the
 * cookie, and getUser() checks it with Supabase's server.
 */
async function currentUser(): Promise<SignedInUser | null> {
  if (!supabaseConfigured) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id };
}

/**
 * The signed-in user, or a 401 for the route to return. Every protected route
 * handler starts with these two lines:
 *
 *   const user = await requireUser();
 *   if (user instanceof Response) return user;
 *
 * A laptop with no Supabase keys has no users, so there is no id to give and
 * this refuses there too. We never make one up: it could end up in the database.
 */
export async function requireUser(): Promise<SignedInUser | Response> {
  return (await currentUser()) ?? signInFirst();
}

/**
 * True when the request comes from a signed-in person. Server actions call
 * this before doing anything, because an action can be called by anyone.
 *
 * A laptop with no Supabase keys has no sign-in at all, so everyone counts as
 * signed in there. That never applies on the live site.
 */
export async function isSignedIn(): Promise<boolean> {
  return (await whoIsAsking()).signedIn;
}

/**
 * The same question as isSignedIn(), for an action that also counts the request toward a rate limit
 * (lib/limits). `id` is the person to count it against. It is null when nobody is signed in, and on a laptop with
 * no Supabase keys, where everyone counts as signed in and nobody has an id.
 */
export async function whoIsAsking(): Promise<{ signedIn: boolean; id: string | null }> {
  if (!supabaseConfigured) return { signedIn: !isLiveSite(), id: null };
  const user = await currentUser();
  return { signedIn: user !== null, id: user?.id ?? null };
}

/**
 * What the session says about the person making this request, checked by Supabase's signature or by its server:
 * who they are, how the session began and which ways in the account has (lib/auth/recovery.ts reads those).
 * Null when nobody is signed in.
 */
export async function sessionClaims(): Promise<SessionClaims | null> {
  if (!supabaseConfigured) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims.sub) return null;
  return data.claims;
}
