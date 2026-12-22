"use client";

import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { submitEmailForm, type EmailFormState } from "@/app/join/actions";
import { PASSWORD_MIN_CHARS } from "@/lib/config";

const fieldClass =
  "min-h-11 w-full rounded-button border border-line bg-raised px-3 py-2.5 text-base text-ink placeholder:text-soft";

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
        <input type="email" name="email" required autoComplete="email" className={fieldClass} />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">Password</span>
        <input
          type="password"
          name="password"
          required
          minLength={PASSWORD_MIN_CHARS}
          autoComplete={creating ? "new-password" : "current-password"}
          className={fieldClass}
        />
        {creating && <span className="text-sm text-soft">At least {PASSWORD_MIN_CHARS} characters.</span>}
      </label>

      <button
        type="submit"
        disabled={waiting}
        aria-busy={waiting}
        className="flex min-h-11 cursor-pointer items-center justify-center rounded-button bg-raised px-5 font-semibold text-ink transition-transform active:scale-[.97] disabled:cursor-default disabled:opacity-40"
      >
        {creating ? "Create account" : "Sign in"}
      </button>

      <p role="alert" className={`min-h-5 text-sm ${state.sent ? "text-ink" : "text-soft"}`}>
        {state.message}
      </p>

      <p className="text-sm text-soft">
        {creating ? "Already have an account?" : "New here?"}{" "}
        <button
          type="button"
          onClick={() => setMode(creating ? "sign-in" : "sign-up")}
          className="min-h-11 cursor-pointer font-semibold text-ink underline"
        >
          {creating ? "Sign in" : "Create an account"}
        </button>
      </p>
    </form>
  );
}
