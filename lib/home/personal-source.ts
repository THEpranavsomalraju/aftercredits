import "server-only";
import {
  DEFAULT_ACCENT,
  FILMS_DIRECTOR_CHECKED,
  HOME_FRIENDS_SHOWN,
  PERSONAL_BILLS_TRIED,
  PERSONAL_FEATURE_MIN_MINUTES,
  PERSONAL_FILMS_CHECKED,
  PERSONAL_LAYER_MIN_FILMS,
  PERSONAL_ONE_LEFT_TRIED,
  PERSONAL_PEOPLE_TRIED,
  PERSONAL_ROW_SIZE,
  PERSONAL_YEARS_MIN_VOTES,
  PERSONAL_YEARS_POOL,
  SEEN_CANON,
  SEEN_RELATED_MIN_VOTES,
} from "@/lib/config";
import { logDatabaseFailure } from "@/lib/db";
import type { CrewMember } from "@/lib/films/crew";
import { cachedDirected, cachedFilmFacts, cachedMostSeen, cachedShotBy, featuresAmong, getFirstVisitLayers, listed, type BillFilm } from "@/lib/films/layers";
import { utcDate, utcDay } from "@/lib/films/programme";
import { DOUBLE_BILLS } from "@/lib/films/programme-pools";
import { fromTmdb, ourFilmsByTmdbId } from "@/lib/films/search";
import type { ListedFilm } from "@/lib/films/types";
import { filmKeyOf } from "@/lib/logs/mine";
import { latelyFor } from "@/lib/people/lately";
import type { Watch } from "@/lib/people/shown";
import { reviewsByFollowed, reviewsWrittenLately, type ReviewWithFilm } from "@/lib/reviews/saved";
import { listSavedFilms } from "@/lib/saved/database";
import { languageCode, tmdbToken } from "@/lib/tmdb/client";
import { bestRatedPath, type TmdbDatedFilm } from "@/lib/tmdb/lists";
import {
  directorsLogged,
  earliestYear,
  halfSeenBills,
  inTurn,
  languagesOfYears,
  layOutLayers,
  mostWatched,
  oneLeftOf,
  peopleWithEvidence,
  standsAlone,
  turnedTo,
  yearsWatchedMost,
  type HalfSeenBill,
  type LayerToFill,
  type LoggedFilm,
} from "./personal";
import { mostWatchedFilms, readMyLog, savedBillFilms, savedFilmsCreditedTo, savedFilmsOfYears } from "./personal-saved";
import { forTodayHeading, olderReason, oneLeftHeading, oneLeftReason, ratedReason, wantReason, yearsHeading, yearsReason } from "./reasons";
import { seenKey } from "./seen-rows";
import { keptByHand } from "./seen-source";

// A person's own home page (#345): where its films come from. Server only.
//
// - The person's log and Want to watch are read from our database, by the id the sign-in gave (lib/home/personal-saved.ts).
// - What a director made, what a cinematographer shot, the best rated films of a run of years and the details of
//   a film are TMDB's, through the kept answers of lib/films/layers.ts. "use cache" keeps each for a day and
//   shares it between everyone, so a page whose layers were all drawn before asks TMDB nothing. Nothing about a
//   person is ever inside one of those kept answers: they are asked by TMDB's ids alone.
// - When TMDB cannot be asked, or fails, a layer is drawn from the films our own database has, and a layer that
//   cannot be drawn truly is left out. The page never fails because of a layer.
//
// What the first view of a day costs at most: for each of PERSONAL_PEOPLE_TRIED directors, and as many
// cinematographers, one question and PERSONAL_FILMS_CHECKED film lookups, though the people after the first
// who has a row to show are not asked about; one question for each of PERSONAL_YEARS_LANGUAGES languages and
// one more for the years; two for each of PERSONAL_BILLS_TRIED double bills; and for "One left" one question
// and FILMS_DIRECTOR_CHECKED film lookups for each of PERSONAL_ONE_LEFT_TRIED directors.
// The canon's films are the ones "Seen any of these?" already asked about.

/** A row of posters with its heading and the line that says what in the log it is drawn from. */
type RowLayer<Kind extends "want" | "director" | "shot-by" | "years" | "older"> = LayerToFill<Kind> & {
  heading: string;
  why: string;
  /** The director or the cinematographer the row is of, whose films the heading's link opens. */
  person?: CrewMember;
  /** How many films the row was drawn from, so the page can tell whether there are more than it shows. */
  total: number;
};

