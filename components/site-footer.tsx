import Image from "next/image";
import Link from "next/link";
import { ReportAProblem } from "@/components/report-a-problem";
import { APP_NAME } from "@/lib/config";
import { supabaseConfigured } from "@/lib/supabase/env";

const link = "tap-room rounded-xs underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink hover:decoration-ink";

/**
 * The credit TMDB's terms ask for: their logo next to their sentence. The logo is their own file (public/tmdb.svg).
 * It is in the footer of every page, so it is there wherever a poster or a film's details are.
 */
export function TmdbCredit() {
  return (
    <p className="flex max-w-[52ch] flex-wrap items-center gap-x-3 gap-y-2">
      <Image src="/tmdb.svg" alt="TMDB" width={77} height={10} className="shrink-0" />
      <span>Film details and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
    </p>
  );
}

/**
 * The foot of every page: the three pages about the site, and the TMDB credit. `narrow` is for a page that is one
 * column of text, where the footer keeps to that column.
 *
 * It reads nothing about who is asking, so the pages for signed-out visitors (app/visitor) can draw it too.
 * `reportAProblem` adds "Report a problem" to the links. Only the signed-in shell (app/(app)/layout.tsx) asks for
 * it, because a message needs a sender. It is left out on a copy of the site with no sign-in.
 */
export function SiteFooter({ narrow = false, reportAProblem = false }: { narrow?: boolean; reportAProblem?: boolean }) {
  return (
    <footer className={`mx-auto mt-auto w-full px-4 ${narrow ? "max-w-[60ch]" : "max-w-[1120px]"}`}>
      <div className={`flex flex-col gap-4 border-t border-line pt-5 pb-8 text-sm text-soft ${narrow ? "" : "md:flex-row md:items-start md:justify-between md:gap-10"}`}>
        <nav aria-label={`About ${APP_NAME}`}>
          <ul className="flex flex-wrap gap-x-5 gap-y-3">
            <li>
              <Link href="/promises" className={link}>
                What you can count on
              </Link>
            </li>
            <li>
              <Link href="/privacy" className={link}>
                Privacy
              </Link>
            </li>
            <li>
              <Link href="/terms" className={link}>
                Terms
              </Link>
            </li>
            {reportAProblem && supabaseConfigured && (
              <li>
                <ReportAProblem className={link} />
              </li>
            )}
          </ul>
        </nav>
        <TmdbCredit />
      </div>
    </footer>
  );
}
