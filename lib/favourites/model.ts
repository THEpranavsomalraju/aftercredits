import { FAVOURITES_MAX } from "@/lib/config";
import { filmToSaveSchema, isSameFilm, type FilmRef, type FilmToSave } from "@/lib/saved/model";

// Favourites: the films a person picks for the row on their profile, in the order they choose.
// Everything here is a plain function of what it is given.
// A function that changes nothing hands back the very same films, so the caller can tell.

/** True when the film is one of the favourites. */
export function isFavourite(films: FilmToSave[], film: FilmRef): boolean {
  return films.some((one) => isSameFilm(one, film));
}

/** True when the row holds as many films as it may. */
export function hasEveryFavourite(films: FilmToSave[]): boolean {
  return films.length >= FAVOURITES_MAX;
}

/** The favourites with one more film at the end. Nothing changes when the film is already there or the row is full. */
export function addFavourite(films: FilmToSave[], film: FilmToSave): FilmToSave[] {
  return isFavourite(films, film) || hasEveryFavourite(films) ? films : [...films, film];
}

/** The favourites without one film. The same films come back when it was not there. */
export function removeFavourite(films: FilmToSave[], film: FilmRef): FilmToSave[] {
  return isFavourite(films, film) ? films.filter((one) => !isSameFilm(one, film)) : films;
}

/**
 * Moves a film to `position`, counting from 0, and shifts the films between.
 * A position past either end means that end. Nothing changes when the film is
 * not there or is already at that position.
 */
export function moveFavourite(films: FilmToSave[], film: FilmRef, position: number): FilmToSave[] {
  const from = films.findIndex((one) => isSameFilm(one, film));
  const to = Math.max(0, Math.min(Math.trunc(position), films.length - 1));
  if (from === -1 || from === to) return films;

  const moved = [...films];
  const [picked] = moved.splice(from, 1);
  moved.splice(to, 0, picked);
  return moved;
}

/**
 * Reads the favourites as the browser kept them. Never throws: text that is not
 * an array gives no films, and an entry is dropped on its own when it is not a
 * film, repeats an earlier one, or comes after the row is full.
 */
export function parseFavourites(text: string | null): FilmToSave[] {
  let kept: unknown;
  try {
    kept = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(kept)) return [];

  let films: FilmToSave[] = [];
  for (const item of kept) {
    const parsed = filmToSaveSchema.safeParse(item);
    if (parsed.success) films = addFavourite(films, parsed.data);
  }
  return films;
}
