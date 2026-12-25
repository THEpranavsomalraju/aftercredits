import {
  FEATURE_MAX_DIRECTORS,
  HOME_CAROUSEL_SIZE,
  HOME_MOST_WATCHED_MIN_PEOPLE,
  PERSONAL_ALONE_RATING,
  PERSONAL_COUNTRY_DEFAULT,
  PERSONAL_COUNTRY_MIN_FILMS,
  PERSONAL_COUNTRY_MIN_SHARE,
  PERSONAL_EVIDENCE_MIN_FILMS,
  PERSONAL_FEATURE_MIN_MINUTES,
  PERSONAL_LAYER_MIN_FILMS,
  PERSONAL_LIKED_MIN_RATING,
  PERSONAL_ROW_SIZE,
  PERSONAL_YEARS_LANGUAGES,
  PERSONAL_YEARS_MIN_SHARE,
  PERSONAL_YEARS_SPAN,
} from "@/lib/config";
import type { CrewMember } from "@/lib/films/crew";
import type { PoolBill } from "@/lib/films/programme-pools";
import type { ListedFilm } from "@/lib/films/types";
import { oneLeftReason, ratedReason, seedsNamed, type Seed, type YearsSpan } from "./reasons";
import { seenKey } from "./seen-rows";

// A person's own home page (#345): which layers their log can make, and what each one holds on a given day.
// Where the films come from is in lib/home/personal-source.ts, and the line beside each layer in lib/home/reasons.ts.
//
// EVERYTHING HERE IS A PLAIN FUNCTION OF THE LOG AND THE DAY. Nothing is random and nothing reads a clock, so a
// page drawn twice on one day from one log is the same page, and it can be kept for the day.
//
// The rules, each in one place below:
// - A film the person has logged is never put forward, and a film is in one layer only (layOutLayers).
// - A person's layer needs evidence (hasEvidence): one film they rated low is never a reason for anything.
// - The layers keep their order (LAYER_ORDER). What a layer holds turns over with the day (turnedTo, rowOfDay).
// - No reason is given twice (#356, layOutLayers): a film of the log, or a person, that one layer's line names
//   is not named by a layer under it, and no line is on the page twice.
// - Where two choices are equal, the order is stated and fixed, so a tie never flips between two visits.

/** One film of a person's log, as far as their home page reads it. Nothing they wrote, and nothing about how they watched it. */
export type LoggedFilm = {
  /** The film's one name (seenKey in lib/home/seen-rows.ts, filmKeyOf in lib/logs/mine.ts). */
  key: string;
  tmdbId: number | null;
  title: string;
  year: number | null;
  /** The one rating they have of it (countedRating in lib/logs/saved.ts). Null when they finished no rated viewing. */
  rating: number | null;
  /** True when they finished at least one viewing. */
  finished: boolean;
  /** The language it was made in, as our database names it: "French". "" when it is not known. */
  language: string;
  /** The countries that made it, by the names our database keeps, in the order TMDB lists them. None when it is not known. */
  countries: string[];
  /** True when our database files it under Animation (ANIMATION_GENRE in lib/tmdb/lists.ts). False when it does not, or knows no genre for it. */
  animated: boolean;
  directors: CrewMember[];
  /** Its directors of photography. */
  shotBy: CrewMember[];
};

/** A film of the log that a layer is drawn from, with the film's one name (LoggedFilm.key), by which the page knows a film it has named. */
export type LogSeed = Seed & { key: string };

/** A director or a cinematographer with the films of theirs the person liked, the highest rated first. */
export type PersonWithEvidence = CrewMember & { seeds: LogSeed[] };

/** True for a film the person finished and rated PERSONAL_LIKED_MIN_RATING or more. */
function liked(film: LoggedFilm): film is LoggedFilm & { rating: number } {
  return film.finished && film.rating !== null && film.rating >= PERSONAL_LIKED_MIN_RATING;
}

/**
 * THE EVIDENCE RULE. The ratings are of films a layer would be drawn from. Enough is PERSONAL_EVIDENCE_MIN_FILMS
 * of them, or a single one at PERSONAL_ALONE_RATING.
 */
export function hasEvidence(ratings: number[]): boolean {
  return ratings.length >= PERSONAL_EVIDENCE_MIN_FILMS || ratings.some((rating) => rating >= PERSONAL_ALONE_RATING);
}

const byName = (a: CrewMember, b: CrewMember) => a.name.localeCompare(b.name, "en") || a.id - b.id;
const bySeed = (a: Seed, b: Seed) => b.rating - a.rating || a.title.localeCompare(b.title, "en");

