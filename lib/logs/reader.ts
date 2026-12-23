import { createClient } from "@/lib/supabase/client";

/**
 * Who is signed in, as this browser's own sign-in says. The log store (lib/logs/store.ts) asks, so that a tab never
 * goes on showing one person's log after another person signed in from a second tab.
 *
 * This is only ever a reason to forget logs and ask the server again. Whose logs are read or written is decided
 * by the server, from the sign-in, on every request.
 */
export type Reader = {
  /** The id of the person signed in now, or null for nobody. "unknown" when that could not be found out. */
  now: () => Promise<string | null | "unknown">;
  /** Calls `onPerson` whenever the person may have changed. Returns a function that stops the calls. */
  watch: (onPerson: (id: string | null) => void) => () => void;
};

/** The reader from Supabase's sign-in in this browser. Call it only where there are sign-in keys. */
export function signedInReader(): Reader {
  async function now(): Promise<string | null | "unknown"> {
    try {
      // Read from the sign-in this browser holds, which every tab shares. It asks no server.
      const { data } = await createClient().auth.getSession();
      return data.session?.user.id ?? null;
    } catch {
      return "unknown";
    }
  }

  return {
    now,
    watch(onPerson) {
      // Signing in and out happen on the server here (app/join/actions.ts, app/auth/sign-out/route.ts), so another
      // tab is told nothing when they happen. A tab finds out when it is looked at again.
      const look = () => {
        if (document.visibilityState !== "visible") return;
        void now().then((id) => id !== "unknown" && onPerson(id));
      };
      document.addEventListener("visibilitychange", look);
      window.addEventListener("focus", look);
      // And whatever Supabase itself notices in this browser: a session that ran out, a sign-in that came back.
      let stopListening = () => {};
      try {
        const { data } = createClient().auth.onAuthStateChange((_event, session) => onPerson(session?.user.id ?? null));
        stopListening = () => data.subscription.unsubscribe();
      } catch {
        // Without it the two listeners above still find out.
      }
      return () => {
        document.removeEventListener("visibilitychange", look);
        window.removeEventListener("focus", look);
        stopListening();
      };
    },
  };
}
