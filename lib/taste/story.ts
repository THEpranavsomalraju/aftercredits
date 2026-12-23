import {
  RATING_MAX,
  TASTE_CARD_POSTERS,
  TASTE_CINEMA_MIN_SHARE,
  TASTE_CINEMA_WAYS,
  TASTE_GENEROUS_MIN_AVERAGE_RATING,
  TASTE_GENRE_MIN_FILMS,
  TASTE_GENRE_POSTERS,
  TASTE_LONG_MIN_AVERAGE_MINUTES,
  TASTE_OLDER_BEFORE_YEAR,
  TASTE_OLDER_MIN_SHARE,
  TASTE_SPLIT_MIN_RATING_SPREAD,
  TASTE_STORY_MIN_FILMS,
  TASTE_STYLE_MIN_FILMS,
  TASTE_TOUGH_MAX_AVERAGE_RATING,
} from "@/lib/config";
import type { Film, Log } from "@/lib/films/types";
import { formatScore } from "@/lib/format";

/** The numbers the viewing style rules look at. All of them come from the films the person finished. */
export type StyleNumbers = {
  filmCount: number;
  /** How many were seen in a cinema, and that as a share of all of them (0 to 1). */
  cinemaCount: number;
  cinemaShare: number;
  /** How many were released before TASTE_OLDER_BEFORE_YEAR, and that as a share. */
  olderCount: number;
  olderShare: number;
  /** In minutes. Null when the runtime of any of the films is not known, because an average of some would mislead. */
  averageRuntime: number | null;
  /** The four rating numbers are null when none of the films has a rating. */
  averageRating: number | null;
  lowestRating: number | null;
  highestRating: number | null;
  /** How far the ratings sit from their average (the standard deviation), in stars. */
  ratingSpread: number | null;
};

type StyleRule = {
  name: string;
  applies: (numbers: StyleNumbers) => boolean;
  /** The one line the slide and the card are about. */
  line: string;
  /** The real number behind the line, so the person can see why they got it. */
  detail: (numbers: StyleNumbers) => string;
};

/**
 * The viewing style rules, in priority order: the first rule that applies gives the line.
 * The rarer habits come first, because most people who go to the cinema a lot
 * would rather hear that than hear they rate generously.
 * Every threshold is in lib/config.ts. The wording needs the product owner's yes before it changes.
 */
export const STYLE_RULES: StyleRule[] = [
  {
    name: "big-screen",
    applies: (n) => n.cinemaShare >= TASTE_CINEMA_MIN_SHARE,
    line: "You’d rather see it on a big screen",
    detail: (n) => `${n.cinemaCount} of your ${n.filmCount} films were seen in a cinema.`,
  },
  {
    name: "older-decades",
    applies: (n) => n.olderShare >= TASTE_OLDER_MIN_SHARE,
    line: "You spend your time in older decades",
    detail: (n) => `${n.olderCount} of your ${n.filmCount} films were made before ${TASTE_OLDER_BEFORE_YEAR}.`,
  },
  {
    name: "long-films",
    applies: (n) => n.averageRuntime !== null && n.averageRuntime >= TASTE_LONG_MIN_AVERAGE_MINUTES,
    line: "You like films that take their time",
    detail: averageRuntimeLine,
  },
  {
    name: "tough-rater",
    applies: (n) => n.averageRating !== null && n.averageRating <= TASTE_TOUGH_MAX_AVERAGE_RATING,
    line: "You make a film earn its stars",
    detail: averageRatingLine,
  },
  {
    name: "generous-rater",
    applies: (n) => n.averageRating !== null && n.averageRating >= TASTE_GENEROUS_MIN_AVERAGE_RATING,
    line: "You go in ready to love it",
    detail: averageRatingLine,
  },
  {
    name: "strong-feelings",
    applies: (n) => n.ratingSpread !== null && n.ratingSpread >= TASTE_SPLIT_MIN_RATING_SPREAD,
    line: "You rarely land in the middle",
    detail: (n) => `Your ratings run from ${n.lowestRating} to ${n.highestRating} stars.`,
  },
];

/** The line for when no rule applies. Plain on purpose: it should never sound like a consolation prize. */
export const DEFAULT_STYLE: StyleRule = {
  name: "default",
  applies: () => true,
  line: "You take each film as it comes",
  detail: averageRuntimeLine,
};

