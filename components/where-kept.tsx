"use client";

import { useSyncExternalStore } from "react";
import { mover, NOT_KNOWN_YET } from "@/lib/logs/mover";
import { useMyLogs } from "@/lib/logs/use-my-logs";

/**
 * The line under "Your data" on the Account screen that says where things are kept. It must be true of the code, so it
 * asks the same store the screens read (createMyLogs in lib/logs/store.ts) and says nothing until that is known.
 * The profile is in the account wherever the log is (lib/profile/use-profile.ts), and so are Want to watch
 * (createMySaved in lib/saved/store.ts) and the lists (createMyLists in lib/lists/store.ts): all four follow
 * whether the copy has a database. So do the favourites, the double bills and the calls (lib/kept-for-person.ts).
 * A call is read by its own account only (app/api/v1/me/record), and no page shows a double bill to anyone else.
 *
 * Where the account keeps the log, the line also waits a moment for lib/logs/mover.ts to say whether the card about
 * logs this browser holds from before comes right after it (see the profile page). The two then arrive in one pass,
 * and the page below moves once and not twice.
 */
export function WhereKept() {
  const { keptIn } = useMyLogs();
  const move = useSyncExternalStore(mover.subscribe, mover.read, () => NOT_KNOWN_YET);
  if (keptIn === null || (keptIn === "account" && move.step === "wait")) return null;

  return (
    <p className="mt-2 max-w-[52ch] text-soft">
      {keptIn === "account"
        ? "Your log, profile, Want to watch and lists are kept in your account. So are your favourites, double bills and calls. Nobody else can see your calls."
        : "Your log and everything else on your profile is kept in this browser, and nowhere else yet. Nobody else can see it."}
    </p>
  );
}
