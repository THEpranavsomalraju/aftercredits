/**
 * Something kept for one person: the "Want to watch" list, or their own lists.
 *
 * THIS IS THE SEAM. The screens only ever talk to a Store, through a hook.
 * Today every store keeps its value in the browser. When the database exists
 * (#4), write a second kind of store that talks to the API and point the
 * stores in lib/saved/store.ts and lib/lists/store.ts at it. No screen changes.
 */
export type Store<Value> = {
  /**
   * The whole value. It must hand back the very same object until the value
   * changes, because React compares the two to decide whether to draw again.
   */
  read: () => Value;
  /** Replaces the whole value, and tells everyone who subscribed. */
  write: (value: Value) => void;
  /** Calls `onChange` after every change, from this page or another tab. Returns a function that stops the calls. */
  subscribe: (onChange: () => void) => () => void;
};

/**
 * Keeps a value in the browser's localStorage, so it is on this device only.
 *
 * `key` is where it is kept. `parse` turns the kept text back into the value
 * and must never throw, whatever the text is. `empty` is the value before
 * anything was kept.
 *
 * When storage is turned off or full, the value still works for as long as the page is open.
 */
export function createBrowserStore<Value>(key: string, parse: (text: string) => Value, empty: Value): Store<Value> {
  const listeners = new Set<() => void>();
  // The last text read from storage and the value it gave, so `read` returns the same object until the text changes.
  let lastText: string | null = null;
  let lastValue = empty;
  // Set only when storage refused a write. The value then lives here until the page closes.
  let unkept: { value: Value } | null = null;

  function read(): Value {
    if (unkept) return unkept.value;
    let text: string | null;
    try {
      text = localStorage.getItem(key);
    } catch {
      return lastValue;
    }
    if (text !== lastText) {
      lastText = text;
      lastValue = text === null ? empty : parse(text);
    }
    return lastValue;
  }

  function write(value: Value): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      unkept = null;
    } catch {
      unkept = { value };
    }
    for (const listener of listeners) listener();
  }

  // Another tab changed the value. The browser only sends this to the tabs that did not make the change.
  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== key) return;
    for (const listener of listeners) listener();
  }

  function subscribe(onChange: () => void): () => void {
    if (listeners.size === 0) window.addEventListener("storage", onStorage);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
      if (listeners.size === 0) window.removeEventListener("storage", onStorage);
    };
  }

  return { read, write, subscribe };
}
