"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { TextInput } from "@/components/field";
import { useMyProfile } from "@/lib/profile/use-profile";

const NO_ANSWER = "The site didn’t answer, so your account may not be deleted. Check your connection and try again.";

/** Asks the server to delete the account. Gives null once it is deleted, or why not, in words for the person. */
async function sendDelete(username: string): Promise<string | null> {
  try {
    const response = await fetch("/api/v1/me", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    if (response.ok) return null;
    const { error } = await response.json();
    return typeof error === "string" ? error : NO_ANSWER;
  } catch {
    return NO_ANSWER;
  }
}

/** "Delete account" on the profile, and the window that asks for the username first. Nothing where there is no account. */
export function DeleteAccount() {
  const { keptIn, details } = useMyProfile();
  const [open, setOpen] = useState(false);
  // Kept from the press. The profile behind the window is read again now and then, and after the delete it is gone.
  const [username, setUsername] = useState("");
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState<"asking" | "deleting" | "deleted">("asking");
  const [failed, setFailed] = useState<string | null>(null);
  const fieldId = useId();

  function ask() {
    if (!details) return;
    setUsername(details.username);
    setTyped("");
    setFailed(null);
    setOpen(true);
  }

  function close() {
    // A full page load, so nothing of the deleted account stays in this tab's memory.
    if (step === "deleted") window.location.replace("/join");
    else setOpen(false);
  }

  const matches = typed.trim().toLowerCase() === username.toLowerCase();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!matches || step !== "asking") return;
    setStep("deleting");
    setFailed(null);
    const reason = await sendDelete(username);
    setFailed(reason);
    setStep(reason === null ? "deleted" : "asking");
    // The window may have been closed while the server worked. What came of it is shown either way.
    setOpen(true);
  }

  if (!open && (keptIn !== "account" || !details)) return null;

  return (
    <div className="mt-4">
      <Button variant="outlined" onClick={ask}>
        Delete account
      </Button>
      <Dialog open={open} onClose={close} title={step === "deleted" ? "Account deleted" : "Delete your account?"}>
        {step === "deleted" ? (
          <p role="status" className="text-soft">
            You’re signed out.
          </p>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <p className="max-w-[52ch] text-soft">
              Your profile, your log and reviews, and who you follow are deleted. This can’t be undone. Everything else
              on your profile stays in this browser until you clear its data.
            </p>
            <div className="grid gap-1.5">
              <label htmlFor={fieldId} className="text-sm font-semibold wrap-anywhere">
                Type {username} to confirm
              </label>
              <TextInput
                id={fieldId}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                readOnly={step === "deleting"}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
              />
            </div>
            {failed && (
              <p role="alert" className="text-sm">
                {failed}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!matches || step === "deleting"}>
                Delete account
              </Button>
              <Button variant="quiet" onClick={close} disabled={step === "deleting"}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
