import type { Metadata } from "next";
import Link from "next/link";
import type { Route } from "next";
import { Suspense } from "react";
import { openReports } from "@/lib/admin/saved";
import { requireAdmin } from "@/lib/admin/session";
import type { AdminReport } from "@/lib/admin/wire";
import { databaseConfigured } from "@/lib/db";
import { formatFullDate } from "@/lib/format";
import { personAddress } from "@/lib/people/shown";

export const metadata: Metadata = { title: "Reports" };

// The admins' screen for reports (#36): every open report, oldest first, with who made it, what it is about and
// the reason. It only lists them: removing a review and closing a report are done through the admin routes
// (POST /api/v1/admin/reviews/:id/remove and /api/v1/admin/reports/:id/close) until they have buttons here.
// To anyone who is not an admin this address has nothing at it: proxy.ts turns them away first, and
// requireAdmin() below is the check that counts.
export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <Reports />
    </Suspense>
  );
}

async function Reports() {
  await requireAdmin();
  const { reports, more } = databaseConfigured() ? await openReports() : { reports: [], more: false };

  return (
    <main className="mx-auto w-full max-w-[760px] flex-1 px-4 pt-9 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Reports</h1>
      {reports.length === 0 ? (
        <p className="mt-4 text-soft">No open reports</p>
      ) : (
        <ul className="mt-7">
          {reports.map((report) => (
            <li key={report.id} className="border-t border-line py-7">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-semibold">
                  <About target={report.target} />
                </span>
                <span className="text-sm text-soft tabular-nums">
                  {[report.reporter ? `by ${nameOf(report.reporter)}` : "by a deleted account", formatFullDate(report.createdAt.slice(0, 10))].join(" · ")}
                </span>
              </p>
              {/* The reason is text and nothing else. Line breaks the person typed are kept. */}
              <p className="mt-3 max-w-[65ch] whitespace-pre-line [overflow-wrap:anywhere]">{report.reason}</p>
              <Words target={report.target} />
              <p className="mt-3 text-sm text-soft [overflow-wrap:anywhere]">Report {report.id}</p>
            </li>
          ))}
        </ul>
      )}
      {more && <p className="mt-2 border-t border-line pt-5 text-sm text-soft">More are waiting. They show once these are closed.</p>}
    </main>
  );
}

/** A person as an admin names them: their @username, or their account's id when they have none. */
const nameOf = (person: { id: string; username: string | null }) => (person.username ? `@${person.username}` : person.id);

const linkClass = "underline-offset-4 hover:underline";

/** What a report is about, in a few words, with a link to it when it has a page. */
function About({ target }: { target: AdminReport["target"] }) {
  if (target.type === "person") {
    const username = target.person?.username;
    if (!target.person) return "A person who isn’t here";
    return username ? (
      <Link href={personAddress(username)} className={linkClass}>
        @{username}
      </Link>
    ) : (
      "A person with no username"
    );
  }
  if (!target.review) return "A review that isn’t here";
  const writer = nameOf(target.review.writer);
  // A review that was removed, or that its writer hid, has no page to open.
  if (target.review.removed || target.review.words !== "shown") return `Review by ${writer}`;
  return (
    <Link href={`/reviews/${target.id}` as Route} className={linkClass}>
      Review by {writer}
    </Link>
  );
}

/** The words of a reported review, when an admin may read them, or why there are none. */
function Words({ target }: { target: AdminReport["target"] }) {
  if (target.type !== "review" || !target.review) return null;
  const { words, text, removed } = target.review;
  return (
    <>
      {words === "shown" && text !== null && (
        // The words are text and nothing else.
        <p className="mt-3 max-w-[65ch] border-l border-line pl-4 font-read text-[17px] leading-[1.6] whitespace-pre-line text-soft [overflow-wrap:anywhere]">{text}</p>
      )}
      {(removed || words !== "shown") && (
        <p className="mt-3 text-sm text-soft">{removed ? "Removed" : words === "private" ? "Its writer keeps the words private" : "Its writer cleared the words"}</p>
      )}
    </>
  );
}
