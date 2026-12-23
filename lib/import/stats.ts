import type { ParsedExport } from "@/lib/letterboxd/parse";
import { canPublish } from "@/lib/reviews";
import { diaryByFilm, entriesOf, viewingsOf } from "./model";

// What an export says about a person's watching, worked out from the export alone.
// Nothing here asks TMDB or anyone else, so it can be shown the moment the file is read.

/** How many of the export's films came out in one decade. */
export type DecadeCount = {
  /** The decade's first year: 1990 for the 1990s. */
  decade: number;
  count: number;
};

export type ImportStats = {
  films: number;
  /** Films the person rated. */
  ratings: number;
  /** Pieces of writing: one for each viewing the person wrote about. */
  reviews: number;
  /** Reviews long enough to be published here. See canPublish. */
  publishableReviews: number;
  /** The mean of the ratings, or null when nothing is rated. */
  averageRating: number | null;
  /** The first and last year the person recorded watching something, or null when the export has no watch dates. */
  watchedYears: { first: number; last: number } | null;
  /** Every decade from the oldest film's to the newest film's, oldest first, with empty decades in between kept. */
  decades: DecadeCount[];
  /** Films with no year in the export. They are in no decade. */
  filmsWithoutYear: number;
};

export function importStats(parsed: Pick<ParsedExport, "films" | "diary">): ImportStats {
  const { films, diary } = parsed;
  const ratings = films.flatMap((film) => (film.rating === null ? [] : [film.rating]));
  // Counted the way they are kept: one for each log that has writing, so a film reviewed twice counts twice.
  const viewings = diaryByFilm(diary);
  const reviews = films.flatMap((film) =>
    entriesOf(film, viewingsOf(viewings, film))
      .entries.map((entry) => entry.text)
      .filter((text) => text.trim() !== ""),
  );
  // Watch dates are "YYYY-MM-DD", so the first four characters are the year.
  const years = diary.map((entry) => Number(entry.watchedOn.slice(0, 4)));

  return {
    films: films.length,
    ratings: ratings.length,
    reviews: reviews.length,
    publishableReviews: reviews.filter(canPublish).length,
    averageRating: ratings.length === 0 ? null : ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length,
    watchedYears: years.length === 0 ? null : { first: Math.min(...years), last: Math.max(...years) },
    decades: countByDecade(films.map((film) => film.year)),
    filmsWithoutYear: films.filter((film) => film.year === null).length,
  };
}

/** The decade a year falls in: 1994 gives 1990. */
export function decadeOf(year: number): number {
  return Math.floor(year / 10) * 10;
}

/** Counts release years by decade. Years that are null are left out. */
export function countByDecade(years: (number | null)[]): DecadeCount[] {
  const counts = new Map<number, number>();
  for (const year of years) {
    if (year === null) continue;
    const decade = decadeOf(year);
    counts.set(decade, (counts.get(decade) ?? 0) + 1);
  }
  if (counts.size === 0) return [];

  const first = Math.min(...counts.keys());
  const last = Math.max(...counts.keys());
  const decades: DecadeCount[] = [];
  for (let decade = first; decade <= last; decade += 10) {
    decades.push({ decade, count: counts.get(decade) ?? 0 });
  }
  return decades;
}