/** The runtime line, or the plain count when we do not know how long every film runs. */
function averageRuntimeLine(numbers: StyleNumbers): string {
  if (numbers.averageRuntime === null) return `That is across the ${numbers.filmCount} films you have finished.`;
  return `Your films run ${hoursAndMinutes(numbers.averageRuntime)} on average.`;
}

function averageRatingLine(numbers: StyleNumbers): string {
  return `Your average rating is ${formatScore(numbers.averageRating ?? 0)} out of ${RATING_MAX}.`;
}

/** 141 minutes becomes "2h 21m". */
function hoursAndMinutes(minutes: number): string {
  const whole = Math.round(minutes);
  return `${Math.floor(whole / 60)}h ${whole % 60}m`;
}

/** The little of a film that a slide draws: its poster, and its color for the page when it has one. */
export type StoryFilm = Pick<Film, "id" | "title" | "poster"> & { accent?: string };

/**
 * A film as the story reads it. A film brought from another place may be known only by its
 * title: its year and color can be missing, a runtime of 0 means not known, and so does a genre of "".
 */
export type FilmForStory = Pick<Film, "id" | "title" | "poster" | "runtime" | "genre"> & { year?: number; accent?: string };

/** A log as the story reads it. A log with no watch date counts as the oldest. */
export type LogForStory = Omit<Log, "watchedOn"> & { watchedOn?: string };

export type SlideName = "watched" | "style" | "genre" | "card";

export type TasteStory = {
  /** The person's name for the final card, or null when we do not have one. */
  name: string | null;
  /** The slides to play, in order. A slide with too little behind it is left out. */
  slides: SlideName[];
  /** Films they finished. A film watched twice counts once. */
  filmCount: number;
  /** Hours spent on finished films, rewatches included. 0 when the runtime of any of them is not known. */
  hours: number;
  /** Films they started and never finished. These count toward nothing else here. */
  didNotFinishCount: number;
  /** Null when they have finished too few films for a style to mean anything. */
  style: { rule: string; line: string; detail: string } | null;
  /** Null when no genre has enough films yet, or the genre of any of the films is not known. */
  topGenre: { genre: string; count: number; films: StoryFilm[] } | null;
  /** Their highest-rated films, best first. */
  topFilms: StoryFilm[];
};

/** A finished watch of a film we know. */
type Viewing = { log: LogForStory; film: FilmForStory };

/**
 * Builds a person's taste story from their own logs. Null when they have
 * finished fewer than TASTE_STORY_MIN_FILMS films: there is no story yet.
 *
 * Films they did not finish are left out of every number except their own count.
 * Logs kept private still count in the numbers, because the story is the person's own,
 * but their posters are left off the card.
 */
export function buildTasteStory(logs: LogForStory[], films: FilmForStory[], name: string | null = null): TasteStory | null {
  // Looked up by id, so a long history is joined to its films in one pass.
  const filmById = new Map(films.map((film) => [film.id, film]));
  const viewings = finishedViewings(logs, filmById);
  const watched = newestPerFilm(viewings);
  if (watched.length < TASTE_STORY_MIN_FILMS) return null;

  const style = watched.length >= TASTE_STYLE_MIN_FILMS ? pickStyle(styleNumbers(watched)) : null;
  const topGenre = findTopGenre(watched);
  const finishedIds = new Set(watched.map((viewing) => viewing.film.id));
  const unfinishedIds = new Set(
    logs.filter((log) => log.didNotFinish && !finishedIds.has(log.filmId) && filmById.has(log.filmId)).map((log) => log.filmId),
  );

  const slides: SlideName[] = ["watched"];
  if (style) slides.push("style");
  if (topGenre) slides.push("genre");
  slides.push("card");

  return {
    name,
    slides,
    filmCount: watched.length,
    hours: viewings.every((viewing) => viewing.film.runtime > 0) ? Math.round(sum(viewings.map((viewing) => viewing.film.runtime)) / 60) : 0,
    didNotFinishCount: unfinishedIds.size,
    style,
    topGenre,
    // The card is made to be shared, so a film from a private log never shows on it as a poster.
    topFilms: bestFirst(watched.filter((viewing) => !viewing.log.onlyMe)).slice(0, TASTE_CARD_POSTERS).map(storyFilm),
  };
}

