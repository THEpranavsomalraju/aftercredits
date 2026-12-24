import { ReportAProblem } from "@/components/report-a-problem";
import { supabaseConfigured } from "@/lib/supabase/env";

/**
 * The foot of every signed-in page: the way to report a problem. Nothing on a copy of the site with no sign-in,
 * where there is nobody for a message to be from.
 */
export function AppFooter() {
  if (!supabaseConfigured) return null;
  return (
    // At the bottom of the screen on a page shorter than it, and under the page on a longer one.
    <footer className="mx-auto mt-auto w-full max-w-[1120px] px-4">
      <div className="flex min-h-16 items-center border-t border-line text-sm">
        <ReportAProblem />
      </div>
    </footer>
  );
}