/** One layer of the page, ready to draw. */
export type PersonalLayer =
  | RowLayer<"want">
  | RowLayer<"director">
  | RowLayer<"shot-by">
  | RowLayer<"years">
  | RowLayer<"older">
  /** `films` holds the half the person has not seen. `pair` is both, in the bill's order, and `seen` says which one they logged. */
  | (LayerToFill<"bill"> & { line: string; pair: [BillFilm, BillFilm]; seen: 0 | 1; rating: number; minutes: number })
  /** `films` holds the one film left. */
  | (LayerToFill<"one-left"> & { heading: string; why: string; person: CrewMember; runtime: number });

/**
 * The layers of one person's page for the day a moment falls on, in the page's order, each with what it shows
 * that day. `taken` holds the keys of the films the page already shows above them. None when their log cannot be read.
 */
export async function getPersonalLayers(userId: string, moment: Date, taken: Iterable<string> = []): Promise<PersonalLayer[]> {
  let log: LoggedFilm[];
  try {
    log = await readMyLog(userId);
  } catch (error) {
    logDatabaseFailure(error);
    return [];
  }

  const day = utcDay(moment);
  const today = utcDate(moment);
  const ours = await ourFilmsByTmdbId();
  const shown = (film: TmdbDatedFilm) => ours.get(film.tmdbId) ?? fromTmdb(film);
  const known = (film: TmdbDatedFilm) => film.posterPath !== null && film.votes >= SEEN_RELATED_MIN_VOTES;
  const logged = new Set(log.map((film) => film.key));
  const loggedIds = new Set(log.flatMap((film) => film.tmdbId ?? []));

  /**
   * The films of a person in one job that stand alone (standsAlone in lib/home/personal.ts) and are not in the
   * log. TMDB's, the best known first: its list of a person's films has neither running times nor directors, so
   * the best known PERSONAL_FILMS_CHECKED are each asked about, and a film that cannot be read is left out
   * rather than guessed at. Our own database's when TMDB cannot be asked.
   */
  const filmsOf = async (person: CrewMember, role: "director" | "cinematography"): Promise<ListedFilm[]> => {
    if (tmdbToken() !== "") {
      try {
        const credited = await (role === "director" ? cachedDirected(person.id, today) : cachedShotBy(person.id, today));
        const checked = credited.filter((film) => known(film) && !loggedIds.has(film.tmdbId)).slice(0, PERSONAL_FILMS_CHECKED);
        const facts = await Promise.all(checked.map((film) => cachedFilmFacts(film.tmdbId).catch(() => null)));
        return checked.filter((_, at) => facts[at] && standsAlone(facts[at], role === "director" ? person.id : null)).map(shown);
      } catch (error) {
        console.warn(`TMDB did not give the films of person ${person.id}. Our own are shown.`, error);
      }
    }
    return savedFilmsCreditedTo(person.id, role);
  };

  // Want to watch is read first: it stands above every other layer, so its films are spoken for.
  const want = await orLeftOut("Want to watch", async (): Promise<PersonalLayer[]> => {
    const saved = (await listSavedFilms(userId)).flatMap((film): ListedFilm[] => {
      if (film.year === undefined || logged.has(filmKeyOf(film))) return [];
      return [{ id: film.filmId, title: film.title, year: film.year, director: "", accent: film.accent ?? DEFAULT_ACCENT, poster: film.poster, tmdbId: film.tmdbId }];
    });
    return [{ kind: "want", heading: "Want to watch", why: wantReason(saved.length), films: saved, total: saved.length }];
  });
  const above = new Set([...taken, ...want.flatMap((layer) => layer.films.map(seenKey))]);

  /**
   * The row of the first of these people who has enough films left to show. They are asked about one after
   * another, so the people after that one cost TMDB nothing.
   */
  const rowOfFirst = async (kind: "director" | "shot-by", people: (CrewMember & { seeds: Parameters<typeof ratedReason>[0] })[]): Promise<PersonalLayer[]> => {
    for (const { seeds, ...person } of people) {
      const films = await orLeftOut(`the films of ${person.name}`, () => filmsOf(person, kind === "director" ? "director" : "cinematography"));
      if (films.filter((film) => !logged.has(seenKey(film)) && !above.has(seenKey(film))).length < PERSONAL_LAYER_MIN_FILMS) continue;
      const heading = kind === "director" ? `More from ${person.name}` : `Shot by ${person.name}`;
      return [{ kind, heading, why: ratedReason(seeds), person, films, total: films.length, byYear: true }];
    }
    return [];
  };

  const candidates = await Promise.all([
    want,
    rowOfFirst("director", turnedTo(peopleWithEvidence(log, "directors").slice(0, PERSONAL_PEOPLE_TRIED), day)),
    rowOfFirst("shot-by", turnedTo(peopleWithEvidence(log, "shotBy").slice(0, PERSONAL_PEOPLE_TRIED), day)),

    ...turnedTo(halfSeenBills(log, DOUBLE_BILLS), day)
      .slice(0, PERSONAL_BILLS_TRIED)
      .map((half) => orLeftOut("a double bill", async () => [await billLayer(half, ours)])),

    orLeftOut("the years watched most", async (): Promise<PersonalLayer[]> => {
      const years = yearsWatchedMost(log);
      if (!years) return [];
      const languages = languagesOfYears(log, years).flatMap((name) => languageCode(name) || []);
      const films = await bestOfYears(years, languages, today, loggedIds, shown);
      return [{ kind: "years", heading: yearsHeading(years), why: yearsReason(years), films, total: films.length, byYear: true }];
    }),

    orLeftOut("one left", async (): Promise<PersonalLayer[]> => {
      if (tmdbToken() === "") return [];
      const checked = await Promise.all(directorsLogged(log).slice(0, PERSONAL_ONE_LEFT_TRIED).map((director) => oneLeftBy(director, log, today, ours).catch(() => null)));
      return turnedTo(checked.flatMap((layer) => layer ?? []), day);
    }),

    orLeftOut("older than the log", async (): Promise<PersonalLayer[]> => {
      const earliest = earliestYear(log);
      if (earliest === null) return [];
      const films = (await keptByHand(SEEN_CANON, ours)).filter((film) => film.year < earliest);
      return [{ kind: "older", heading: "Older than your log", why: olderReason(earliest), films, total: films.length, byYear: true }];
    }),
  ]);

  return layOutLayers(candidates.flat(), logged, taken, day);
}

