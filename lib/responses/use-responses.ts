"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useMyProfile } from "@/lib/profile/use-profile";
import { useInBrowser } from "@/lib/saved/use-saved";
import { canRespond, NO_RESPONSES, respond, responseTo, writersNotForMe, type ResponseKind } from "./model";
import { responsesStore, type ResponsesStore } from "./store";

/** What this reader said back to one review, kept in step across every component and every tab. */
export function useResponse(review: { id: string; author: string }, store: ResponsesStore = responsesStore) {
  const all = useSyncExternalStore(store.subscribe, store.read, () => NO_RESPONSES);
  const ready = useInBrowser();
  const { status, details } = useMyProfile();
  const reader = details?.username ?? null;
  // Until the profile is read, the review may be the reader's own.
  const allowed = status === "ready" && canRespond(review, reader);

  return {
    /** "thanks", "less", or null when they said nothing. */
    said: responseTo(all, review.id),
    /** False until what the browser keeps has been read. */
    ready,
    /** False on the reader's own review, and until we know who the reader is. */
    allowed,
    /** True once we know the review is the reader's own. */
    own: status === "ready" && !allowed,
    /** Says one thing in place of whatever was said, or with null takes it back. */
    say: (kind: ResponseKind | null) => {
      if (!allowed) return;
      const before = store.read();
      const after = respond(before, review, kind, reader);
      if (after !== before) store.write(after);
    },
  };
}

/** The writers this reader pressed "Not for me" on. Empty on the server and until the browser's store is read. */
export function useWritersNotForMe(store: ResponsesStore = responsesStore): string[] {
  const all = useSyncExternalStore(store.subscribe, store.read, () => NO_RESPONSES);
  return useMemo(() => writersNotForMe(all), [all]);
}
