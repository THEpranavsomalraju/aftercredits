"use server";

import { redirect } from "next/navigation";
import { tooManyLine } from "@/lib/api/answers";
import { afterSignInPath } from "@/lib/auth/after-sign-in";
import { newPasswordSchema } from "@/lib/auth/credentials";
import { NO_PASSWORD_TO_SET, notChangedLine, RESET_LINK_EXPIRED } from "@/lib/auth/password-lines";
import { hasPassword, isRecovering, type SessionClaims } from "@/lib/auth/recovery";
import { overLimit } from "@/lib/limits";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/** What the "Set a new password" form shows after a try. `expired` means this person may not set one here: they need a new link. */
export type NewPasswordFormState = { message: string; expired?: boolean };

/**
 * Sets a new password without the old one. ONLY FOR A SIGN-IN THAT BEGAN FROM THE EMAILED LINK, a short while
 * ago (isRecovering): anyone else is told the link has expired, so a browser left signed in cannot be used to
 * take the account over. That is read from the session Supabase signed, never from the form or the address.
 *
 * Once the password is saved, every sign-in to the account is ended, this one included, and the person is signed
 * in again with the new password. So the link's sign-in sets one password and no more, and a browser someone
 * else was signed in on is signed out.
 */
export async function setNewPassword(_previous: NewPasswordFormState, formData: FormData): Promise<NewPasswordFormState> {
  if (!supabaseConfigured) return { message: "Sign-in isn’t set up on this copy." };

  const parsed = newPasswordSchema.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { message: parsed.error.issues[0].message };
  const { password } = parsed.data;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims: SessionClaims | undefined = data?.claims;
  // Nobody signed in, a person who is simply signed in, and a link opened too long ago all get the same line.
  if (!claims?.sub || !claims.email || !isRecovering(claims)) return { expired: true, message: RESET_LINK_EXPIRED };
  if (!hasPassword(claims)) return { message: NO_PASSWORD_TO_SET };

  const forPerson = await overLimit("password-set", claims.sub);
  const fromAddress = await overLimit("password-set", null);
  if (fromAddress !== null || forPerson !== null) return { message: tooManyLine(Math.max(fromAddress ?? 0, forPerson ?? 0)) };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { message: notChangedLine(error) };

  await supabase.auth.signOut({ scope: "global" });
  const fresh = await supabase.auth.signInWithPassword({ email: claims.email, password });
  // The password is saved either way. The join page takes it.
  if (fresh.error || !fresh.data.user) redirect("/join");

  // afterSignInPath only ever gives a path on our own site.
  redirect(await afterSignInPath(fresh.data.user.id, formData.get("next")?.toString()));
}
