"use client";

import { useSyncExternalStore } from "react";
import type { Appreciation } from "@/lib/config";
import { useMyProfile } from "@/lib/profile/use-profile";
import { useInBrowser } from "@/lib/saved/use-saved";
import { canAppreciate, NOTHING_SAID, saidAbout, toggleAppreciation } from "./model";
import { appreciationsStore, type AppreciationsStore } from "./store";

/** What this reader said about one review, kept in step across every component and every tab. */
export function useAppreciations(review: { id: string; author: string }, store: AppreciationsStore = appreciationsStore) {
  const all = useSyncExternalStore(store.subscribe, store.read, () => NOTHING_SAID);
  const ready = useInBrowser();
  const { status, details } = useMyProfile();
  const reader = details?.username ?? null;
  // Until the profile is read, the review may be the reader's own.
  const allowed = status === "ready" && canAppreciate(review, reader);

  return {
    said: saidAbout(all, review.id),
    /** False until what the browser keeps has been read. */
    ready,
    /** False on the reader's own review, and until we know who the reader is. */
    allowed,
    toggle: (what: Appreciation) => {
      if (!allowed) return;
      const before = store.read();
      const after = toggleAppreciation(before, review, what, reader);
      if (after !== before) store.write(after);
    },
  };
}
