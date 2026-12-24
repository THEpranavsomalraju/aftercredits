import {
  CARD_FAR_CAPTION_MIN_YEARS,
  CARD_FILL_POSTERS_PER_VIEW,
  CARD_FRONT_FINDINGS,
  CARD_LOW_CAPTION_MAX_RATING,
  CARD_MIN_FILMS,
  CARD_SWATCHES,
  RATING_MAX,
} from "@/lib/config";
import { formatCount } from "@/lib/format";
import { GREY, lit, nearestInDrawer, passOf, SILVER } from "./colour";
import type { LoggedFilm } from "./films";
import { byBest, findingsOf, type Finding } from "./findings";
import { capital, longDate, shortDate, stars, times } from "./words";

// "You on film": one card printed from a person's whole log. This file turns their films into everything the
// card shows. It is a plain function of the log: the same log always gives the same card. It reads no clock
// and rolls no dice, and it never says anything the films do not show.

/** One film as a line on the strip. */
export type CardFilm = {
  title: string;
  year: number;
  rating: number | null;
  views: number;
  /** The line's colour: the poster's, silver for black and white, grey when the poster has no colour or is unread. */
  colour: string;
  /** Which pass the line is printed in when the card is first drawn: 0 silver, 1 warm, 2 green, 3 cool. */
  pass: 0 | 1 | 2 | 3;
  /**
   * Where the film's poster is on TMDB's image server, for the first-time reveal: "/abc.jpg". Only the highest
   * rated CARD_FILL_POSTERS_PER_VIEW films of a card carry one, and no film of the saved picture's card does.
   */
  poster?: string;
};

/** A film that may be named above the strip, by its place in `films`, with the words that name it. */
export type CaptionOffer = { film: number; text: string };

export type Card = {
  /** "Ines on film". */
  name: string;
  /** "A print struck from 1,240 films." */
  made: string;
  /** Every film, in order of release. */
  films: CardFilm[];
  /** The colours that come up most, as the squares by the name. */
  swatches: string[];
  /** The sentences on the front. The first one leads. */
  front: string[];
  /** The rows on the back: every finding with its proof. */
  report: Pick<Finding, "fact" | "proof" | "chart">[];
  /**
   * The films that may be named above the strip. Each rule offers its films best first, and the layout takes one
   * film a rule, in this order, until it has enough (lib/card/layout.ts).
   */
  captions: CaptionOffer[][];
  /** The small fields at the foot of the front: "Logged" and "Printed". */
  fields: { name: string; value: string }[];
  /** The line under the heading on the back: who, and between which days. */
  about: string;
  /** How many films print grey because their poster has not been read yet. */
  unread: number;
};

/** Who the card is of, and nothing more: the name they chose to show. Null when they have not chosen one. */
export type CardPerson = { displayName: string | null };

/**
 * The card for these films, or null when there are fewer than CARD_MIN_FILMS.
 * The films come from filmsFromLogs (lib/card/films.ts), which is where a private log is left out of the picture.
 * With `posters`, the highest rated films also say where their poster is, for the reveal before the card.
 */
