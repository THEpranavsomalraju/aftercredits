"use client";

import type { ReactNode } from "react";
import { callsOf } from "@/lib/calls/model";
import { useRecord } from "@/lib/calls/use-record";
import { TASTE_SCORE_SHOWN } from "@/lib/config";
import { useSavedFilms } from "@/lib/saved/use-saved";

// Two sections of the profile have nothing to press while they are empty: films get onto Want to watch from a
// film's own page, and the record fills as films are logged. Each is left out until it has something, so a new
// person's profile is not a column of headings. The sections that stay are the ones a thing is started from.

/** Want to watch, once a film is on it. It also shows when the list could not be read, because the section says so. */
export function WhenWantToWatchHasFilms({ children }: { children: ReactNode }) {
  const { films, ready, failed } = useSavedFilms();
  return failed || (ready && films.length > 0) ? children : null;
}

/**
 * On the record, once it has something to show. "Nothing to show" is the section's own test
 * (OnTheRecord in components/on-the-record.tsx): without the site's guesses, only the person's calls count.
 */
export function WhenOnTheRecordHasEntries({ children }: { children: ReactNode }) {
  const { entries, ready } = useRecord();
  const count = TASTE_SCORE_SHOWN ? entries.length : callsOf(entries).calls.length;
  return ready && count > 0 ? children : null;
}
