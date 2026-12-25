"use server";

import { tooManyLine } from "@/lib/api/answers";
import { changePasswordSchema } from "@/lib/auth/credentials";
import { NO_PASSWORD_TO_SET, NOT_CURRENT_PASSWORD, notChangedLine, SAME_AS_CURRENT } from "@/lib/auth/password-lines";
import { hasPassword, type SessionClaims } from "@/lib/auth/recovery";
import { overLimit } from "@/lib/limits";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient, createClientWithoutSession } from "@/lib/supabase/server";

/** What "Change password" shows after a try. `changed` means the new password is saved. */
export type ChangePasswordState = { message: string; changed?: boolean };

/**
 * Changes the password of the person signed in, who must know the current one. The current password is checked
 * here, by signing in with it on a Supabase client that keeps nothing, because a Supabase project only checks it
 * itself when it is set to. Every other sign-in to the account is then ended.
 */
export async function changePassword(_previous: ChangePasswordState, formData: FormData): Promise<ChangePasswordState> {
  if (!supabaseConfigured) return { message: "Sign-in isn’t set up on this copy." };

  const parsed = changePasswordSchema.safeParse({ current: formData.get("current"), password: formData.get("password") });
  if (!parsed.success) return { message: parsed.error.issues[0].message };
  const { current, password } = parsed.data;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims: SessionClaims | undefined = data?.claims;
  if (!claims?.sub || !claims.email) return { message: "Sign in first." };
  if (!hasPassword(claims)) return { message: NO_PASSWORD_TO_SET };

  // Each try is a guess at the current password, so both are counted before it is checked.
  const forPerson = await overLimit("password-change", claims.sub);
  const fromAddress = await overLimit("password-change", null);
  if (fromAddress !== null || forPerson !== null) return { message: tooManyLine(Math.max(fromAddress ?? 0, forPerson ?? 0)) };

  const check = await createClientWithoutSession().auth.signInWithPassword({ email: claims.email, password: current });
  if (check.error) return { message: check.error.code === "invalid_credentials" ? NOT_CURRENT_PASSWORD : notChangedLine(null) };
  if (current === password) return { message: SAME_AS_CURRENT };

  const { error } = await supabase.auth.updateUser({ password, current_password: current });
  if (error) return { message: notChangedLine(error) };

  // This browser stays signed in. The check's own sign-in above is one of the others.
  await supabase.auth.signOut({ scope: "others" });
  return { changed: true, message: "Password changed." };
}
