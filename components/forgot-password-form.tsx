"use client";

import { useActionState, useState } from "react";
import { askForResetLink, type ForgotFormState } from "@/app/join/actions";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";

const start: ForgotFormState = { message: "" };

type ForgotPasswordFormProps = {
  /** What the person had already typed on the sign-in form. */
  email?: string;
  /** Tells the sign-in form what is typed here, so going back keeps it. */
  onEmail?: (email: string) => void;
  /** The page the person was going to, carried through the email and back. */
  next: string;
};

/** Asks for the email to send a "set a new password" link to. The answer is the same for every email. */
export function ForgotPasswordForm({ email = "", onEmail, next }: ForgotPasswordFormProps) {
  const [typed, setTyped] = useState(email);
  const [state, formAction, waiting] = useActionState(askForResetLink, start);

  return (
    <form action={formAction} className="grid gap-3">
      <input type="hidden" name="next" value={next} />

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">Email</span>
        <TextInput
          type="email"
          name="email"
          required
          autoComplete="email"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            onEmail?.(event.target.value);
          }}
        />
      </label>

      <Button type="submit" variant="quiet" disabled={waiting} aria-busy={waiting}>
        Send reset link
      </Button>

      <p role="alert" className={`text-sm empty:hidden ${state.sent ? "text-ink" : "text-soft"}`}>
        {state.message}
      </p>
    </form>
  );
}
