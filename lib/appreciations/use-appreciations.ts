"use client";

import { useSyncExternalStore } from "react";
import type { Appreciation } from "@/lib/config";
import { useProfileDetails } from "@/lib/profile/use-profile";
import { useInBrowser } from "@/lib/saved/use-saved";
import { canAppreciate, NOTHING_SAID, saidAbout, toggleAppreciation } from "./model";
import { appreciationsStore, type AppreciationsStore } from "./store";

/** What this reader said about one review, kept in step across every component and every tab. */
export function useAppreciations(review: { id: string; author: string }, store: AppreciationsStore = appreciationsStore) {
  const all = useSyncExternalStore(store.subscribe, store.read, () => NOTHING_SAID);
  const ready = useInBrowser();
  const reader = useProfileDetails().details?.username ?? null;

  return {
    said: saidAbout(all, review.id),
    /** False until what the browser keeps has been read. */
    ready,
    /** False on the reader's own review. */
    allowed: canAppreciate(review, reader),
    toggle: (what: Appreciation) => {
      const before = store.read();
      const after = toggleAppreciation(before, review, what, reader);
      if (after !== before) store.write(after);
    },
  };
}