/** A film's directors, or none for a film with more than FEATURE_MAX_DIRECTORS: an anthology is nobody's film. */
function directorsOf(film: LoggedFilm): CrewMember[] {
  return film.directors.length <= FEATURE_MAX_DIRECTORS ? film.directors : [];
}

/**
 * The directors, or the cinematographers, a person's log gives evidence for (hasEvidence), from the films they
 * liked. In order: the most liked films first, then the higher ratings added up, then the name from A to Z,
 * then TMDB's id. Each has their films the highest rated first, and of two rated the same the title from A to Z.
 */
export function peopleWithEvidence(log: LoggedFilm[], role: "directors" | "shotBy"): PersonWithEvidence[] {
  const people = new Map<number, PersonWithEvidence>();
  for (const film of log) {
    if (!liked(film)) continue;
    for (const person of role === "directors" ? directorsOf(film) : film.shotBy) {
      const known = people.get(person.id) ?? { ...person, seeds: [] };
      known.seeds.push({ key: film.key, title: film.title, rating: film.rating });
      people.set(person.id, known);
    }
  }
  const total = (person: PersonWithEvidence) => person.seeds.reduce((sum, seed) => sum + seed.rating, 0);
  return [...people.values()]
    .filter((person) => hasEvidence(person.seeds.map((seed) => seed.rating)))
    .map((person) => ({ ...person, seeds: [...person.seeds].sort(bySeed) }))
    .sort((a, b) => b.seeds.length - a.seeds.length || total(b) - total(a) || byName(a, b));
}

/**
 * The directors worth checking for "One left": those the person has logged PERSONAL_EVIDENCE_MIN_FILMS films of,
 * at any rating, or one at PERSONAL_ALONE_RATING. The most films logged first, then the name from A to Z, then
 * TMDB's id. Whether one film is really all that is left is only known once TMDB names their features (oneLeftOf).
 */
export function directorsLogged(log: LoggedFilm[]): CrewMember[] {
  const people = new Map<number, CrewMember & { films: number; alone: boolean }>();
  for (const film of log) {
    for (const person of directorsOf(film)) {
      const known = people.get(person.id) ?? { ...person, films: 0, alone: false };
      known.films++;
      known.alone ||= film.finished && film.rating !== null && film.rating >= PERSONAL_ALONE_RATING;
      people.set(person.id, known);
    }
  }
  return [...people.values()]
    .filter((person) => person.films >= PERSONAL_EVIDENCE_MIN_FILMS || person.alone)
    .sort((a, b) => b.films - a.films || byName(a, b))
    .map(({ id, name }) => ({ id, name }));
}

/** The one feature of a director a person has not logged, with what their log says of the others. */
export type OneLeft<Film> = { film: Film; logged: number; features: number; alone?: LogSeed };

/**
 * The one feature left, when a person has logged all but one of a director's features, and null otherwise.
 * `features` is every feature the director made. With one feature logged it has to be rated
 * PERSONAL_ALONE_RATING, and with more any rating will do: the reason is that they have nearly finished.
 */
export function oneLeftOf<Film extends { tmdbId: number }>(features: Film[], log: LoggedFilm[]): OneLeft<Film> | null {
  const mine = new Map(log.flatMap((film) => (film.tmdbId === null ? [] : [[film.tmdbId, film] as const])));
  const left = features.filter((film) => !mine.has(film.tmdbId));
  const logged = features.flatMap((film) => mine.get(film.tmdbId) ?? []);
  if (left.length !== 1 || logged.length === 0) return null;
  if (logged.length >= PERSONAL_EVIDENCE_MIN_FILMS) return { film: left[0], logged: logged.length, features: features.length };
  const [only] = logged;
  if (!only.finished || only.rating === null || only.rating < PERSONAL_ALONE_RATING) return null;
  return { film: left[0], logged: 1, features: features.length, alone: { key: only.key, title: only.title, rating: only.rating } };
}

/** A double bill a person has seen one half of: which film of the two they logged, its one name in their log, and the rating they gave it. */
export type HalfSeenBill = { bill: PoolBill; seen: 0 | 1; key: string; rating: number };

/**
 * The double bills, in the order they are written in, of which a person has logged exactly one film and liked
 * it (PERSONAL_LIKED_MIN_RATING or more). A bill whose seen half they rated low, or did not rate, is not here.
 */
