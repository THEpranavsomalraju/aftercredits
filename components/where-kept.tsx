"use client";

import { useSyncExternalStore } from "react";
import { mover, NOT_KNOWN_YET } from "@/lib/logs/mover";
import { useMyLogs } from "@/lib/logs/use-my-logs";

/**
 * The line under "Your data" on the profile that says where things are kept. It must be true of the code, so it
 * asks the same store the screens read (createMyLogs in lib/logs/store.ts) and says nothing until that is known.
 * The profile is in the account wherever the log is (lib/profile/use-profile.ts), and so are the lists: the routes
 * for both say "account" on exactly the copies that have a database (GET in app/api/v1/me/logs/route.ts and in
 * app/api/v1/me/lists/route.ts, read by createMyLists in lib/lists/store.ts). Everything else on the page is
 * still kept in the browser.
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
        ? "Your log, profile and lists are kept in your account. Everything else on this page is kept in this browser, and nowhere else yet."
        : "Your log and everything else on this page is kept in this browser, and nowhere else yet. Nobody else can see it."}
    </p>
  );
}
