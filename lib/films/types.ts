import type { FilmCut, HowWatched } from "@/lib/config";

/** A film as the pages show it. */
export type Film = {
  id: string;
  title: string;
  director: string;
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
  /** How many people marked the review as helpful. */
  helpfulCount: number;
};

/** One entry in a person's log: a film they watched, their rating, and what they wrote, if anything. */
export type Log = {
  id: string;
  filmId: string;
  rating: number;
  /** The day they watched it, as year-month-day: "2025-12-19". */
  watchedOn: string;
  /** Empty when they only rated. Shorter than a full review, it is a private note. */
  text: string;
  /** How they watched it, when they said. One of the HOW_WATCHED ids in lib/config.ts. */
  howWatched?: HowWatched;
  /** Which cut they watched, when they said. One of the FILM_CUTS ids in lib/config.ts. */
  cut?: FilmCut;
};