export function halfSeenBills(log: LoggedFilm[], bills: readonly PoolBill[]): HalfSeenBill[] {
  const mine = new Map(log.flatMap((film) => (film.tmdbId === null ? [] : [[film.tmdbId, film] as const])));
  return bills.flatMap((bill): HalfSeenBill[] => {
    const [first, second] = bill.films.map((film) => mine.get(film.id));
    if ((first === undefined) === (second === undefined)) return [];
    const seen = first ?? second;
    return seen && liked(seen) ? [{ bill, seen: first ? 0 : 1, key: seen.key, rating: seen.rating }] : [];
  });
}

/** The films a person finished that have a year: what "your films" counts, and what "You on film" counts. */
function counted(log: LoggedFilm[]): (LoggedFilm & { year: number })[] {
  return log.filter((film): film is LoggedFilm & { year: number } => film.finished && film.year !== null);
}

/**
 * The years a person watches most: the run of at most PERSONAL_YEARS_SPAN years in a row that holds the most of
 * their films, cut back to its first and last year with a film in it. Of two runs with as many films, the
 * shorter, and of two as short, the later. Null when the best run has fewer than PERSONAL_EVIDENCE_MIN_FILMS
 * films, or holds a smaller share of the person's films than PERSONAL_YEARS_MIN_SHARE.
 */
export function yearsWatchedMost(log: LoggedFilm[]): YearsSpan | null {
  const films = counted(log);
  const perYear = new Map<number, number>();
  for (const film of films) perYear.set(film.year, (perYear.get(film.year) ?? 0) + 1);

  let best: YearsSpan | null = null;
  // A run that starts on a year with no film in it only ever ties with one that starts on its first film.
  for (const from of [...perYear.keys()].sort((a, b) => a - b)) {
    let count = 0;
    let to = from;
    for (let year = from; year < from + PERSONAL_YEARS_SPAN; year++) {
      const inYear = perYear.get(year) ?? 0;
      if (inYear > 0) to = year;
      count += inYear;
    }
    const shorter = best !== null && to - from < best.to - best.from;
    const asShort = best !== null && to - from === best.to - best.from;
    if (best === null || count > best.films || (count === best.films && (shorter || asShort))) best = { from, to, films: count, of: films.length };
  }
  if (!best || best.films < PERSONAL_EVIDENCE_MIN_FILMS) return null;
  // The share is a fraction, so it is compared with a hair of room: a third of nine is three, whatever the arithmetic says.
  return best.films / best.of >= PERSONAL_YEARS_MIN_SHARE - Number.EPSILON ? best : null;
}

/**
 * The languages a person's films of a run of years are in, by name, at most PERSONAL_YEARS_LANGUAGES: the one
 * with the most films first, then the one whose best film they rated highest, then A to Z. A film whose
 * language our database does not know counts for none.
 */
export function languagesOfYears(log: LoggedFilm[], years: { from: number; to: number }): string[] {
  const found = new Map<string, { films: number; best: number }>();
  for (const film of counted(log)) {
    if (film.language === "" || film.year < years.from || film.year > years.to) continue;
    const known = found.get(film.language) ?? { films: 0, best: 0 };
    found.set(film.language, { films: known.films + 1, best: Math.max(known.best, film.rating ?? 0) });
  }
  return [...found.entries()]
    .sort(([a, x], [b, y]) => y.films - x.films || y.best - x.best || a.localeCompare(b))
    .slice(0, PERSONAL_YEARS_LANGUAGES)
    .map(([language]) => language);
}

/**
 * THE COUNTRY A FILM COUNTS FOR, by the names our database keeps: the first country listed, so a film made by
 * several supports one. Null for a film with no country known, and for a film PERSONAL_COUNTRY_DEFAULT had any
 * hand in, wherever it is listed: such a film counts for the default, which never gets a layer.
 */
export function countryOf(countries: readonly string[]): string | null {
  return countries.length === 0 || defaultMade(countries) ? null : countries[0];
}

/** True for a film PERSONAL_COUNTRY_DEFAULT had a hand in, alone or with others. */
export function defaultMade(countries: readonly string[]): boolean {
  return countries.some((country) => PERSONAL_COUNTRY_DEFAULT.includes(country));
}

/** The country a person's log leans to, by the name our database keeps: how many of their films count for it, and how many films they have. */
export type CountryLean = { name: string; films: number; of: number };

