"use client";

import { useSyncExternalStore } from "react";
import { useInBrowser } from "@/lib/saved/use-saved";
import { profileStore, saveProfileDetails, type ProfileStore } from "./store";

/** The person's own username, name and about line, kept in step across every component and every tab. */
export function useProfileDetails(store: ProfileStore = profileStore) {
  const details = useSyncExternalStore(store.subscribe, store.read, () => null);
  const ready = useInBrowser();

  return {
    /** Null until a profile is set up. */
    details,
    /** False until the profile has been read. */
    ready,
    /** Checks what was typed and keeps it, or says why not. */
    save: (typed: unknown) => saveProfileDetails(typed, store),
  };
}
