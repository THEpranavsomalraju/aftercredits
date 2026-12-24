import { createBrowserStore, type Store } from "@/lib/browser-store";
import { signedInReader, type Reader } from "@/lib/logs/reader";
import { supabaseConfigured } from "@/lib/supabase/env";

/**
 * Something this browser keeps for the person who is signed in, and for nobody else.
 *
 * A browser is shared: one person signs out and another signs in. So where there is a sign-in, each person's value
 * is kept under their own id, and only the value under the id of whoever is signed in now is ever read or written.
 *
 * WHAT WAS KEPT UNDER NO ID, OR UNDER ANOTHER ID, IS NEVER OPENED. It is not shown, copied or deleted: it may be
 * another person's. That includes what a browser kept under the plain key before values were kept by person.
 *
 * It is the Store of lib/browser-store.ts with one difference: who is signed in is not known the moment the page
 * starts, so there is a way to ask whether the value has been read yet. Until then it reads as empty.
 */
export type PersonStore<Value> = Store<Value> & {
  /** True once it is known whose value this is. Until then `read` gives the empty value. */
  isReady: () => boolean;
  /** Resolves once it is known whose value this is. Asking starts the finding out. */
  ready: () => Promise<void>;
};

/** Where one person's value is kept. */
export function personKey(key: string, person: string): string {
  return `${key}:${person}`;
}

/**
 * `key`, `parse` and `empty` are as for createBrowserStore. On a copy of the site with no sign-in keys there is
 * nobody to tell apart, and the value is kept under `key` itself, as it was before accounts.
 *
 * With nobody signed in, a value lasts only until the page closes or someone signs in. Nothing is stored for nobody.
 */
export function createPersonStore<Value>(
  key: string,
  parse: (text: string) => Value,
  empty: Value,
  hasSignIn: boolean = supabaseConfigured,
  reader: Reader | null = hasSignIn ? signedInReader() : null,
): PersonStore<Value> {
  if (!reader) {
    const store = createBrowserStore(key, parse, empty);
    return { ...store, isReady: () => true, ready: () => Promise.resolve() };
  }
  const who = reader;

  const listeners = new Set<() => void>();
  /** Who is signed in: an id, null for nobody, and undefined until this browser's sign-in has said. */
  let person: string | null | undefined;
  /** The store over the signed-in person's own key. It is made only once their id is known. */
  let theirs: Store<Value> | null = null;
  /** What was written with nobody signed in. It is forgotten when anyone signs in. */
  let nobodys = empty;
  let finding: Promise<void> | null = null;
  let stopWatching = () => {};

  const tell = () => {
    for (const listener of listeners) listener();
  };

  function personIs(id: string | null): void {
    if (id === person) return;
    person = id;
    theirs = id === null ? null : createBrowserStore(personKey(key, id), parse, empty);
    nobodys = empty;
    tell();
  }

  function ready(): Promise<void> {
    // When this browser's sign-in cannot say who it is, nobody is taken to be signed in: nothing is shown or stored.
    finding ??= who.now().then((id) => {
      if (person === undefined) personIs(id === "unknown" ? null : id);
    });
    return finding;
  }

  // Another tab changed something. Whether it was this person's value is found when it is read again.
  const onStorage = () => tell();

  return {
    read: () => (theirs ? theirs.read() : nobodys),
    write(value) {
      // Before it is known who is signed in there is nowhere to put it, and nothing to have made it from.
      if (person === undefined) return;
      if (theirs) theirs.write(value);
      else nobodys = value;
      tell();
    },
    subscribe(onChange) {
      if (listeners.size === 0) {
        window.addEventListener("storage", onStorage);
        stopWatching = who.watch(personIs);
      }
      listeners.add(onChange);
      void ready();
      return () => {
        listeners.delete(onChange);
        if (listeners.size > 0) return;
        window.removeEventListener("storage", onStorage);
        stopWatching();
        stopWatching = () => {};
        // The next screen to listen asks again who is signed in, and shows nothing of this person meanwhile.
        person = undefined;
        theirs = null;
        nobodys = empty;
        finding = null;
      };
    },
    isReady: () => person !== undefined,
    ready,
  };
}