/**
 * The country a person's log leans to: the one the most of their films count for (countryOf), which is never
 * PERSONAL_COUNTRY_DEFAULT. Of two with as many films, the one whose best film they rated higher, and then A to
 * Z. Null when it has fewer than PERSONAL_COUNTRY_MIN_FILMS films, or a smaller share of the person's films than
 * PERSONAL_COUNTRY_MIN_SHARE. "Their films" are the ones the years count: finished, and with a year.
 */
export function countryLeanedTo(log: LoggedFilm[]): CountryLean | null {
  const films = counted(log);
  const found = new Map<string, { films: number; best: number }>();
  for (const film of films) {
    const country = countryOf(film.countries);
    if (country === null) continue;
    const known = found.get(country) ?? { films: 0, best: 0 };
    found.set(country, { films: known.films + 1, best: Math.max(known.best, film.rating ?? 0) });
  }
  const [first] = [...found.entries()].sort(([a, x], [b, y]) => y.films - x.films || y.best - x.best || a.localeCompare(b, "en"));
  if (!first || first[1].films < PERSONAL_COUNTRY_MIN_FILMS) return null;
  // The same hair of room as the years: a fifth of fifteen is three.
  return first[1].films / films.length >= PERSONAL_COUNTRY_MIN_SHARE - Number.EPSILON ? { name: first[0], films: first[1].films, of: films.length } : null;
}

/** The person's films, as the page counts them, that count for one country (countryOf). */
export function filmsOfCountry(log: LoggedFilm[], name: string): LoggedFilm[] {
  return counted(log).filter((film) => countryOf(film.countries) === name);
}

/** The person's films, as the page counts them, from a run of years. */
export function filmsOfYears(log: LoggedFilm[], years: { from: number; to: number }): LoggedFilm[] {
  return counted(log).filter((film) => film.year >= years.from && film.year <= years.to);
}

/**
 * HOW MANY ANIMATED FILMS A ROW MAY HOLD (#356): the share of the person's own films from that country, or
 * those years, that are animated, of a row of `size`, rounded up. None of theirs animated is none in the row,
 * one of their three is three of seven, and all of theirs is the whole row. None for no films at all.
 */
export function animatedAtMost(own: readonly Pick<LoggedFilm, "animated">[], size: number = PERSONAL_ROW_SIZE): number {
  const animated = own.filter((film) => film.animated).length;
  return own.length === 0 ? 0 : Math.ceil((size * animated) / own.length);
}

/** The films of a row that are animated, by key (seenKey), and how many of them one day's row may hold (animatedAtMost). */
export type AnimationHeld = { films: ReadonlySet<string>; atMost: number };

/**
 * The films a row shows on one day: `size` of them, from where the day before stopped and going round, as
 * shelfOfDay turns a row, and a list no longer than a row whole. With `held`, an animated film is passed over
 * once the row has as many as it may hold, and the next film that is not animated takes its place, so the row
 * is short only when there are too few of those. `keyOf` gives a film's key.
 */
export function rowOfDay<Film>(films: readonly Film[], day: number, size: number, held?: AnimationHeld, keyOf?: (film: Film) => string): Film[] {
  const start = films.length <= size ? 0 : (day * size) % films.length;
  const row: Film[] = [];
  let animated = 0;
  for (let at = 0; at < films.length && row.length < size; at++) {
    const film = films[(start + at) % films.length];
    if (held && keyOf && held.films.has(keyOf(film))) {
      if (animated >= held.atMost) continue;
      animated++;
    }
    row.push(film);
  }
  return row;
}

/**
 * The films a row turns over through, from a list that comes best first: at most `size`, with no more animated
 * films than `rows` rows may hold between them, so that animated films never push the others out of the pool.
 */
export function pooled<Film extends { animated?: boolean }>(films: readonly Film[], size: number, atMost: number, rows: number = Math.ceil(size / PERSONAL_ROW_SIZE)): Film[] {
  let animated = 0;
  return films.filter((film) => !film.animated || animated++ < atMost * rows).slice(0, size);
}

/** The genres TMDB files a concert film under, both at once. */
const CONCERT_GENRES = ["Music", "Documentary"];

/** True for a film of a concert, which the rows of a country's films and of the years leave out: TMDB's best rated lists start with them. */
export function isConcertFilm(genres: readonly string[]): boolean {
  return CONCERT_GENRES.every((genre) => genres.includes(genre));
}