export function buildCard(logged: LoggedFilm[], person: CardPerson, posters = false): Card | null {
  if (logged.length < CARD_MIN_FILMS) return null;

  // Oldest film first. Films of one year go by when they were first watched, then by title, so the order is always the same.
  const inOrder = [...logged].sort(
    (a, b) => a.year - b.year || (a.firstWatched ?? "").localeCompare(b.firstWatched ?? "") || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  );
  const films = inOrder.map(toLine);
  if (posters) {
    const best = inOrder.map((film, index) => ({ film, index })).filter(({ film }) => film.posterPath !== null);
    best.sort((a, b) => byBest(a.film, b.film));
    for (const { film, index } of best.slice(0, CARD_FILL_POSTERS_PER_VIEW)) films[index].poster = film.posterPath ?? undefined;
  }
  const findings = findingsOf(inOrder);

  const days = inOrder.flatMap((film) => (film.firstWatched && film.lastWatched ? [film.firstWatched, film.lastWatched] : [])).sort();
  const [from, to] = [days[0], days[days.length - 1]];
  const who = person.displayName?.trim() || null;
  const firstName = who?.split(/\s+/)[0];
  const span = !from ? null : from === to ? `logged ${longDate(from)}` : `logged ${longDate(from)} to ${longDate(to)}`;
  const changed = inOrder.map((film) => film.changedAt).sort().pop() ?? "";

  return {
    name: `${firstName || "You"} on film`,
    made: `A print struck from ${formatCount(films.length)} films.`,
    films,
    swatches: swatchesOf(films),
    front: findings.slice(0, CARD_FRONT_FINDINGS).map((finding) => finding.front),
    report: findings.map(({ fact, proof, chart }) => ({ fact, proof, ...(chart && { chart }) })),
    captions: captionRules(inOrder),
    fields: [
      ...(from ? [{ name: "Logged", value: from.slice(0, 4) === to.slice(0, 4) ? from.slice(0, 4) : `${from.slice(0, 4)} to ${to.slice(0, 4)}` }] : []),
      // A new print is made when the log changes, so the day it was printed is the day the log last changed.
      ...(changed ? [{ name: "Printed", value: shortDate(changed) }] : []),
    ],
    about: who && span ? `${who}, ${span}.` : who ? `${who}.` : span ? `${capital(span)}.` : "",
    unread: inOrder.filter((film) => film.poster === null && film.blackAndWhite !== true).length,
  };
}

function toLine(film: LoggedFilm): CardFilm {
  const { title, year, rating, views } = film;
  if (film.blackAndWhite) return { title, year, rating, views, colour: SILVER, pass: 0 };
  if (film.poster === null || film.poster === "none") return { title, year, rating, views, colour: GREY, pass: 0 };
  const colour = lit(film.poster);
  return { title, year, rating, views, colour, pass: passOf(colour) };
}

/** The colours that come up most among the lines that have one of their own. */
function swatchesOf(films: CardFilm[]): string[] {
  const counts = new Map<string, number>();
  for (const film of films) {
    if (film.pass === 0) continue;
    const ink = nearestInDrawer(film.colour);
    counts.set(ink, (counts.get(ink) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, CARD_SWATCHES)
    .map(([ink]) => ink);
}

/**
 * Which films may be named above the strip. One film a rule, in this order, and none chosen by hand.
 * Each caption says the thing its rule found.
 */
function captionRules(films: LoggedFilm[]): CaptionOffer[][] {
  const place = new Map(films.map((film, index) => [film, index]));
  const rated = (film: LoggedFilm) => `${film.title}, ${stars(film.rating ?? 0)}`;
  // A rule offers a few films, so the layout can fall back to the next when the first cannot be seated.
  const offer = (list: LoggedFilm[], text: (film: LoggedFilm) => string): CaptionOffer[] =>
    list.slice(0, 4).map((film) => ({ film: place.get(film) ?? 0, text: text(film) }));

  const withRating = films.filter((film) => film.rating !== null);
  const lowest = withRating
    .filter((film) => (film.rating ?? RATING_MAX) <= CARD_LOW_CAPTION_MAX_RATING)
    .sort((a, b) => (a.rating ?? 0) - (b.rating ?? 0) || (b.lastWatched ?? "").localeCompare(a.lastWatched ?? "") || byBest(a, b));
  const again = films.filter((film) => film.views > 1).sort((a, b) => b.views - a.views || byBest(a, b));
  const middle = films[Math.floor(films.length / 2)].year;
  const far = films
    .filter((film) => Math.abs(film.year - middle) >= CARD_FAR_CAPTION_MIN_YEARS)
    .sort((a, b) => Math.abs(b.year - middle) - Math.abs(a.year - middle) || byBest(a, b));

  return [
    offer([...withRating].sort(byBest), rated), // the highest rated
    offer(lowest, rated), // the lowest rated, when it is clearly low
    offer(again, (film) => `${film.title}, seen ${times(film.views)}`), // the most seen
    offer(far, (film) => `${film.title}, ${film.year}`), // the furthest from their usual years
  ];
}