/**
 * The best rated films of a run of years that are out, have a poster and are not in the log, for the years
 * layer: first from the languages the person's films of those years are in, each language giving its next
 * best film in turn, and from every language when those give less than a row. PERSONAL_YEARS_POOL at most.
 * Our own database's films of those years when TMDB cannot be asked.
 */
async function bestOfYears(
  years: { from: number; to: number },
  languages: readonly string[],
  today: string,
  loggedIds: ReadonlySet<number>,
  shown: (film: TmdbDatedFilm) => ListedFilm,
): Promise<ListedFilm[]> {
  if (tmdbToken() !== "") {
    try {
      const best = async (language?: string) => {
        const films = await cachedMostSeen(bestRatedPath(PERSONAL_YEARS_MIN_VOTES, PERSONAL_FEATURE_MIN_MINUTES, years, language));
        return films.filter((film) => film.posterPath !== null && film.released <= today && !loggedIds.has(film.tmdbId));
      };
      const fitting = inTurn(await Promise.all(languages.map((language) => best(language))), PERSONAL_YEARS_POOL);
      // Too few in their languages for a row, or no language known: the best of the years in any language after them.
      const films = fitting.length >= PERSONAL_ROW_SIZE ? fitting : inTurn([[...fitting, ...(await best())]], PERSONAL_YEARS_POOL);
      return films.map(shown);
    } catch (error) {
      console.warn(`TMDB did not give the films of ${years.from} to ${years.to}. Our own are shown.`, error);
    }
  }
  return savedFilmsOfYears(years.from, years.to);
}

/**
 * A half-seen double bill with what is known of its two films: TMDB's details where it can be asked, and
 * otherwise our database's, and the title and year the bill was written with for a film neither has.
 */
async function billLayer({ bill, seen, rating }: HalfSeenBill, ours: Map<number, ListedFilm>): Promise<PersonalLayer> {
  const ids = bill.films.map((film) => film.id);
  const fromTmdbFacts = tmdbToken() === "" ? null : await Promise.all(ids.map((id) => cachedFilmFacts(id))).catch(() => null);
  const saved = fromTmdbFacts ? null : await savedBillFilms(ids);

  const pair = bill.films.map((film, at): BillFilm => {
    const facts = fromTmdbFacts?.[at];
    if (facts) return { ...(ours.get(film.id) ?? listed(facts)), director: facts.director, runtime: facts.runtime };
    return saved?.get(film.id) ?? { id: `tmdb-${film.id}`, tmdbId: film.id, title: film.title, year: film.year, director: "", accent: DEFAULT_ACCENT, runtime: 0 };
  }) as [BillFilm, BillFilm];
  const [first, second] = pair;
  const minutes = first.runtime > 0 && second.runtime > 0 ? first.runtime + second.runtime : 0;
  return { kind: "bill", line: bill.line, pair, seen, rating, minutes, films: [pair[seen === 0 ? 1 : 0]] };
}

