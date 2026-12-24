"use client";

import { useState } from "react";
import { Switch } from "@/components/field";
import { HIDDEN_FROM_VISITORS_ROUTE, hiddenFromVisitorsSchema } from "@/lib/profile/visitors";

/** Sends the choice and gives back what the server saved, or null when it did not save. Never throws. */
async function save(hiddenFromVisitors: boolean): Promise<boolean | null> {
  try {
    const response = await fetch(HIDDEN_FROM_VISITORS_ROUTE, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hiddenFromVisitors }),
    });
    if (!response.ok) return null;
    return hiddenFromVisitorsSchema.parse(await response.json()).hiddenFromVisitors;
  } catch {
    return null;
  }
}

/**
 * The "Hide my profile from people without an account" switch on the Account page (#321). It saves as soon as
 * it is changed, and then shows what the server saved. `start` is what the account held when the page was drawn.
 */
export function HideFromVisitorsSwitch({ start }: { start: boolean }) {
  const [hidden, setHidden] = useState(start);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function change(next: boolean) {
    setSaving(true);
    setFailed(false);
    // Shows the new choice at once, then settles on what the server saved, or goes back when it saved nothing.
    setHidden(next);
    const saved = await save(next);
    setHidden(saved ?? !next);
    setFailed(saved === null);
    setSaving(false);
  }

  return (
    <>
      {/* The whole row is the label, so there is plenty to press. */}
      <label className="mt-2 flex min-h-11 max-w-[52ch] cursor-pointer items-center justify-between gap-4">
        <span>Hide my profile from people without an account</span>
        {/* It holds still while a save runs, so two choices never cross. Not disabled: that would drop the focus. */}
        <Switch checked={hidden} onChange={(event) => !saving && void change(event.target.checked)} aria-busy={saving} />
      </label>
      {failed && (
        <p role="alert" className="mt-1 max-w-[52ch] text-sm">
          That didn’t save. Try again.
        </p>
      )}
    </>
  );
}
