"use client";

import Link from "next/link";
import { useActionState } from "react";
import { setNewPassword, type NewPasswordFormState } from "@/app/join/new-password/actions";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { EXPIRED_LINK_PARAM, NEW_PASSWORD_PATH } from "@/lib/auth/paths";
import { PASSWORD_MIN_CHARS } from "@/lib/config";

const start: NewPasswordFormState = { message: "" };

/** The one field of "Set a new password". The server decides whether this person may use it. */
export function NewPasswordForm({ next }: { next: string }) {
  const [state, formAction, waiting] = useActionState(setNewPassword, start);

  return (
    <form action={formAction} className="grid gap-3">
      <input type="hidden" name="next" value={next} />

      <label className="grid gap-1.5">
        <span className="text-sm font-semibold">New password</span>
        <TextInput type="password" name="password" required minLength={PASSWORD_MIN_CHARS} autoComplete="new-password" />
        <span className="text-sm text-soft">At least {PASSWORD_MIN_CHARS} characters.</span>
      </label>

      <Button type="submit" variant="quiet" disabled={waiting} aria-busy={waiting}>
        Save password
      </Button>

      <p role="alert" className="text-sm text-soft empty:hidden">
        {state.message}
      </p>
      {/* The screen that asks for the email again. */}
      {state.expired && (
        <p className="text-sm text-soft">
          <Link
            href={`${NEW_PASSWORD_PATH}?${EXPIRED_LINK_PARAM}=expired`}
            className="tap-room underline decoration-line underline-offset-4 hover:text-ink hover:decoration-ink"
          >
            Send a new link
          </Link>
        </p>
      )}
    </form>
  );
}