/**
 * "One left" for one director, or null when it is not true of them: TMDB names every film they directed, each
 * is looked up, and the person has logged all but one of the features (oneLeftOf). A director with more films
 * than FILMS_DIRECTOR_CHECKED, or with a film that could not be read, is passed over: the page says "the only
 * one left" only when every film was looked at. Throws when TMDB fails.
 */
async function oneLeftBy(director: CrewMember, log: LoggedFilm[], today: string, ours: Map<number, ListedFilm>): Promise<PersonalLayer | null> {
  const directed = await cachedDirected(director.id, today);
  if (directed.length > FILMS_DIRECTOR_CHECKED) return null;
  const details = await Promise.all(directed.map((film) => cachedFilmFacts(film.tmdbId).catch(() => null)));
  if (details.some((film) => film === null)) return null;

  const left = oneLeftOf(featuresAmong(director.id, details), log);
  if (!left || left.film.posterPath === null) return null;
  return {
    kind: "one-left",
    heading: oneLeftHeading(director.name),
    why: oneLeftReason(left),
    person: director,
    runtime: left.film.runtime,
    films: [ours.get(left.film.tmdbId) ?? listed(left.film)],
  };
}

/** The layers one source gives, or none when it could not be asked. The reason goes to the log, and the page goes on without them. */
async function orLeftOut<Item = PersonalLayer>(what: string, make: () => Promise<Item[]>): Promise<Item[]> {
  try {
    return await make();
  } catch (error) {
    console.warn(`A home page is without ${what} today.`, error);
    return [];
  }
}

/** A film in the carousel, and how many people logged it when the carousel is of the most watched. */
export type CarouselFilm = ListedFilm & { people?: number };

/** The carousel: what stands over it, and its films. `mostWatched` is false while it shows the list kept by hand. */
export type HomeCarousel = { heading: string; mostWatched: boolean; films: CarouselFilm[] };

/**
 * The carousel of the page, the same for everyone on one day: the films most watched on the site this week
 * once there are enough logs (mostWatched in lib/home/personal.ts), and until then the day's films of the list
 * kept by hand, as the first visitor's home shows them. Null when there is neither: no TMDB token, or TMDB failed.
 */
export async function getHomeCarousel(moment: Date): Promise<HomeCarousel | null> {
  const watched = mostWatched(await mostWatchedFilms().catch((error) => (logDatabaseFailure(error), [])));
  if (watched) return { heading: "Most watched this week", mostWatched: true, films: watched.map(({ film, people }) => ({ ...film, people })) };

  const shelf = (await getFirstVisitLayers(moment))?.films;
  if (!shelf) return null;
  return {
    heading: forTodayHeading(shelf.length),
    mostWatched: false,
    films: shelf.map(({ id, title, year, director, accent, poster, tmdbId }) => ({ id, title, year, director, accent, poster, tmdbId })),
  };
}

/** What the people a person follows watched and wrote, for the two layers under the carousel. Nothing when the database does not answer. */
export async function getFollowedOnHome(userId: string): Promise<{ watches: Watch[]; reviews: ReviewWithFilm[] }> {
  try {
    // A page of watches is read, so that a film two of them watched is still shown once, under whoever watched it last.
    const [lately, reviews] = await Promise.all([latelyFor(userId), reviewsByFollowed(userId)]);
    const films = new Set<string>();
    const watches = lately.watches.filter((watch) => !films.has(filmKeyOf(watch.film)) && films.add(filmKeyOf(watch.film)));
    return { watches: watches.slice(0, HOME_FRIENDS_SHOWN), reviews };
  } catch (error) {
    logDatabaseFailure(error);
    return { watches: [], reviews: [] };
  }
}

/** "Written lately, across Halation": reviews by anyone but the person, without the ones the page already shows. None when the database does not answer. */
export async function getWrittenLately(userId: string, except: readonly string[]): Promise<ReviewWithFilm[]> {
  return reviewsWrittenLately(userId, except).catch((error) => (logDatabaseFailure(error), []));
}
