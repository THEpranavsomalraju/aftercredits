/** The other tabs of this site, which tell each other when one of them saved something to the account. */
export type OtherTabs = {
  /** Calls `onSaved` when another tab saved. Returns a function that stops the calls. */
  watch: (onSaved: () => void) => () => void;
  /** Tells the other tabs that this one saved. */
  announce: () => void;
};

/** `name` is what the tabs tell each other on. Each kind of thing has its own: a person's logs, their Want to watch. */
export function otherTabs(name: string): OtherTabs {
  // Made on first use, so nothing here runs on the server.
  let channel: BroadcastChannel | null = null;
  const tabs = () => (channel ??= new BroadcastChannel(name));

  return {
    watch(onSaved) {
      try {
        const listening = tabs();
        listening.addEventListener("message", onSaved);
        return () => listening.removeEventListener("message", onSaved);
      } catch {
        return () => {};
      }
    },
    announce() {
      try {
        tabs().postMessage("saved");
      } catch {
        // A browser without this only misses the other tabs catching up at once.
      }
    },
  };
}
