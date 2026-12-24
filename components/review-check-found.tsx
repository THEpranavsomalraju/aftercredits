import type { AdminReviewAppeal } from "@/lib/reviews/check/wire";

/** The three things the review check looks for in a text (#44), by the names the admins read. */
const QUESTIONS = [
  { id: "film", label: "Refers to the film" },
  { id: "reaction", label: "Says what they thought or felt" },
  { id: "specific", label: "Points to something in it" },
] as const;

/**
 * What the check found for each of its three questions, for an admin who decides an appeal: the writer's own
 * words where it found some, and "Not found" where it did not. The words are drawn as text, never as HTML. The
 * writer is not shown this: see components/my-review-check.tsx.
 */
export function ReviewCheckFound({ found, className = "" }: { found: AdminReviewAppeal["found"]; className?: string }) {
  return (
    <dl className={`grid items-baseline gap-x-5 gap-y-2 text-sm min-[520px]:grid-cols-[13.5rem_minmax(0,1fr)] ${className}`}>
      {QUESTIONS.map((question) => {
        const quote = found[question.id];
        return (
          <div key={question.id} className="contents">
            <dt className="text-soft max-[519px]:mt-1.5 max-[519px]:first:mt-0">{question.label}</dt>
            <dd className={quote === null ? "text-soft" : "font-read text-[15px] leading-[1.45] [overflow-wrap:anywhere]"}>
              {quote === null ? "Not found" : `“${quote}”`}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
