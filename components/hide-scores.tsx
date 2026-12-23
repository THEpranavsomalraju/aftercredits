"use client";

import { createContext, Suspense, use, useEffect, useRef, useState, type ReactNode } from "react";

// With no provider above (the join page, tests), scores are not hidden.
const HideScoresContext = createContext<Promise<boolean>>(Promise.resolve(false));

/**
 * Tells every score below it whether the person chose "Hide scores until I ask".
 *
 * The choice lives in a cookie, which the server only knows per request, so it
 * arrives as a promise. The pages themselves stay prerendered: only the small
 * parts that read the choice wait for it.
 */
export function HideScoresProvider({ hideScores, children }: { hideScores: Promise<boolean>; children: ReactNode }) {
  return <HideScoresContext value={hideScores}>{children}</HideScoresContext>;
}

/** True when scores should stay covered. Waits for the choice, so use it inside a Suspense boundary. */
export function useHideScores(): boolean {
  return use(use(HideScoresContext));
}

type CoveredScoreProps = {
  /** The film the score belongs to, read out so a list of these buttons can be told apart by ear. */
  filmTitle: string;
  /** "line" sits in a line of small text. "block" fills the tall space of a film page's large score. */
  size?: "line" | "block";
  /** What the button uncovers, read out with the film's title. "the Everyone score" unless said. */
  what?: string;
  /** The score itself. It is only drawn when the person has not hidden scores, or has asked to see this one. */
  children: ReactNode;
};

// Both buttons reach a little past their own edges, so a thumb has 44px to land on.
const showButtonClass = {
  line:
    "relative inline-block cursor-pointer text-soft underline decoration-soft/50 underline-offset-4 " +
    "transition-colors duration-150 ease-out hover:text-ink after:absolute after:-inset-x-2 after:-inset-y-3.5",
  block:
    "relative inline-flex h-full cursor-pointer items-center rounded-button px-4 text-sm font-semibold text-soft " +
    "inset-ring inset-ring-line transition-colors duration-150 ease-out hover:text-ink " +
    "after:absolute after:inset-x-0 after:-inset-y-1",
};

/**
 * A score that respects "Hide scores until I ask".
 *
 * When hiding is on, a quiet "Show score" button stands in for the score, and
 * pressing it shows this one score until the page is loaded again. Until the
 * choice is known there is an empty space, never the number.
 */
export function CoveredScore({ filmTitle, size = "line", what, children }: CoveredScoreProps) {
  return (
    // The space keeps the line's height while the choice loads.
    <Suspense fallback={<span aria-hidden="true">&nbsp;</span>}>
      <Cover filmTitle={filmTitle} size={size} what={what}>
        {children}
      </Cover>
    </Suspense>
  );
}

function Cover({ filmTitle, size = "line", what = "the Everyone score", children }: CoveredScoreProps) {
  const hidden = useHideScores();
  const [asked, setAsked] = useState(false);
  const score = useRef<HTMLSpanElement>(null);

  // The button is gone once pressed, so keyboard focus moves to the score that replaced it.
  useEffect(() => {
    if (asked) score.current?.focus();
  }, [asked]);

  if (!hidden) return children;

  if (asked) {
    return (
      <span ref={score} tabIndex={-1}>
        {children}
      </span>
    );
  }

  return (
    <button
      type="button"
      aria-label={`Show ${what} for ${filmTitle}`}
      onClick={() => setAsked(true)}
      className={showButtonClass[size]}
    >
      Show score
    </button>
  );
}
