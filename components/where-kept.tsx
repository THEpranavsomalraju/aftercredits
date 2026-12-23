"use client";

import { useMyLogs } from "@/lib/logs/use-my-logs";

/**
 * The line under "Your data" on the profile that says where things are kept. It must be true of the code, so it
 * asks the same store the screens read (createMyLogs in lib/logs/store.ts) and says nothing until that is known.
 * The profile is in the account wherever the log is (lib/profile/use-profile.ts). Everything else on the page
 * is still kept in the browser.
 */
export function WhereKept() {
  const { keptIn } = useMyLogs();
  if (keptIn === null) return null;

  return (
    <p className="mt-2 max-w-[52ch] text-soft">
      {keptIn === "account"
        ? "Your log and profile are kept in your account. Everything else on this page is kept in this browser, and nowhere else yet."
        : "Your log and everything else on this page is kept in this browser, and nowhere else yet. Nobody else can see it."}
    </p>
  );
}
