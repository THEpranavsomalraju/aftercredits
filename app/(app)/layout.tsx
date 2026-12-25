import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { buttonClass } from "@/components/button";
import { HideScoresProvider } from "@/components/hide-scores";
import { KeepRecord } from "@/components/keep-record";
import { SiteFooter } from "@/components/site-footer";
import { WelcomeGate } from "@/components/welcome-gate";
import { readHideScores } from "@/lib/preferences/source";

// The shell around every signed-in page: the header on top, and on phones the
// link bar at the bottom, and under every page the footer. The join page sits outside this folder, so it has neither.
export default function AppLayout({ children }: LayoutProps<"/">) {
  // Not awaited, so the pages stay prerendered. Each score waits for the answer on its own.
  const hideScores = readHideScores();

  return (
    <HideScoresProvider hideScores={hideScores}>
      {/* The first Tab stop on every page. It sits above the screen until the keyboard reaches it. */}
      <a href="#content" className={`${buttonClass("white")} absolute top-3 left-4 z-20 -translate-y-[200%] focus:translate-y-0`}>
        Skip to content
      </a>
      {/* The links read the page address, which is only known per request. */}
      <Suspense fallback={<div className="h-[68px]" />}>
        <AppHeader />
      </Suspense>
      <Suspense>
        <WelcomeGate />
      </Suspense>
      {/* The bottom padding keeps content clear of the phone link bar, which is taller on a phone with a home bar. */}
      <div id="content" tabIndex={-1} className="flex flex-1 flex-col max-sm:pb-[calc(84px+env(safe-area-inset-bottom,0px))]">
        {children}
        {/* Only signed-in people reach these pages, so the footer here has "Report a problem" among its links. */}
        <SiteFooter reportAProblem />
      </div>
      <KeepRecord />
    </HideScoresProvider>
  );
}
