"use client";

import { useMemo, type ReactNode } from "react";
import { notForMeLast } from "@/lib/films/detail";
import { useWritersNotForMe } from "@/lib/responses/use-responses";

type HomeReviewsProps = {
  /** The reviews as the feed ordered them: who wrote each, and the review already drawn. */
  entries: { id: string; author: string; preview: ReactNode }[];
};

/**
 * The reviews on the home page, in the order the feed gave them, with the writers this reader
 * pressed "Not for me" on moved to the end. That choice lives in the browser, so the server cannot do it.
 */
export function HomeReviews({ entries }: HomeReviewsProps) {
  const notForMe = useWritersNotForMe();
  const ordered = useMemo(() => notForMeLast(entries, (entry) => entry.author, notForMe), [entries, notForMe]);

  return ordered.map((entry) => <div key={entry.id}>{entry.preview}</div>);
}
