"use client";

import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { submitEmailForm, type EmailFormState } from "@/app/join/actions";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { PASSWORD_MIN_CHARS } from "@/lib/config";

const start: EmailFormState = { message: "" };

/** The email and password form on the join page. It signs in or creates an account. */
export function EmailSignInForm() {
  const params = useSearchParams();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [state, formAction, waiting] = useActionState(submitEmailForm, start);
  const creating = mode === "sign-up";

  return (
    <form action={formAction} className="grid gap-3">
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="next" value={params.get("next") ?? ""} />

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">Email</span>
        <TextInput type="email" name="email" required autoComplete="email" />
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

      <p className="-mt-1 text-sm text-soft">
        {creating ? "Already have an account?" : "New here?"}{" "}
        <button
          type="button"
          onClick={() => setMode(creating ? "sign-in" : "sign-up")}
          className="min-h-11 min-w-11 cursor-pointer font-semibold text-ink underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink"
        >
          {creating ? "Sign in" : "Create an account"}
        </button>
      </p>
    </form>
  );
}
