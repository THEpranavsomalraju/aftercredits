"use client";

import { useActionState, useState } from "react";
import { changePassword, type ChangePasswordState } from "@/app/(app)/profile/account/actions";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { TextInput } from "@/components/field";
import { PASSWORD_MIN_CHARS } from "@/lib/config";

const start: ChangePasswordState = { message: "" };

/** "Change password" on the Account screen, and the window that asks for the current password and the new one. */
export function ChangePassword() {
  const [open, setOpen] = useState(false);
  // A new form each time the window opens, so nothing typed or said last time is still in it.
  const [opened, setOpened] = useState(0);

  return (
    <>
      <Button
        variant="quiet"
        className="mt-4"
        onClick={() => {
          setOpened((count) => count + 1);
          setOpen(true);
        }}
      >
        Change password
      </Button>
      <ChangePasswordWindow key={opened} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function ChangePasswordWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, formAction, waiting] = useActionState(changePassword, start);

  return (
    <Dialog open={open} onClose={onClose} title={state.changed ? "Password changed" : "Change password"}>
      {state.changed ? (
        <p role="status" className="max-w-[52ch] text-soft">
          Every other browser signed in to this account is signed out.
        </p>
      ) : (
        <form action={formAction} className="grid gap-4">
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold">Current password</span>
            <TextInput type="password" name="current" required autoComplete="current-password" readOnly={waiting} />
          </label>
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold">New password</span>
            <TextInput type="password" name="password" required minLength={PASSWORD_MIN_CHARS} autoComplete="new-password" readOnly={waiting} />
            <span className="text-sm text-soft">At least {PASSWORD_MIN_CHARS} characters.</span>
          </label>
          {state.message && (
            <p role="alert" className="text-sm">
              {state.message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={waiting} aria-busy={waiting}>
              Change password
            </Button>
            <Button variant="quiet" onClick={onClose} disabled={waiting}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
