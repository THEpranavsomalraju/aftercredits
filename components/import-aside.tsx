"use client";

import { useState } from "react";
import { UnmatchedFilm } from "@/components/import-unmatched";
import { entriesOfAside, type AsideFilm } from "@/lib/import/trail";
import { useImport } from "@/lib/import/use-import";
import { stillToFind } from "@/lib/import/words";

/** Where a film that was set aside will go, when it is not one the person logged. */
function whereFrom(film: AsideFilm): string | undefined {
  if (film.logged) return undefined;
  if (film.wanted) return "Saved for later";
  return film.lists.length === 1 ? "In a list" : "In your lists";
}

/** The rating to show beside a film that was set aside: the newest one the file had for it. */
function ratingOf(film: AsideFilm): number | null {
  return entriesOfAside(film).find((entry) => entry.rating !== undefined)?.rating ?? null;
}

/**
 * The films an earlier import could not find, kept aside. Each can be found by hand,
 * which puts it where it was waiting to go, or dismissed. Draws nothing when none are waiting.
 */
export function ImportAside() {
  const { aside, ready, find, dismiss } = useImport();
  // What the last press did, for people who cannot see the row leave.
  const [done, setDone] = useState("");

  if (!ready || (aside.length === 0 && done === "")) return null;

  return (
    <section aria-labelledby="import-aside" className="mt-10">
      {aside.length > 0 && (
        <>
          <h2 id="import-aside" className="text-xl leading-tight font-semibold tabular-nums">
            {stillToFind(aside.length)}
          </h2>
          <p className="mt-1 max-w-[60ch] text-soft">
            These were in a file you chose, and we could not find them. Find each one yourself, or dismiss it.
          </p>
          <ul className="mt-3 border-t border-line">
            {aside.map((film) => (
              <UnmatchedFilm
                key={film.id}
                film={{ title: film.title, year: film.year, rating: ratingOf(film) }}
                from={whereFrom(film)}
                fix={undefined}
                skipLabel="Dismiss"
                onFix={(fix) => {
                  if (fix === undefined) return;
                  if (fix === "skipped") {
                    dismiss(film.id);
                    setDone(`Dismissed ${film.title}.`);
                  } else {
                    find(film.id, fix);
                    setDone(`Found ${fix.title}. It is where it belongs now.`);
                  }
                }}
              />
            ))}
          </ul>
        </>
      )}
      {aside.length === 0 && (
        <h2 id="import-aside" className="sr-only">
          Films still to find
        </h2>
      )}
      <p role="status" className="mt-3 text-sm text-soft empty:hidden">
        {done}
      </p>
    </section>
  );
}
