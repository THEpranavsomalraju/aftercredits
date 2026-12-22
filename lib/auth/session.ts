import { isLiveSite } from "@/lib/env";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/**
 * True when the request comes from a signed-in person. Server actions call
 * this before doing anything, because an action can be called by anyone.
 *
 * A laptop with no Supabase keys has no sign-in at all, so everyone counts as
 * signed in there. That never applies on the live site.
 */
export async function isSignedIn(): Promise<boolean> {
  if (!supabaseConfigured) return !isLiveSite();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user !== null;
}
