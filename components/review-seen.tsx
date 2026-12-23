import type { ShownReview } from "@/lib/films/types";
import { formatFullDate } from "@/lib/format";
import { seenLine, type WatchDetails } from "@/lib/logs/log";

type Seen = WatchDetails & Pick<ShownReview, "rewatch" | "didNotFinish"> & { watchedOn?: string };

/**
 * The quiet line beside a review: the day it was watched, and how, when the writer said.
 * It never says who with (see seenLine in lib/logs/log.ts). Nothing is drawn when there is neither.
 */
export function ReviewSeen({ review, className = "" }: { review: Seen; className?: string }) {
  const seen = seenLine(review);
  if (!review.watchedOn && !seen) return null;

  return (
    <p className={`flex flex-wrap gap-x-3 text-sm wrap-anywhere text-soft ${className}`}>
      {review.watchedOn && (
        <time dateTime={review.watchedOn} className="tabular-nums">
          {formatFullDate(review.watchedOn)}
        </time>
      )}
      {/* What the writer typed is drawn as text. */}
      {seen && <span>{seen}</span>}
    </p>
  );
}
