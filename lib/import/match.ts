import { IMPORT_YEAR_TOLERANCE } from "@/lib/config";
import { normalise } from "@/lib/films/match";

// Deciding which TMDB film an export's film is. The export has no TMDB id, only a
// title and a year, so this compares those. Everything here is a plain function:
// the search itself is passed in, which keeps TMDB out of the tests.

/** A film as the export names it. */
export type FilmToMatch = {
  title: string;
  /** Null when the export has no year for the film. */
  year: number | null;
};

/** One film TMDB offered for a search. */
export type TmdbCandidate = {
  tmdbId: number;
  title: string;
  /** The title in the film's own language. "" when TMDB sends none. */
  originalTitle: string;
  /** Null when TMDB has no release date. */
  year: number | null;
  /** The full address of the poster image, when there is one. */
  poster?: string;
  /** TMDB's public rating, out of ten as TMDB sends it. Always with `voteCount`. */
  voteAverage?: number;
  /** How many votes `voteAverage` is the average of. */
  voteCount?: number;
};

/** The TMDB film an export's film was matched to. This is what the browser gets back. */
export type MatchedFilm = Pick<TmdbCandidate, "tmdbId" | "title" | "poster"> & { year?: number };

const LEADING_ARTICLE = /^(the|a|an) (?=.)/;

/** A title in the form two titles are compared in: normalised, and without a leading "the", "a" or "an". */
export function titleKey(title: string): string {
  return normalise(title).replace(LEADING_ARTICLE, "");
}

/** True when two titles are the same once case, accents, punctuation and a leading article are set aside. */
export function sameTitle(a: string, b: string): boolean {
  const key = titleKey(a);
  return key !== "" && key === titleKey(b);
}

/**
 * The candidate that is the wanted film, or null when none is.
 *
 * The title must be the same as the candidate's title or its original title. The year
 * must be within IMPORT_YEAR_TOLERANCE, because the export and TMDB often disagree by one
 * (a festival year against a release year). The closest year wins, and of two equally
 * close the one TMDB listed first, which is the better known film.
 *
 * A wanted film with no year takes the first candidate with the same title.
 */
export function pickMatch(wanted: FilmToMatch, candidates: TmdbCandidate[]): TmdbCandidate | null {
  const sameTitles = candidates.filter(
    (candidate) => sameTitle(wanted.title, candidate.title) || sameTitle(wanted.title, candidate.originalTitle),
  );
  if (wanted.year === null) return sameTitles[0] ?? null;

  let best: TmdbCandidate | null = null;
  let bestGap = Infinity;
  for (const candidate of sameTitles) {
    if (candidate.year === null) continue;
    const gap = Math.abs(candidate.year - wanted.year);
    if (gap <= IMPORT_YEAR_TOLERANCE && gap < bestGap) {
      best = candidate;
      bestGap = gap;
    }
  }
  return best;
}

/** A candidate as the browser keeps it. */
export function toMatchedFilm(candidate: TmdbCandidate): MatchedFilm {
  return {
    tmdbId: candidate.tmdbId,
    title: candidate.title,
    // Left out, not set to undefined, so the film reads the same before and after it is kept.
    ...(candidate.year !== null && { year: candidate.year }),
    ...(candidate.poster && { poster: candidate.poster }),
  };
}

/**
 * Asks for films by title, and by year when one is given. Null means the search
 * itself failed, which is not the same as finding nothing.
 */
export type FilmSearch = (title: string, year: number | null) => Promise<TmdbCandidate[] | null>;

export type MatchOutcome =
  | { status: "matched"; film: MatchedFilm }
  /** TMDB answered, and has no film with this title and year. */
  | { status: "unmatched" }
  /** TMDB could not be asked, so we do not know. */
  | { status: "failed" };

/** The same as MatchOutcome, with everything the search said about the film. */
export type CandidateOutcome = { status: "matched"; candidate: TmdbCandidate } | Exclude<MatchOutcome, { status: "matched" }>;

/**
 * Finds one film. It searches with the year first, which puts the right film at the top
 * even for a common title. When that finds nothing, it searches by title alone, because a
 * year that is off by one can hide the film from the first search.
 */
export async function findCandidate(film: FilmToMatch, search: FilmSearch): Promise<CandidateOutcome> {
  const searches = film.year === null ? [null] : [film.year, null];
  for (const year of searches) {
    const candidates = await search(film.title, year);
    if (candidates === null) return { status: "failed" };
    const match = pickMatch(film, candidates);
    if (match) return { status: "matched", candidate: match };
  }
  return { status: "unmatched" };
}

/** Finds one film the same way, and gives back only what the browser keeps of it. */
export async function findMatch(film: FilmToMatch, search: FilmSearch): Promise<MatchOutcome> {
  const outcome = await findCandidate(film, search);
  return outcome.status === "matched" ? { status: "matched", film: toMatchedFilm(outcome.candidate) } : outcome;
}
