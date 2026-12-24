import "server-only";
import { after } from "next/server";
import { whoIsAsking } from "@/lib/auth/session";
import { logDatabaseFailure } from "@/lib/db";
import { getDevFilms } from "@/lib/films/dev";
import { getStandInLogs, logsKeptInAccount } from "@/lib/logs/source";
import { buildCard, type Card } from "./card";
import { fillCardFilms } from "./fill";
import { filmsFromLogs, type CardFilmFacts, type CardLog } from "./films";
import { readCardRows } from "./saved";

// The signed-in person's own "You on film" card, for their profile.

export type MyCard = {
  /** The card, with every log counted. Null when they have logged too few films for one. */
  card: Card | null;
  /**
   * The card for the picture they can save, printed without their private logs. Null when it would be the same
   * card, or when what is public is too few films for one.
   */
  still: Card | null;
  /** True when no private log is left out, so the picture is `card` itself. */
  stillIsCard: boolean;
  /** True when this is the made-up log a laptop or a preview link shows, and not a person's own. */
  standIn: boolean;
  /**
   * Whose card it is, for what this browser remembers about it (whether the reveal has been seen). The person's id,
   * or "stand-in" for the made-up log.
   */
  owner: string;
};

/**
 * The card of whoever is asking, built from the logs in their account. Null when nobody is signed in, or the
 * logs could not be read: the profile then simply has no card.
 *
 * On a copy of the site with no accounts it is built from the made-up log (lib/logs/source.ts).
 */
export async function getMyCard(): Promise<MyCard | null> {
  if (!logsKeptInAccount()) {
    const rows = await standInRows();
    return rows && { ...cardsOf(rows.logs, rows.films, null), standIn: true, owner: "stand-in" };
  }

  // Whose card it is comes from the sign-in, never from anything the browser sent.
  const { id } = await whoIsAsking();
  if (id === null) return null;
  try {
    const rows = await readCardRows(id);
    // Their films that still have no colour get one after the page has gone out. The next view prints with them.
    after(() => fillCardFilms(id));
    return { ...cardsOf(rows.logs, rows.films, rows.displayName), standIn: false, owner: id };
  } catch (error) {
    logDatabaseFailure(error);
    return null;
  }
}

function cardsOf(logs: CardLog[], films: CardFilmFacts[], displayName: string | null): Omit<MyCard, "standIn" | "owner"> {
  // Only the person's own card carries posters: the reveal plays before it, and never before the saved picture.
  const card = buildCard(filmsFromLogs(logs, films, "owner"), { displayName }, true);
  const stillIsCard = !logs.some((log) => log.onlyMe && !log.didNotFinish);
  return { card, still: stillIsCard ? null : buildCard(filmsFromLogs(logs, films, "still"), { displayName }), stillIsCard };
}

/** The made-up log in the shape the database gives a real one. Null on the live site, which has none. */
async function standInRows(): Promise<{ logs: CardLog[]; films: CardFilmFacts[] } | null> {
  const [standIn, devFilms] = await Promise.all([getStandInLogs(), getDevFilms()]);
  if (standIn.length === 0) return null;
  const known = new Map(devFilms.map((film) => [film.id, film]));
  const films = new Map<string, CardFilmFacts>();
  const logs = standIn.map((log): CardLog => {
    const film = known.get(log.film.filmId);
    films.set(log.film.filmId, {
      id: log.film.filmId,
      title: log.film.title,
      year: log.film.year ?? null,
      accent: log.film.accent ?? null,
      posterPath: log.film.poster?.match(/\/t\/p\/[a-z0-9]+(\/[^/]+)$/)?.[1] ?? null,
      colour: film?.details?.colour ?? null,
      directors: film?.directors?.map((person) => person.name) ?? (log.film.director ? [log.film.director] : []),
      cinematographers: film?.details?.cinematography.map((person) => person.name) ?? [],
      countries: film?.details?.countries ?? [],
    });
    return {
      filmId: log.film.filmId,
      rating: log.rating ?? null,
      watchedOn: log.watchedOn ?? null,
      rewatch: log.rewatch === true,
      didNotFinish: log.didNotFinish === true,
      onlyMe: log.onlyMe === true,
      loggedAt: log.loggedAt,
      changedAt: log.loggedAt,
    };
  });
  return { logs, films: [...films.values()] };
}