/** Every finished log joined to its film, newest first. A log whose film we no longer have is left out. */
function finishedViewings(logs: LogForStory[], filmById: Map<string, FilmForStory>): Viewing[] {
  const viewings: Viewing[] = [];
  for (const log of logs) {
    const film = filmById.get(log.filmId);
    if (film && !log.didNotFinish) viewings.push({ log, film });
  }
  return viewings.sort((a, b) => (b.log.watchedOn ?? "").localeCompare(a.log.watchedOn ?? ""));
}

/** One viewing per film: the newest, so a rewatch's rating replaces the old one. Expects newest first. */
function newestPerFilm(viewings: Viewing[]): Viewing[] {
  const seen = new Set<string>();
  return viewings.filter(({ film }) => {
    if (seen.has(film.id)) return false;
    seen.add(film.id);
    return true;
  });
}

/** The numbers the style rules read. Call it with at least one film. */
function styleNumbers(watched: Viewing[]): StyleNumbers {
  const filmCount = watched.length;
  const cinemaCount = watched.filter(({ log }) => log.howWatched !== undefined && TASTE_CINEMA_WAYS.includes(log.howWatched)).length;
  const olderCount = watched.filter(({ film }) => film.year !== undefined && film.year < TASTE_OLDER_BEFORE_YEAR).length;
  const ratings = watched.flatMap(({ log }) => (log.rating === undefined ? [] : [log.rating]));
  const averageRating = ratings.length === 0 ? null : sum(ratings) / ratings.length;

  return {
    filmCount,
    cinemaCount,
    cinemaShare: cinemaCount / filmCount,
    olderCount,
    olderShare: olderCount / filmCount,
    averageRuntime: watched.every(({ film }) => film.runtime > 0) ? sum(watched.map(({ film }) => film.runtime)) / filmCount : null,
    averageRating,
    lowestRating: averageRating === null ? null : Math.min(...ratings),
    highestRating: averageRating === null ? null : Math.max(...ratings),
    ratingSpread:
      averageRating === null ? null : Math.sqrt(sum(ratings.map((rating) => (rating - averageRating) ** 2)) / ratings.length),
  };
}

/** The first rule that applies, or the default line. */
export function pickStyle(numbers: StyleNumbers): { rule: string; line: string; detail: string } {
  const rule = STYLE_RULES.find((one) => one.applies(numbers)) ?? DEFAULT_STYLE;
  return { rule: rule.name, line: rule.line, detail: rule.detail(numbers) };
}

/**
 * The genre with the most films. A tie goes to the genre they rated higher on
 * average, and then to the first by name so the answer never flips between visits.
 * Null when even the winner has fewer than TASTE_GENRE_MIN_FILMS films.
 */
function findTopGenre(watched: Viewing[]): TasteStory["topGenre"] {
  // With some genres unknown, the genre with the most films we do know could be the wrong answer.
  if (watched.some(({ film }) => film.genre === "")) return null;
  const byGenre = new Map<string, Viewing[]>();
  for (const viewing of watched) {
    byGenre.set(viewing.film.genre, [...(byGenre.get(viewing.film.genre) ?? []), viewing]);
  }

  const ranked = [...byGenre.entries()].sort(
    ([genreA, a], [genreB, b]) => b.length - a.length || averageRating(b) - averageRating(a) || genreA.localeCompare(genreB),
  );
  const [genre, viewings] = ranked[0];
  if (viewings.length < TASTE_GENRE_MIN_FILMS) return null;

  return { genre, count: viewings.length, films: bestFirst(viewings).slice(0, TASTE_GENRE_POSTERS).map(storyFilm) };
}

/** The average of the ratings given, or 0 when none of these films was rated. */
function averageRating(viewings: Viewing[]): number {
  const ratings = viewings.flatMap(({ log }) => (log.rating === undefined ? [] : [log.rating]));
  return ratings.length === 0 ? 0 : sum(ratings) / ratings.length;
}

/** Highest rating first. Equal ratings keep their order, which is newest first. */
function bestFirst(viewings: Viewing[]): Viewing[] {
  return [...viewings].sort((a, b) => (b.log.rating ?? 0) - (a.log.rating ?? 0));
}

function storyFilm({ film }: Viewing): StoryFilm {
  return { id: film.id, title: film.title, poster: film.poster, ...(film.accent && { accent: film.accent }) };
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, one) => total + one, 0);
}
