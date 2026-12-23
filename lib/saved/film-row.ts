import { SAVED_TITLE_MAX_CHARS, TMDB_POSTER_SIZE } from "@/lib/config";
import { films } from "@/lib/db/schema";
import { tmdbImageUrl } from "@/lib/tmdb/client";
import { idWithoutPage, type FilmToSave } from "./model";

// A film's row as the film the screens draw. Want to watch, a list's films and favourites all carry a film this
// way (FilmToSave in lib/saved/model.ts), so the server fills it in one place.

/** The columns of a film's row that a film on the wire is built from. */
export const FILM_COLUMNS = {
  filmRowId: films.id,
  tmdbId: films.tmdbId,
  title: films.title,
  year: films.year,
  runtime: films.runtime,
  releaseDate: films.releaseDate,
  posterPath: films.posterPath,
  accentHex: films.accentHex,
};

export type FilmRow = Pick<typeof films.$inferSelect, "tmdbId" | "title" | "year" | "runtime" | "releaseDate" | "posterPath" | "accentHex"> & {
  filmRowId: string;
};

/** The only shape of color a film on the wire may carry (savedFilmSchema in lib/saved/model.ts). */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * A film's row as the film the screens draw. What the row does not have is left out, exactly as the browser
 * keeps a film. Every film here has a row, so every one has a page.
 */
export function toFilmToSave(row: FilmRow): FilmToSave {
  return {
    // The browser knows a film by its TMDB id. A made-up film has none, so it goes by its row.
    filmId: row.tmdbId === null ? row.filmRowId : idWithoutPage(row.tmdbId),
    title: row.title.slice(0, SAVED_TITLE_MAX_CHARS),
    inCatalogue: true,
    ...(row.year !== null && { year: row.year }),
    ...(row.runtime !== null && row.runtime > 0 && { runtime: row.runtime }),
    ...(row.releaseDate !== null && { releaseDate: row.releaseDate }),
    ...(row.posterPath && { poster: tmdbImageUrl(row.posterPath, TMDB_POSTER_SIZE) }),
    ...(row.accentHex && HEX_COLOR.test(row.accentHex) && { accent: row.accentHex }),
    ...(row.tmdbId !== null && { tmdbId: row.tmdbId }),
  };
}
