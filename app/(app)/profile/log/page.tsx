import type { Metadata } from "next";
import { Suspense } from "react";
import { BackToProfile } from "@/components/profile-parts";
import { YourLog } from "@/components/your-log";
import { getLogSurroundings } from "@/lib/logs/source";

export const metadata: Metadata = { title: "Your log" };

// The whole log, beside the profile's side column. `?year=2025` narrows it to the films watched in one year.
export default function ProfileLogPage() {
  return (
    <>
      <BackToProfile />
      {/* The year is read from the address, which is only known per request. */}
      <Suspense fallback={<LogLoading />}>
        <WholeLog />
      </Suspense>
    </>
  );
}

async function WholeLog() {
  return <YourLog around={await getLogSurroundings()} />;
}

function LogLoading() {
  return (
    <div aria-busy="true" aria-label="Loading your log" className="mt-3">
      <div className="h-9 w-32 rounded-button bg-raised" />
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="mt-2.5 h-[60px] rounded-button bg-raised" />
      ))}
    </div>
  );
}
