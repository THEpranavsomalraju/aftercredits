import { createBrowserStore, type Store } from "@/lib/browser-store";

// Whether a person has seen the reveal before their "You on film" card (#287). It is kept in this browser, under
// the person's id, so two people who share a browser each get their first time. Keeping it on the account
// instead is in docs/LATER.md.

const stores = new Map<string, Store<boolean>>();

/** Where the flag for one person is kept. `owner` is their id, or "stand-in" for the made-up log. */
export function revealSeenKey(owner: string): string {
  return `halation:reveal-seen:${owner}`;
}

function storeFor(owner: string): Store<boolean> {
  const key = revealSeenKey(owner);
  let store = stores.get(key);
  if (!store) {
    // Anything kept there that is not `true` counts as not seen.
    store = createBrowserStore<boolean>(key, (text) => text === "true", false);
    stores.set(key, store);
  }
  return store;
}

/** True when this person has seen the reveal in this browser. */
export function hasSeenReveal(owner: string): boolean {
  return storeFor(owner).read();
}

/** Remembers that this person has seen the reveal. When storage is off it is remembered until the page closes. */
export function markRevealSeen(owner: string): void {
  storeFor(owner).write(true);
}
