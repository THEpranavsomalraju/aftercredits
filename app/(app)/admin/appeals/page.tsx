import type { Metadata } from "next";
import Link from "next/link";
import type { Route } from "next";
import { Suspense } from "react";
import { AppealRuling } from "@/components/appeal-ruling";
import { ReviewCheckFound } from "@/components/review-check-found";
import { requireAdmin } from "@/lib/admin/session";
import { databaseConfigured } from "@/lib/db";
import { formatFullDate } from "@/lib/format";
import { openAppeals } from "@/lib/reviews/check/appeals";
import { reviewsAddress } from "@/lib/reviews/wire";

export const metadata: Metadata = { title: "Appeals" };

// The admins' screen for appeals (#44): each text its writer says is a review, for a person to decide.
// To anyone who is not an admin this address has nothing at it: proxy.ts turns them away first, and
// requireAdmin() below is the check that counts.
export default function AppealsPage() {
  return (
    <Suspense fallback={null}>
      <Appeals />
    </Suspense>
  );
}

async function Appeals() {
  await requireAdmin();
  const { appeals, more } = databaseConfigured() ? await openAppeals() : { appeals: [], more: false };

  return (
    <main className="mx-auto w-full max-w-[760px] flex-1 px-4 pt-9 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Appeals</h1>
      {appeals.length === 0 ? (
        <p className="mt-4 text-soft">No open appeals</p>
      ) : (
        <ul className="mt-7">
          {appeals.map((appeal) => (
            <li key={appeal.logId} className="border-t border-line py-7">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {appeal.film.id ? (
                  <Link href={reviewsAddress(`/films/${appeal.film.id}`, "thoughts") as Route} className="font-semibold underline-offset-4 hover:underline">
                    {appeal.film.title}
                  </Link>
                ) : (
                  <span className="font-semibold">{appeal.film.title}</span>
                )}
                <span className="text-sm text-soft tabular-nums">
                  {[appeal.film.year, appeal.writer.username && `@${appeal.writer.username}`, `asked ${formatFullDate(appeal.askedAt.slice(0, 10))}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </p>
              {/* The words are text and nothing else. Line breaks the writer typed are kept. */}
              <p className="mt-3 max-w-[65ch] font-read text-[17px] leading-[1.6] whitespace-pre-line [overflow-wrap:anywhere]">{appeal.text}</p>
              <ReviewCheckFound found={appeal.found} className="mt-5" />
              <AppealRuling logId={appeal.logId} />
            </li>
          ))}
        </ul>
      )}
      {more && <p className="mt-2 border-t border-line pt-5 text-sm text-soft">More are waiting. They show once these are decided.</p>}
    </main>
  );
}
