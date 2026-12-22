import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";

// The shell around every signed-in page: the header on top, and on phones the
// link bar at the bottom. The join page sits outside this folder, so it has neither.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      {/* The links read the page address, which is only known per request. */}
      <Suspense fallback={<div className="h-[68px]" />}>
        <AppHeader />
      </Suspense>
      {/* The bottom padding keeps content clear of the phone link bar. */}
      <div className="flex flex-1 flex-col max-sm:pb-[84px]">{children}</div>
    </>
  );
}
