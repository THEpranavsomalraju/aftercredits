"use client";

import { useSyncExternalStore } from "react";

// The width from which the profile has its side column. It is Tailwind's `lg`, written the same way, so the
// script and the page's CSS always agree on which layout is drawn.
const SIDE_COLUMN = "(min-width: 64rem)";

function subscribe(onChange: () => void) {
  const query = matchMedia(SIDE_COLUMN);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * True when the screen is wide enough for the profile's side column, false when it is one column, and null on
 * the server and for the first moment in the browser, when it is not known. A part of the profile that is drawn
 * in a different place in each layout asks this, so it is only ever drawn once.
 */
export function useSideColumn(): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(SIDE_COLUMN).matches,
    () => null,
  );
}
