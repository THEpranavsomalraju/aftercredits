import { HOME_CAROUSEL_SIZE } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { isLiveSite } from "@/lib/env";
import { getFirstVisitLayers, type BillLayer, type ShelfFilm } from "@/lib/films/layers";
import type { ListedFilm } from "@/lib/films/types";
import { everyonePlace } from "@/lib/scores/everyone";
import { tmdbToken } from "@/lib/tmdb/client";

// What the home page shows a visitor who is not signed in (#261), besides its words.
//
// It reads nothing about who is asking and nothing a person put on the site: only what TMDB says of the films in
// a list kept by hand (FIRST_VISIT_FILMS in lib/config.ts) and of the Films page's double bill of the day. So
// there is no made-up person, review or score in it, and no real person's either.

/** TMDB's average for one film, as that film's page would show it before anyone here has rated it. */
export type ScoreShown = { title: string; year: number; score: string; source: string };

export type FirstVisit = {
  /** The films in the carousel. None when there is nothing true to show. */
  films: ListedFilm[];
  /** True when they are TMDB's. False when they are the made-up films of a copy with no TMDB token. */
  real: boolean;
  /** The Films page's double bill of the day. */
  bill: BillLayer | null;
  /** One real film's number, to show what the Everyone score looks like. */
  score: ScoreShown | null;
};

/** The page's films for the day a moment falls on. */
export async function getFirstVisit(moment: Date): Promise<FirstVisit> {
  return buildFirstVisit(await getFirstVisitLayers(moment), { live: isLiveSite(), hasToken: tmdbToken() !== "" });
}

/**
 * The same, from what TMDB gave.
 *
 * The made-up films stand in only on a copy that is not the live site and has no TMDB token: a teammate's laptop,
 * and the automated checks. They are films only. Their made-up scores and the made-up people are never here. The
 * live site shows no carousel when TMDB cannot be asked, and the page stands without it.
 */
export function buildFirstVisit(
  layers: { films: ShelfFilm[] | null; bill: BillLayer | null } | null,
  copy: { live: boolean; hasToken: boolean },
): FirstVisit {
  const shelf = layers?.films ?? null;
  if (shelf) {
    return { films: shelf.map(listed), real: true, bill: layers?.bill ?? null, score: scoreShown(shelf) };
  }
  const standIns = !copy.live && !copy.hasToken ? demoFilms.slice(0, HOME_CAROUSEL_SIZE).map(listed) : [];
  return { films: standIns, real: false, bill: layers?.bill ?? null, score: null };
}

function listed({ id, title, year, director, accent, poster, tmdbId }: ListedFilm): ListedFilm {
  return { id, title, year, director, accent, ...(poster && { poster }), ...(tmdbId !== undefined && { tmdbId }) };
}

/** The first of the day's films whose TMDB average can stand as a score, worded by the function the film page uses. */
function scoreShown(films: ShelfFilm[]): ScoreShown | null {
  for (const film of films) {
    const place = everyonePlace({ everyoneScore: 0, ratingCount: 0, tmdbRating: film.tmdbRating });
    if (place.kind === "tmdb") return { title: film.title, year: film.year, score: place.score, source: place.source };
  }
  return null;
}