/** Several lists as one, each giving its next film in turn, a film once, and no more than `size` of them. */
export function inTurn<Film extends { tmdbId: number }>(lists: readonly (readonly Film[])[], size: number): Film[] {
  const taken = new Set<number>();
  const out: Film[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let at = 0; at < longest && out.length < size; at++) {
    for (const list of lists) {
      const film = list[at];
      if (!film || taken.has(film.tmdbId) || out.length >= size) continue;
      taken.add(film.tmdbId);
      out.push(film);
    }
  }
  return out;
}

/**
 * True for a film "More from" and "Shot by" may put forward: not adult, at least PERSONAL_FEATURE_MIN_MINUTES
 * long, and by no more than FEATURE_MAX_DIRECTORS directors, so a film of parts by several people is out. With a
 * director's id, that person is one of its directors. A film whose running time is not known is not one.
 */
export function standsAlone(film: { adult: boolean; runtime: number; directors: readonly CrewMember[] }, directorId: number | null): boolean {
  if (film.adult || film.runtime < PERSONAL_FEATURE_MIN_MINUTES || film.directors.length > FEATURE_MAX_DIRECTORS) return false;
  return directorId === null || film.directors.some((director) => director.id === directorId);
}

/** The year of the oldest film in a person's log, finished or not, so "nothing you’ve logged is older" is true. Null for a log with no years. */
export function earliestYear(log: LoggedFilm[]): number | null {
  const years = log.flatMap((film) => film.year ?? []);
  return years.length > 0 ? Math.min(...years) : null;
}

/**
 * A list with the day's choice first and the rest after it, going round: day 0 starts at the first, day 1 at
 * the second. Whoever is tried first changes with the day, and nobody is skipped.
 */
