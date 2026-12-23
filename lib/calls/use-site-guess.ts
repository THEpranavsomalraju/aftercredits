"use client";

import { useEffect, useMemo, useState } from "react";
import { filmKeyOf, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { findUsualRatings } from "./actions";
import { ratedFilms, siteGuess, type RatedLogFilm, type SiteGuess, type UsualRating } from "./guess";
import type { FoundUsual } from "./usual";

// The server's answers, kept while the page is open, so going from film to film asks once.
const asked = new Map<string, Promise<FoundUsual[] | null>>();

/** The usual ratings of these films, asked of the server once. A request that fails gives null, and is asked again next time. */
function usualRatingsOf(films: RatedLogFilm[]): Promise<FoundUsual[] | null> {
  if (films.length === 0) return Promise.resolve([]);
  const key = films.map(({ film }) => filmKeyOf(film)).join(" ");
  const before = asked.get(key);
  if (before) return before;

  const answer = findUsualRatings(films.map(({ film }) => film)).catch(() => null);
  asked.set(key, answer);
  void answer.then((found) => {
    if (found === null) asked.delete(key);
  });
  return answer;
}

/**
 * The site's guess for one film, from the person's logs.
 *
 * Undefined while it is being worked out: the logs are not read yet, or the server has not
 * answered. Null when the server could not be asked, so there is no guess to state.
 *
 * `usual` is the film's own usual rating. `logs` are the person's logs or the stand-in ones, and null until they are read.
 */
export function useSiteGuess(film: FilmRef, usual: UsualRating | null, logs: MyLog[] | null): SiteGuess | null | undefined {
  const rated = useMemo(() => (logs ? ratedFilms(logs, film) : null), [logs, film]);
  // A film with no usual rating gets no guess whatever the person has rated, so nothing is asked.
  const toAsk = usual ? rated : null;
  const [answer, setAnswer] = useState<{ about: RatedLogFilm[]; found: FoundUsual[] | null } | null>(null);

  useEffect(() => {
    if (!toAsk) return;
    let stale = false;
    void usualRatingsOf(toAsk).then((found) => {
      if (!stale) setAnswer({ about: toAsk, found });
    });
    return () => {
      stale = true;
    };
  }, [toAsk]);

  if (!rated) return undefined;
  if (!usual) return siteGuess({ usual, rated: [] });
  if (answer?.about !== rated) return undefined;
  if (answer.found === null) return null;

  const usualOf = new Map(answer.found.map((one) => [one.key, one.usual]));
  return siteGuess({
    usual,
    rated: rated.flatMap(({ film: ratedFilm, rating }) => {
      const usualRating = usualOf.get(filmKeyOf(ratedFilm));
      return usualRating === undefined ? [] : [{ rating, usual: usualRating }];
    }),
  });
}
