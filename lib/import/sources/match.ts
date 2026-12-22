import { IMPORT_TITLE_MAX_CHARS } from "@/lib/config";
import { matchImportedFilms, type MatchChunkResult } from "@/lib/import/actions";
import type { MatchedFilm } from "@/lib/import/match";
import { matchImdbFilms } from "./imdb-actions";
import type { SourceFilm } from "./types";

/** The two questions the server answers. Passed in, so the tests need no server. */
export type Askers = {
  byTitle: (films: unknown) => Promise<MatchChunkResult>;
  byImdbId: (films: unknown) => Promise<MatchChunkResult>;
};

const server: Askers = { byTitle: matchImportedFilms, byImdbId: matchImdbFilms };

/**
 * Matches one small group of a chosen file's films, each in the best way it allows:
 * a film from our own download that already has its TMDB id is not asked about at all,
 * a film with an IMDb id is looked up by it, and every other film by its title and year.
 * The answer has one entry per film, in the same order, like matchImportedFilms.
 *
 * `whenUnavailable` says what to do when the server cannot match at all. "leave-out" answers
 * "not found" for the films that needed it, so that what needs no matching can still be kept.
 */
export async function matchSourceChunk(
  films: Pick<SourceFilm, "title" | "year" | "imdbId" | "known">[],
  whenUnavailable: "stop" | "leave-out" = "stop",
  ask: Askers = server,
): Promise<MatchChunkResult> {
  const matches: (MatchedFilm | null)[] = films.map((film) => film.known ?? null);
  const asked = films.map((film, index) => ({ film, index })).filter(({ film }) => !film.known);

  const groups = [
    { ask: ask.byImdbId, films: asked.filter(({ film }) => film.imdbId !== undefined) },
    { ask: ask.byTitle, films: asked.filter(({ film }) => film.imdbId === undefined) },
  ];
  for (const group of groups) {
    if (group.films.length === 0) continue;
    const result = await group.ask(
      group.films.map(({ film }) => ({
        ...(film.imdbId !== undefined && { imdbId: film.imdbId }),
        title: film.title.slice(0, IMPORT_TITLE_MAX_CHARS),
        year: film.year,
      })),
    );
    if (!result.ok) {
      if (result.reason === "unavailable" && whenUnavailable === "leave-out") continue;
      return result;
    }
    group.films.forEach(({ index }, at) => {
      matches[index] = result.matches[at] ?? null;
    });
  }
  return { ok: true, matches };
}
