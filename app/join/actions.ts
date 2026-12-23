"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { tooManyLine } from "@/lib/api/answers";
import { credentialsSchema } from "@/lib/auth/credentials";
import { afterSignInPath } from "@/lib/auth/after-sign-in";
import { safeNextPath } from "@/lib/auth/paths";
import { overLimit } from "@/lib/limits";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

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
