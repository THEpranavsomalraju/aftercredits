import {
  CARD_BW_MIN_FILMS,
  CARD_BW_MIN_SHARE,
  CARD_COUNTRIES_MIN,
  CARD_CREW_MIN_DIRECTORS,
  CARD_CREW_MIN_FILMS,
  CARD_DECADE_MIN_FILMS,
  CARD_DIRECTOR_MIN_FILMS,
  CARD_PROOF_FILMS,
  CARD_PROOF_MAX_CHARS,
  CARD_RATINGS_MIN_RATED,
  RATING_MAX,
  RATING_MIN,
  RATING_STEP,
} from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { LoggedFilm } from "./films";
import { capital, decadeOf, stars, times, word } from "./words";

// What the "You on film" card says about a log. Each finding is one plain fact with its count, and the films
// that prove it. The rules for all of them:
//
// - A finding is only made from what we know of every film it counts. Where we know less, it says of how many.
// - "More than any other" is only said when it is true: a tie makes no finding.
// - Below its minimum (lib/config.ts) a finding is left out. Nothing stands in for it.
// - No finding says why, gives a person a type, or compares them with anyone else.

/** One fact about a log. */
export type Finding = {
  /** The sentence on the front of the card. */
  front: string;
  /** The same fact as a row on the back. */
  fact: string;
  /** Under the row: the films that prove it, or the count it rests on. "" when the row says it all. */
  proof: string;
  /** How many films got each rating, lowest rating first. Only the ratings row has it, and it is drawn as bars. */
  chart?: number[];
};

/** Every finding this log supports, in the order the card gives them. The first is the sentence that leads the front. */
export function findingsOf(films: LoggedFilm[]): Finding[] {
  const made = [
    mostWatchedDirector(films),
    cinematographerAcrossDirectors(films),
    blackAndWhite(films),
    mostWatchedDecade(films),
    seenAgain(films),
    mostCommonWaysWatched(films),
    countries(films),
    ratings(films),
  ];
  return made.filter((finding) => finding !== null);
}

/**
 * HOW THEY WATCH GOES HERE. A later change will keep how a person says they watched each film ("Netflix at
 * home", a named cinema), and this finding will name the ones that come up most, each with its count and its
 * films. It needs those ways on LoggedFilm first (lib/card/films.ts), and a minimum in lib/config.ts.
 * Until then it finds nothing. See docs/LATER.md.
 *
 * NEVER ON ANOTHER PERSON'S CARD. How a film was watched is on the details line, which nobody else is shown, so
 * the rows a visitor's card is printed from (lib/card/visitor.ts) must never carry it.
 */
function mostCommonWaysWatched(films: LoggedFilm[]): Finding | null {
  void films;
  return null;
}

function mostWatchedDirector(films: LoggedFilm[]): Finding | null {
  const [first, second] = tally(films.flatMap((film) => film.directors));
  if (!first || first.count < CARD_DIRECTOR_MIN_FILMS || first.count === second?.count) return null;
  const theirs = films.filter((film) => film.directors.includes(first.name));
  return {
    front: `${capital(word(first.count))} films by ${first.name}, more than by anyone else.`,
    fact: `${first.name}: ${word(first.count)} films, more than anyone else.`,
    proof: proofOf(theirs),
  };
}

/** The cinematographer with the most films here, among those who shot them for more than one director. */
function cinematographerAcrossDirectors(films: LoggedFilm[]): Finding | null {
  for (const { name, count } of tally(films.flatMap((film) => film.cinematographers))) {
    if (count < CARD_CREW_MIN_FILMS) return null;
    const theirs = films.filter((film) => film.cinematographers.includes(name));
    const directors = new Set(theirs.flatMap((film) => film.directors)).size;
    if (directors < CARD_CREW_MIN_DIRECTORS) continue;
    return {
      front: `${name} shot ${word(count)} of them, for ${word(directors)} directors.`,
      fact: `${name}: ${word(count)} films, for ${word(directors)} directors.`,
      proof: proofOf(theirs),
    };
  }
  return null;
}

