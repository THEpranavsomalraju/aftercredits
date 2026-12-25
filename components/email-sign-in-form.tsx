"use client";

import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { submitEmailForm, type EmailFormState } from "@/app/join/actions";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { PASSWORD_MIN_CHARS } from "@/lib/config";

const start: EmailFormState = { message: "" };

const toggle =
  "min-h-11 min-w-11 cursor-pointer font-semibold text-ink underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink";

/** The email and password form on the join page. It signs in or creates an account, or asks for a "forgot password" link. */
export function EmailSignInForm() {
  const params = useSearchParams();
  const [mode, setMode] = useState<"sign-in" | "sign-up" | "forgot">("sign-in");
  // Held here so that it is still typed after a try, and when the person goes to "Forgot password?" and back.
  const [email, setEmail] = useState("");
  const [state, formAction, waiting] = useActionState(submitEmailForm, start);
  const creating = mode === "sign-up";
  const next = params.get("next") ?? "";

  if (mode === "forgot") {
    return (
      <div className="grid gap-3">
        <ForgotPasswordForm email={email} onEmail={setEmail} next={next} />
        <p className="-mt-1 text-sm text-soft">
          <button type="button" onClick={() => setMode("sign-in")} className={toggle}>
            Back to sign in
          </button>
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-3">
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="next" value={next} />

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">Email</span>
        <TextInput type="email" name="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">Password</span>
        <TextInput
          type="password"
          name="password"
          required
          minLength={PASSWORD_MIN_CHARS}
          autoComplete={creating ? "new-password" : "current-password"}
        />
        {creating && <span className="text-sm text-soft">At least {PASSWORD_MIN_CHARS} characters.</span>}
      </label>

      <Button type="submit" variant="quiet" disabled={waiting} aria-busy={waiting}>
        {creating ? "Create account" : "Sign in"}
      </Button>

      <p role="alert" className={`text-sm empty:hidden ${state.sent ? "text-ink" : "text-soft"}`}>
        {state.message}
      </p>

      <div className="-mt-1 flex flex-wrap items-center justify-between gap-x-4 text-sm text-soft">
        <p>
          {creating ? "Have an account?" : "New here?"}{" "}
          <button type="button" onClick={() => setMode(creating ? "sign-in" : "sign-up")} className={toggle}>
            {creating ? "Sign in" : "Create account"}
          </button>
        </p>
        {!creating && (
          <button
            type="button"
            onClick={() => setMode("forgot")}
            className="min-h-11 cursor-pointer underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink hover:decoration-ink"
          >
            Forgot password?
          </button>
        )}
      </div>
    </form>
  );
}
