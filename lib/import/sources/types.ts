import type { MatchedFilm } from "@/lib/import/match";
import type { WholeExport } from "@/lib/import/files";
import type { ImportedFilm } from "@/lib/letterboxd/parse";
import type { FilmList } from "@/lib/lists/model";
import type { SavedFilm } from "@/lib/saved/model";
import type { LogDetails } from "./details";

/** The kinds of file the import screen reads. */
export type SourceKind = "letterboxd" | "halation" | "imdb" | "csv";

/** One film from a chosen file. Besides what every film has, it carries what its own kind of file knows. */
export type SourceFilm = ImportedFilm & {
  /** IMDb's id for the film, "tt0000001", from an IMDb ratings file. The film is looked up by it. */
  imdbId?: string;
  /** The TMDB film it already is, from our own download. Such a film needs no matching. */
  known?: MatchedFilm;
  /** The details of the log it came from, from our own download. */
  log?: LogDetails;
};

/** What our own download holds besides logs. */
export type Extras = { wantToWatch: SavedFilm[]; lists: FilmList[] };

/** A chosen file, read. Whatever kind it was, the screen shows it the same way. */
export type ChosenFile = {
  kind: SourceKind;
  /**
   * What is in it, in the shape every part of the import already reads. Only a Letterboxd export
   * has `wanted` and `lists` here, because only its films saved for later and its lists need finding.
   */
  whole: Omit<WholeExport, "films"> & { films: SourceFilm[] };
  /** Where the file came from and how it was read, as sentences to show above the numbers. */
  about: string[];
  /** Only our own download has these. They are films we already know, so they need no finding. */
  extras?: Extras;
};
