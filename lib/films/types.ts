import type { FilmCut, HowWatched } from "@/lib/config";
import type { CrewMember } from "./crew";

/** A film as the pages show it. */
export type Film = {
  id: string;
  title: string;
  director: string;
  /** The directors one by one, so each name can open that person's films. Only real films from TMDB have this. */
  directors?: CrewMember[];
  /** TMDB's id for the film. Only real films from TMDB have this. */
  tmdbId?: number;
  year: number;
  /** Runtime in minutes. */
  runtime: number;
  genre: string;
  synopsis: string;
  /** The poster image address. Without one, the poster is a colored block with the title on it. */
  poster?: string;
  /** A wide still from the film, shown behind the top of its page. */
  backdrop?: string;
  /** The color taken from the poster. Film pages use it as their accent. */
  accent: string;
  /** The average of everyone's reviewed ratings. */
  everyoneScore: number;
  /** How many reviewed ratings that average is built from. */
  ratingCount: number;
  /** Who made the film and where it is from. Only real films from TMDB have this. */
  details?: FilmDetails;
};

/**
 * Who made a film and where it is from, as TMDB credits it.
 * A list is empty, and a text is "", when TMDB has nothing for it.
 * The last two come from Wikidata, and are missing when it has nothing for them.
 */
export type FilmDetails = {
  cinematography: CrewMember[];
  editing: CrewMember[];
  music: CrewMember[];
  writing: CrewMember[];
  /** The top-billed cast, first billed first. */
  cast: string[];
  /** The countries that produced it, by their English names. */
  countries: string[];
  /** The language it was made in, as an English name: "French". */
  language: string;
  /** The title in its own language. "" when that is the title we already show. */
  originalTitle: string;
  /** The shape of the picture: "2.39:1". Several are joined with commas: "1.37:1, 1.85:1". */
  aspectRatio?: string;
  /** "Colour", "Black and white", or "Colour and black and white". */
  colour?: string;
};

/** A person as the pages show them. */
export type Person = {
  name: string;
  /** Their avatar color. */
  color: string;
};

/** One person's review of one film. */
export type Review = {
  id: string;
  filmId: string;
  /** The reviewer's username. */
  author: string;
  rating: number;
  text: string;
  /** True when the writer said the review gives away the plot. It stays covered until a reader asks to see it. */
  spoilers?: boolean;
  /** How many people marked the review as helpful. */
  helpfulCount: number;
};

/** One entry in a person's log: a film they watched, their rating, and what they wrote, if anything. */
export type Log = {
  id: string;
  filmId: string;
  /** Missing only when they did not finish the film and chose not to rate it. */
  rating?: number;
  /** The day they watched it, as year-month-day: "2025-12-19". */
  watchedOn: string;
  /** Empty when they only rated. Shorter than a full review, it is a private note. */
  text: string;
  /** How they watched it, when they said. One of the HOW_WATCHED ids in lib/config.ts. */
  howWatched?: HowWatched;
  /** Which cut they watched, when they said. One of the FILM_CUTS ids in lib/config.ts. */
  cut?: FilmCut;
  /** True when they stopped watching before the end. It then counts toward no score. */
  didNotFinish?: boolean;
  /** True when only they can see this log: the film, the date, the rating and the note. */
  onlyMe?: boolean;
};
