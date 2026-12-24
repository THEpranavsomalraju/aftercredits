import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { quietLink } from "@/components/profile-parts";
import { requireAdmin } from "@/lib/admin/session";
import { ADMIN_FEEDBACK_PAGE_SIZE } from "@/lib/config";
import { databaseConfigured } from "@/lib/db";
import { feedbackPage } from "@/lib/feedback/saved";
import { FEEDBACK_KIND_LABELS } from "@/lib/feedback/wire";
import { formatFullDate } from "@/lib/format";

export const metadata: Metadata = { title: "Feedback" };

/** The page number in the address: a whole number from 1, small enough to count rows with. Anything else is the first page. */
const pageNumberSchema = z.coerce
  .number()
  .int()
  .min(1)
  .refine((page) => Number.isSafeInteger(page * ADMIN_FEEDBACK_PAGE_SIZE))
  .catch(1);

// The admins' screen for what people sent with "Report a problem" (#283), the newest first.
// To anyone who is not an admin this address has nothing at it: proxy.ts turns them away first, and
// requireAdmin() below is the check that counts.
export default function FeedbackPage({ searchParams }: PageProps<"/admin/feedback">) {
  return (
    <Suspense fallback={null}>
      <Feedback searchParams={searchParams} />
    </Suspense>
  );
}

async function Feedback({ searchParams }: Pick<PageProps<"/admin/feedback">, "searchParams">) {
  await requireAdmin();
  const page = pageNumberSchema.parse((await searchParams).page);
  const { messages, more } = databaseConfigured() ? await feedbackPage(page) : { messages: [], more: false };
  const pageAt = (number: number) => (number === 1 ? "/admin/feedback" : `/admin/feedback?page=${number}`) as Route;

  return (
    <main className="mx-auto w-full max-w-[760px] flex-1 px-4 pt-9 pb-16">
      <h1 className="text-4xl leading-tight font-bold tracking-tight">Feedback</h1>
      {messages.length === 0 ? (
        <p className="mt-4 text-soft">{page === 1 ? "Nothing sent yet" : "Nothing older"}</p>
      ) : (
        <ul className="mt-7">
          {messages.map((one) => (
            <li key={one.id} className="border-t border-line py-6">
              <p className="flex flex-col gap-x-3 sm:flex-row sm:flex-wrap sm:items-baseline">
                <span className="font-semibold">{one.username ? `@${one.username}` : "No username"}</span>
                <span className="text-sm text-soft tabular-nums">
                  {[one.kind && FEEDBACK_KIND_LABELS[one.kind], formatFullDate(one.createdAt.slice(0, 10))].filter(Boolean).join(" · ")}
                </span>
              </p>
              {/* The words are text and nothing else. Line breaks the sender typed are kept. */}
              <p className="mt-2.5 max-w-[65ch] whitespace-pre-line [overflow-wrap:anywhere]">{one.message}</p>
              {/* Always an address on this site: the server takes nothing that does not start with one "/". */}
              <p className="mt-2.5 text-sm">
                <Link href={one.page as Route} prefetch={false} className="text-soft underline decoration-line underline-offset-4 [overflow-wrap:anywhere] hover:text-ink">
                  {one.page}
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}
      {(page > 1 || more) && (
        <nav aria-label="Pages" className="flex gap-x-6 border-t border-line pt-5">
          {page > 1 && (
            <Link href={pageAt(page - 1)} className={quietLink}>
              Newer
            </Link>
          )}
          {more && (
            <Link href={pageAt(page + 1)} className={quietLink}>
              Older
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
