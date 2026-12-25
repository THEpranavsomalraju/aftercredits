"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { tooManyLine } from "@/lib/api/answers";
import { credentialsSchema, forgotPasswordSchema } from "@/lib/auth/credentials";
import { afterSignInPath } from "@/lib/auth/after-sign-in";
import { safeNextPath } from "@/lib/auth/paths";
import { overLimit } from "@/lib/limits";
import { supabaseConfigured } from "@/lib/supabase/env";
import { RESET_LINK_SENT } from "@/lib/auth/password-lines";
import { createClient, createClientWithoutSession } from "@/lib/supabase/server";

/** What the form shows after a try. `sent` means a confirmation email went out. */
export type EmailFormState = { message: string; sent?: boolean };

/** Signs a person in, or creates their account, with an email and password. */
export async function submitEmailForm(_previous: EmailFormState, formData: FormData): Promise<EmailFormState> {
  if (!supabaseConfigured) return { message: "Sign-in isn’t set up on this copy." };

  const parsed = credentialsSchema.safeParse({
    mode: formData.get("mode"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { message: parsed.error.issues[0].message };

  // Counted against the network address, because nobody is signed in yet. Supabase has limits of its own as well.
  const wait = await overLimit("sign-in", null);
  if (wait !== null) return { message: tooManyLine(wait) };

  const { mode, email, password } = parsed.data;
  const next = safeNextPath(formData.get("next")?.toString());
  const supabase = await createClient();

  if (mode === "sign-in") {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    // One message for every failure, so nobody can test which emails have accounts.
    if (error) return { message: "That email and password don’t match an account." };
    redirect(await afterSignInPath(data.user.id, next));
  }

  // The confirmation email links back to our callback, which signs the person in and sends them on.
  const origin = (await headers()).get("origin") ?? "";
  const callback = `${origin}/auth/callback?next=${encodeURIComponent(next)}`;

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: callback },
  });
  if (error) {
    // Supabase limits how many confirmation emails it sends per hour.
    if (error.code === "over_email_send_rate_limit") {
      return { message: "Too many sign-ups right now, and your email wasn’t sent. Try again later." };
    }
    return { message: "That account wasn’t created. Try again, or sign in if you have one." };
  }

  // With email confirmation turned off in Supabase, the person is signed in right away.
  if (data.session) redirect(await afterSignInPath(data.session.user.id, next));

  return {
    sent: true,
    // Supabase gives this same answer when the email already has an account, and
    // sends nothing, so the message has to cover that case too.
    message:
      "Check your inbox and open the link in this browser. " +
      "No email? You may already have an account: sign in, or use Continue with Google.",
  };
}

/** What the "forgot password" form shows after a try. `sent` means the one answer was given, not that an email went out. */
export type ForgotFormState = { message: string; sent?: boolean };

/**
 * Asks Supabase to email a link for setting a new password. THE ANSWER NEVER DEPENDS ON THE ACCOUNT: an email
 * with an account, one without, and one that signs in with Google all get the same line, after the same work.
 * Supabase is asked only once the answer is on its way (`after`), so how long it takes to look the account up
 * and send the email cannot be timed from outside either.
 */
export async function askForResetLink(_previous: ForgotFormState, formData: FormData): Promise<ForgotFormState> {
  if (!supabaseConfigured) return { message: "Sign-in isn’t set up on this copy." };

  const parsed = forgotPasswordSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { message: parsed.error.issues[0].message };
  const { email } = parsed.data;

  // Both are counted every time, whoever the email belongs to. The email's count is kept under a hash of it.
  const fromAddress = await overLimit("password-reset-address", null);
  const forEmail = await overLimit("password-reset-email", `email:${email}`);
  if (fromAddress !== null || forEmail !== null) return { message: tooManyLine(Math.max(fromAddress ?? 0, forEmail ?? 0)) };

  // The link in the email comes back to our own route, which checks it and opens "Set a new password".
  const next = safeNextPath(formData.get("next")?.toString());
  const origin = (await headers()).get("origin") ?? "";
  const link = `${origin}/auth/recover?next=${encodeURIComponent(next)}`;
  const supabase = createClientWithoutSession();

  after(async () => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: link });
      // Never the email: the server's log is not where that is kept.
      if (error) console.error(`A "forgot password" email was not sent: ${error.code ?? error.name}`);
    } catch {
      console.error('A "forgot password" email was not sent: Supabase did not answer.');
    }
  });

  return { sent: true, message: RESET_LINK_SENT };
}
