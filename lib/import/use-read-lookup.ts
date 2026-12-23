"use client";

import { useEffect, useMemo, useState } from "react";
import { IMPORT_TITLE_MAX_CHARS, TASTE_READ_WAIT_MS } from "@/lib/config";
import { filmsToLookUp, readKey, type FoundFilm, type ReadFilm } from "./taste";
import { lookUpReadFilms } from "./taste-actions";

/** What was found, by readKey. A film that is not in it was not found. */
export type Found = ReadonlyMap<string, FoundFilm>;

const NOTHING_FOUND: Found = new Map();

/** Asks the server for the films, and gives what it found. Anything that goes wrong finds nothing. */
async function lookUp(films: ReadFilm[]): Promise<Found> {
  const found = new Map<string, FoundFilm>();
  try {
    const result = await lookUpReadFilms(films.map((film) => ({ title: film.title.slice(0, IMPORT_TITLE_MAX_CHARS), year: film.year })));
    if (!result.ok) return found;
    films.forEach((film, index) => {
      const match = result.films[index];
      if (match) found.set(readKey(film), match);
    });
  } catch {
    // The connection dropped. The read is shown without its posters.
  }
  return found;
}

/**
 * Looks up the few films the taste read needs, once per file. Null while the answer is on
 * its way. After TASTE_READ_WAIT_MS it stops waiting and answers that nothing was found, so
 * a slow lookup never holds the page back, and a late answer is ignored.
 */
export function useReadLookup(films: ReadFilm[]): Found | null {
  // A title that is only spaces cannot be searched for, and would have the server refuse the whole request.
  const wanted = useMemo(() => filmsToLookUp(films).filter((film) => film.title.trim() !== ""), [films]);
  const [answer, setAnswer] = useState<{ wanted: ReadFilm[]; found: Found } | null>(null);

  useEffect(() => {
    if (wanted.length === 0) return;
    let waiting = true;
    const settle = (found: Found) => {
      if (waiting) setAnswer({ wanted, found });
      waiting = false;
    };
    const timer = setTimeout(() => settle(NOTHING_FOUND), TASTE_READ_WAIT_MS);
    void lookUp(wanted).then(settle);
    return () => {
      waiting = false;
      clearTimeout(timer);
    };
  }, [wanted]);

  if (wanted.length === 0) return NOTHING_FOUND;
  return answer?.wanted === wanted ? answer.found : null;
}