function blackAndWhite(films: LoggedFilm[]): Finding | null {
  const known = films.filter((film) => film.blackAndWhite !== null);
  const theirs = known.filter((film) => film.blackAndWhite);
  if (theirs.length < CARD_BW_MIN_FILMS || theirs.length / known.length < CARD_BW_MIN_SHARE) return null;
  const share = `${Math.round((100 * theirs.length) / known.length)}% in black and white: ${formatCount(theirs.length)} of ${formatCount(known.length)}.`;
  return {
    // Where we know the colour of only some films, the count is of those, and the row on the back says so.
    front: share,
    fact: share,
    proof: known.length < films.length ? `Counted among the ${formatCount(known.length)} films whose colour is known.` : proofOf(theirs),
  };
}

function mostWatchedDecade(films: LoggedFilm[]): Finding | null {
  const [first, second] = tally(films.map((film) => `${decadeOf(film.year)}s`));
  if (!first || !second || first.count < CARD_DECADE_MIN_FILMS || first.count === second.count) return null;
  return {
    front: `More from the ${first.name} than any other decade: ${formatCount(first.count)}.`,
    fact: `The ${first.name}: ${formatCount(first.count)} films, more than any other decade.`,
    proof: proofOf(films.filter((film) => `${decadeOf(film.year)}s` === first.name)),
  };
}

function seenAgain(films: LoggedFilm[]): Finding | null {
  const again = films.filter((film) => film.views > 1).sort((a, b) => b.views - a.views || byBest(a, b));
  if (again.length === 0) return null;
  const [most, next] = again;
  // One film seen again is simply named. Among several, "Most" is only said of one film.
  const line =
    again.length === 1
      ? `Seen again: ${most.title}, ${times(most.views)}.`
      : `Seen again: ${formatCount(again.length)}.${most.views !== next.views ? ` Most: ${most.title}, ${times(most.views)}.` : ""}`;
  return { front: line, fact: line, proof: again.length === 1 || most.views !== next.views ? "" : proofOf(again) };
}

function countries(films: LoggedFilm[]): Finding | null {
  const counted = tally(films.flatMap((film) => [...new Set(film.countries)]));
  if (counted.length < CARD_COUNTRIES_MIN) return null;
  const [first, second] = counted;
  // A film made by two countries counts once for each.
  const leads = first.count !== second.count;
  const line = `${formatCount(counted.length)} countries.${leads ? ` ${first.name} first, with ${formatCount(first.count)}.` : ""}`;
  return { front: line, fact: line, proof: leads ? proofOf(films.filter((film) => film.countries.includes(first.name))) : "" };
}

function ratings(films: LoggedFilm[]): Finding | null {
  const rated = films.flatMap((film) => film.rating ?? []);
  if (rated.length < CARD_RATINGS_MIN_RATED) return null;
  const steps = Math.round((RATING_MAX - RATING_MIN) / RATING_STEP) + 1;
  const chart = Array.from({ length: steps }, (_, step) => rated.filter((rating) => rating === RATING_MIN + step * RATING_STEP).length);
  const most = Math.max(...chart);
  const alone = chart.filter((count) => count === most).length === 1;
  const line = `Ratings, half a star to five.${alone ? ` Most often ${stars(RATING_MIN + chart.indexOf(most) * RATING_STEP)}.` : ""}`;
  return { front: line, fact: line, proof: "", chart };
}

/** Best first: the highest rating, then the most seen, then the oldest. The title settles what is left, so the order never changes. */
export function byBest(a: LoggedFilm, b: LoggedFilm): number {
  return (b.rating ?? 0) - (a.rating ?? 0) || b.views - a.views || a.year - b.year || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

/** As many of these films' titles as fit on one line of the back, best first. */
function proofOf(films: LoggedFilm[]): string {
  const shown: string[] = [];
  for (const film of [...films].sort(byBest)) {
    if (shown.length < CARD_PROOF_FILMS && [...shown, film.title].join(", ").length <= CARD_PROOF_MAX_CHARS) shown.push(film.title);
  }
  return shown.join(", ");
}

/** How often each name comes up, the most first. Names that come up equally often are in alphabetical order. */
function tally(names: string[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