export function turnedTo<Item>(items: readonly Item[], day: number): Item[] {
  if (items.length === 0) return [];
  const start = ((day % items.length) + items.length) % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

/** The layers in the page's order. It never changes: only what each one holds does. */
export const LAYER_ORDER = ["want", "director", "shot-by", "bill", "years", "country", "one-left", "older"] as const;
export type LayerKind = (typeof LAYER_ORDER)[number];

/**
 * What a layer says it is drawn from: the line beside it ("" for a double bill, which shows the rating under
 * the film instead), and what that line names. A name is the key of a film of the log (LoggedFilm.key) or a
 * person (personName).
 */
export type Reason = { why: string; names: string[] };

/**
 * A layer's reason, given what the layers above it on the page have used: the names and lines of reasonsUsed.
 * Null when the layer could only name a film or a person that a layer above it named.
 */
export type ReasonFor = (used: ReadonlySet<string>) => Reason | null;

/** A person as a reason names them. A director who also shot the film is one person, whichever job the layer is for. */
export const personName = (person: Pick<CrewMember, "id">) => `person:${person.id}`;
const lineSaid = (why: string) => `line:${why}`;

/** The reason of a layer whose line counts and names no film and no person: Want to watch, the years, a country, older than the log. */
export function counting(why: string): ReasonFor {
  return () => ({ why, names: [] });
}

/**
 * The reason of "More from" and "Shot by": the person, and the films of theirs the line names (ratedReason).
 * The line names films no layer above named, and counts the others. None when the person is named above, or
 * every film they could be named for is.
 */
export function ratedBy(person: PersonWithEvidence): ReasonFor {
  return (used) => {
    const free = person.seeds.filter((seed) => !used.has(seed.key));
    if (free.length === 0 || used.has(personName(person))) return null;
    return { why: ratedReason(person.seeds, free), names: [personName(person), ...seedsNamed(person.seeds, free).map((seed) => seed.key)] };
  };
}

/** The reason of a half-seen double bill: the half the person rated. None when a layer above named that film. */
export function halfSeen(half: Pick<HalfSeenBill, "key">): ReasonFor {
  return (used) => (used.has(half.key) ? null : { why: "", names: [half.key] });
}

/** The reason of "One left": the director, and the one film they are named for when there is only one. None when either is named above. */
export function nearlyAll(director: CrewMember, left: Pick<OneLeft<unknown>, "logged" | "features" | "alone">): ReasonFor {
  return (used) => {
    if (used.has(personName(director)) || (left.alone && used.has(left.alone.key))) return null;
    return { why: oneLeftReason(left), names: [personName(director), ...(left.alone ? [left.alone.key] : [])] };
  };
}

/** What the layers of a page have used between them: every name and every line. A layer under them is given this (ReasonFor). */
export function reasonsUsed(layers: readonly Reason[]): Set<string> {
  return new Set(layers.flatMap((layer) => [...layer.names, ...(layer.why === "" ? [] : [lineSaid(layer.why)])]));
}

/**
 * A layer that could be on the page. `films` are the films it would put forward, every one it could, in the
 * order they would be shown from. A row shows a day's worth of them. A double bill puts forward its unseen
 * half and "One left" its one film, and each is all or nothing.
 */
export type LayerToFill<Kind extends LayerKind = LayerKind> = {
  kind: Kind;
  films: ListedFilm[];
  /** True for a row put in order of year once the day's films are chosen. Want to watch keeps the order it was saved in. */
  byYear?: boolean;
  /** What it says it is drawn from, once it is known what the layers above it said. */
  reason: ReasonFor;
  /** Which of its films are animated, and how many of them a day's row may hold. Left out for a row that may hold any number. */
  animation?: AnimationHeld;
};

/** A layer as the page shows it: with the films of the day, and the reason it gives in place of how to make one. */
export type LaidOut<Layer> = Layer extends unknown ? Omit<Layer, "reason" | "animation"> & Reason : never;

const ROWS: ReadonlySet<LayerKind> = new Set(["want", "director", "shot-by", "years", "country", "older"]);

/**
 * The layers as the page shows them on one day.
 *
 * - They come in LAYER_ORDER, whatever order they were given in.
 * - Of several of one kind (two directors, say) the first that can be shown is, and the rest are not.
 * - A film the person has logged is in no layer. A film is on the page once, in the first layer that has it:
 *   `taken` holds the films something higher up the page already shows.
 * - A row shows PERSONAL_ROW_SIZE films, the day's turn of what it has (rowOfDay), and a row left with fewer
 *   than PERSONAL_LAYER_MIN_FILMS is left out. Nothing is added to fill it. A row holds no more animated films
 *   than its `animation` allows (rowOfDay), and one left short by that is left out as any thin row is.
 * - NO REASON TWICE. Each layer is asked for its reason with what the layers above it used (reasonsUsed). One
 *   that can only name a film or a person named above, or whose line is on the page already, is passed over
 *   for the next of its kind, and when there is none the layer is left out. The layer higher up always keeps
 *   its reason: the page is read from the top.
 *
 * `logged` and `taken` hold film keys (seenKey).
 */
export function layOutLayers<Layer extends LayerToFill>(layers: Layer[], logged: ReadonlySet<string>, taken: Iterable<string>, day: number): LaidOut<Layer>[] {
  const onPage = new Set(taken);
  const laidOut: LaidOut<Layer>[] = [];

  for (const kind of LAYER_ORDER) {
    for (const layer of layers) {
      if (layer.kind !== kind) continue;
      const inLayer = new Set<string>();
      const free = layer.films.filter((film) => {
        const key = seenKey(film);
        if (logged.has(key) || onPage.has(key) || inLayer.has(key)) return false;
        inLayer.add(key);
        return true;
      });
      const row = ROWS.has(kind);
      const todays = row ? rowOfDay(free, day, PERSONAL_ROW_SIZE, layer.animation, seenKey) : free;
      if (todays.length < (row ? PERSONAL_LAYER_MIN_FILMS : Math.max(layer.films.length, 1))) continue;

      const used = reasonsUsed(laidOut);
      const { reason: reasonFor, ...rest } = layer;
      // Which films are animated is for this function only, and is not handed to the page.
      delete rest.animation;
      const reason = reasonFor(used);
      if (!reason || (reason.why !== "" && used.has(lineSaid(reason.why)))) continue;

      const films = layer.byYear ? [...todays].sort((a, b) => a.year - b.year) : todays;
      for (const film of films) onPage.add(seenKey(film));
      laidOut.push({ ...rest, films, why: reason.why, names: reason.names } as unknown as LaidOut<Layer>);
      break;
    }
  }
  return laidOut;
}

/** One film among the most watched, as the database counted it. */
export type WatchedByPeople<Film> = { film: Film; people: number };

/**
 * The carousel of the films most watched on the site, or null while there are too few logs for one: it takes
 * HOME_CAROUSEL_SIZE films each watched by HOME_MOST_WATCHED_MIN_PEOPLE people or more. `counted` comes most
 * people first. Until then the page shows the list kept by hand.
 */
export function mostWatched<Film>(counted: WatchedByPeople<Film>[]): WatchedByPeople<Film>[] | null {
  const enough = counted.filter((one) => one.people >= HOME_MOST_WATCHED_MIN_PEOPLE).slice(0, HOME_CAROUSEL_SIZE);
  return enough.length >= HOME_CAROUSEL_SIZE ? enough : null;
}
