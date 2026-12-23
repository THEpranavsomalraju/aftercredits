"use client";

import { Suspense, useOptimistic, useState, useTransition } from "react";
import { useHideScores } from "@/components/hide-scores";
import { setHideScores } from "@/lib/preferences/actions";

/** How an on-off switch looks. "Show my counts" in the profile form uses it too. */
export const switchClass =
  "relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-line transition-colors duration-150 ease-out " +
  "before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-soft " +
  "before:transition-[translate,background-color] before:duration-150 before:ease-out " +
  "checked:bg-ink checked:before:translate-x-5 checked:before:bg-bg disabled:cursor-default disabled:opacity-40";

/**
 * The "Hide scores until I ask" switch on the profile page.
 * It saves as soon as it is changed, and every score on the site follows.
 */
export function HideScoresSwitch() {
  return (
    <>
      {/* The whole row is the label, so there is plenty to press. */}
      <label className="mt-2 flex min-h-11 max-w-[52ch] cursor-pointer items-center justify-between gap-4">
        <span>Hide scores until I ask</span>
        {/* The choice comes from a cookie, so the switch waits for it. */}
        <Suspense fallback={<input type="checkbox" role="switch" disabled className={switchClass} />}>
          <Switch />
        </Suspense>
      </label>
      <p id="hide-scores-help" className="max-w-[52ch] text-sm text-soft">
        Every Everyone score stays covered until you choose to see it. Your own ratings are never hidden.
      </p>
    </>
  );
}

function Switch() {
  const saved = useHideScores();
  // Shows the new choice at once, then settles on what the server saved.
  const [hide, setHide] = useOptimistic(saved);
  const [, startSaving] = useTransition();
  const [failed, setFailed] = useState(false);

  function change(next: boolean) {
    startSaving(async () => {
      setHide(next);
      const result = await setHideScores(next);
      setFailed(!result.ok);
    });
  }

  return (
    <>
      <input
        type="checkbox"
        role="switch"
        checked={hide}
        onChange={(event) => change(event.target.checked)}
        aria-describedby="hide-scores-help"
        className={switchClass}
      />
      {failed && (
        <span role="alert" className="sr-only">
          That did not save. Try again.
        </span>
      )}
    </>
  );
}
