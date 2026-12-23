import { FAVOURITES_MAX } from "@/lib/config";
import { filmToSaveSchema, isSameFilm, type FilmRef, type FilmToSave } from "@/lib/saved/model";

// Favourites: the films a person puts at the top of their profile, in the order they choose.
// A favourite is only the film. No line, no rank and no date is kept with it.
// Everything here is a plain function of what it is given, and a function that
// changes nothing hands back the very same favourites, so the caller can tell.

/** One favourite. It carries the film's details, like a saved film, so a film with no page here still shows. */
export const favouriteSchema = filmToSaveSchema;

export type Favourite = FilmToSave;

export function isFavourite(favourites: Favourite[], film: FilmRef): boolean {
  return favourites.some((favourite) => isSameFilm(favourite, film));
}

/** True when the profile holds as many favourites as it may. */
export function hasEveryFavourite(favourites: Favourite[]): boolean {
  return favourites.length >= FAVOURITES_MAX;
}

/** The favourites with one more film at the end. Nothing changes when the film is already there or the row is full. */
export function addFavourite(favourites: Favourite[], film: Favourite): Favourite[] {
  if (isFavourite(favourites, film) || hasEveryFavourite(favourites)) return favourites;
  return [...favourites, film];
}

/** The favourites without one film. The same favourites come back when it was not there. */
export function removeFavourite(favourites: Favourite[], film: FilmRef): Favourite[] {
  const kept = favourites.filter((favourite) => !isSameFilm(favourite, film));
  return kept.length === favourites.length ? favourites : kept;
}

/**
 * Moves a film to `position`, counting from 0, and shifts the films between.
 * A position past either end means that end. Nothing changes when the film is
 * not a favourite or is already at that position.
 */
export function moveFavourite(favourites: Favourite[], film: FilmRef, position: number): Favourite[] {
  const from = favourites.findIndex((favourite) => isSameFilm(favourite, film));
  const to = Math.max(0, Math.min(Math.trunc(position), favourites.length - 1));
  if (from === -1 || from === to) return favourites;

  const moved = [...favourites];
  const [favourite] = moved.splice(from, 1);
  moved.splice(to, 0, favourite);
  return moved;
}

/** Moves a film `places` along: -1 is one place earlier, 1 is one place later. */
export function moveFavouriteBy(favourites: Favourite[], film: FilmRef, places: number): Favourite[] {
  const from = favourites.findIndex((favourite) => isSameFilm(favourite, film));
  return from === -1 ? favourites : moveFavourite(favourites, film, from + places);
}

/**
 * Reads the favourites as the browser kept them. Never throws: text that is not
 * an array gives no favourites, and an entry is dropped on its own when it is not
 * a film, repeats an earlier one, or comes after the row is full.
 */
export function parseFavourites(text: string | null): Favourite[] {
  let kept: unknown;
  try {
    kept = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(kept)) return [];

  let favourites: Favourite[] = [];
  for (const item of kept) {
    const parsed = favouriteSchema.safeParse(item);
    // addFavourite applies every rule a new favourite must pass, so kept ones pass them too.
    if (parsed.success) favourites = addFavourite(favourites, parsed.data);
  }
  return favourites;
}
