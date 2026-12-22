import { isLiveSite } from "@/lib/env";
import { demoFilms } from "@/lib/demo/films";
import { genresOf, queryFilms, type FilmQuery, type FilmResults } from "./query";
import type { Film } from "./types";

/**
 * Where pages get their films.
 *
 * For now this is the demo's made-up films, on laptops and preview links only.
 * The live site gets an empty list, because made-up films must never ship as
 * real content. The Films API (#15) replaces the inside of this file, and the
 * pages that call it stay the same.
 */
async function allFilms(): Promise<Film[]> {
  return isLiveSite() ? [] : demoFilms;
}

export async function listFilms(query: FilmQuery): Promise<FilmResults & { genres: string[] }> {
  const films = await allFilms();
  return { ...queryFilms(films, query), genres: genresOf(films) };
}

/** One film, or null when there is no film with that id. */
export async function getFilm(id: string): Promise<Film | null> {
  const films = await allFilms();
  return films.find((film) => film.id === id) ?? null;
}
