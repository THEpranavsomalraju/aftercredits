"use client";

import { saidLines, type SaidTotals } from "@/lib/appreciations/model";
import { useAppreciations } from "@/lib/appreciations/use-appreciations";
import { APPRECIATIONS } from "@/lib/config";

/**
 * The two things a reader can say about someone else's review, as plain text they turn on and
 * off. They see only their own choices: there is no count. Nothing is drawn on their own review.
 */
export function Appreciations({ review, className = "" }: { review: { id: string; author: string }; className?: string }) {
  const { said, ready, allowed, toggle } = useAppreciations(review);
  if (!allowed) return null;

  return (
    <span role="group" aria-label={`What you’d say about the review by ${review.author}`} className={`flex flex-wrap gap-x-[18px] ${className}`}>
      {APPRECIATIONS.map(({ id, label }) => {
        const on = ready && said.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            // The name starts with the words on the button, then says whose review it is.
            aria-label={`${label}: review by ${review.author}`}
            onClick={() => toggle(id)}
            // The weight is the same on or off, so the row does not shift.
            className={`min-h-11 cursor-pointer text-left text-sm underline-offset-4 transition-colors duration-150 ease-out hover:text-ink motion-reduce:transition-none ${
              on ? "text-ink underline decoration-ink" : "text-soft"
            }`}
          >
            {label}
          </button>
        );
      })}
    </span>
  );
}

/** What readers said about a review, for its writer alone. Nothing is drawn when nobody said anything. */
export function WhatReadersSaid({ totals, className = "" }: { totals: SaidTotals | undefined; className?: string }) {
  const lines = totals ? saidLines(totals) : [];
  if (lines.length === 0) return null;

  return (
    <ul aria-label="What readers said" className={`text-sm text-soft tabular-nums ${className}`}>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
