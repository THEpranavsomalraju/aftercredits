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
  /** The film's id on Wikidata ("Q34414") and the title of its English Wikipedia article, when it has them. The fuller awards are found by these. */
  wikidataId?: string;
  wikipediaTitle?: string;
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
  /** The Everyone score, worked out from the ratings people gave the film here (lib/scores/measures.ts). */
  everyoneScore: number;
  /** How many ratings that score is built from: one for each person. 0 where nobody has rated the film here. */
  ratingCount: number;
  /**
   * TMDB's public average for the film. Where the film has too few ratings here it stands as the Everyone score on
   * the film page, named there as TMDB's (lib/scores/everyone.ts), and the site's guess of a person's rating starts
   * from it (lib/calls/guess.ts). Only real films from TMDB have this.
   */
  tmdbRating?: TmdbRating;
  /** Who made the film and where it is from. Only real films from TMDB have this. */
  details?: FilmDetails;
};

/**
 * A film as a list, a search or a film picker shows it: enough to draw its poster and open it.
 * "director" is "" for a film found on TMDB, whose lists do not name one. The film's own page has it.
 */
export type ListedFilm = Pick<Film, "id" | "title" | "year" | "director" | "accent" | "poster" | "tmdbId">;

/** What /api/v1/films answers the film search in the log window and the film pickers with. */
export type FilmSearchAnswer = {
  films: ListedFilm[];
  /** True when the next page would add films. */
  more: boolean;
};

/** What the public gave a film on TMDB: the average, from 0 to TMDB_AVERAGE_MAX in lib/config.ts, and how many people voted. */
export type TmdbRating = { average: number; votes: number };

/**
 * Who made a film and where it is from, as TMDB credits it.
 * A list is empty, and a text is "", when TMDB has nothing for it.
 * The aspect ratio, the colour, the awards and the registry year come from Wikidata.
 * They are missing when it has nothing for them. The premiere is missing when TMDB names no festival.
 * The film page then looks for fuller awards, and checks the premiere, in lib/awards.
 */
export type FilmDetails = {
  cinematography: CrewMember[];
  editing: CrewMember[];
  music: CrewMember[];
  writing: CrewMember[];
  /** The top-billed cast, first billed first. */
  cast: CastMember[];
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
  /** The festival the film was first shown at. */
  premiere?: FilmPremiere;
  /**
   * The earliest showing TMDB calls a premiere, whatever its note says. Never shown as it is, because TMDB
   * sometimes lists an ordinary release before it. The film page shows it when Wikipedia gives the same day.
   */
  earliestPremiere?: FilmPremiere;
  /** The major awards it won and was nominated for. Never an empty list: a film with none has no awards at all. */
  awards?: FilmAwards;
  /** The year it was added to the National Film Registry of the United States. */
  registryYear?: number;
};

/** One person in a film's cast. */
export type CastMember = {
  /** TMDB's id for the person, which their page is opened with. Missing in a film saved when we kept only names. */
  id?: number;
  name: string;
  /** Who they play: "Michael Corleone". "" when TMDB does not say. */
  character: string;
  /** The path of their photo on TMDB: "/abc.jpg". Missing when TMDB has none. */
  photoPath?: string;
};

/** Where and when a film was first shown: "Venice Film Festival", "1954-08-22". */
export type FilmPremiere = {
  /** The festival, or the place when it was not at a festival: "New York City, New York". May be "" in earliestPremiere. */
  place: string;
  /** The day, as year-month-day. */
  date: string;
};

/** One award a film won or was nominated for. */
export type FilmAward = {
  /** "Academy Award for Best Picture". */
  name: string;
  /** The year of the ceremony. Missing when Wikidata does not say. */
  year?: number;
  /** True for a win, false for a nomination. */
  won: boolean;
  /** Who it went to, for an award given to a person. Only the fuller awards from lib/awards have this. */
  people?: string[];
};

/** A film's awards, wins first. Only the first few are listed, and the rest are counted. */
export type FilmAwards = {
  shown: FilmAward[];
  /** How many more wins there are than the ones shown. */
  moreWins: number;
  /** How many more nominations there are than the ones shown. */
  moreNominations: number;
};

/** A person as the pages show them. */
export type Person = {
  name: string;
  /** True when `name` is the username of a person with a profile to open, at /@name. A made-up person has none. */
  hasPage?: boolean;
  /** Their avatar color. */
  color: string;
};

/** One person's review of one film. */
export type Review = {
  id: string;
  filmId: string;
  /** The reviewer's username. */
  author: string;
  /** True when the writer is a person with a profile to open, at /@author. A made-up writer on a copy with no database has none. */
  authorHasPage?: boolean;
  /** The name of the writer's profile picture (lib/profile/picture-wire.ts). Left out when they have none. */
  authorPicture?: string;
  /** True when the person reading follows the writer. Nobody else is ever given this about them. */
  followed?: boolean;
  rating: number;
  text: string;
  /** True when the writer marked the review as a spoiler. It stays covered until a reader asks to see it. */
  spoilers?: boolean;
  /** The day they watched it, as year-month-day. "Newest" goes by this. */
  watchedOn: string;
  /**
   * How it was seen, from the review's log, when the writer said: the public details only.
   * Who they saw it with is never here. See seenLine in lib/logs/log.ts.
   */
  howWatched?: HowWatched;
  cut?: FilmCut;
  versionNote?: string;
  where?: string;
  /** True when this watch was not their first. */
  rewatch?: boolean;
};

/**
 * A review as the film page and the review page draw it: one of the demo's, or one read from the database.
 * A review from the database has no rating when its writer did not finish the film and chose not to rate it,
 * and no watch day when the file it came in did not say.
 */
export type ShownReview = Omit<Review, "rating" | "watchedOn"> & {
  rating?: number;
  watchedOn?: string;
  /** True when the writer stopped watching before the end. */
  didNotFinish?: boolean;
};

/** One entry in a person's log: a film they watched, their rating, and what they wrote, if anything. */
export type Log = {
  id: string;
  filmId: string;
  /** Missing only when they did not finish the film and chose not to rate it. */
  rating?: number;
  /** The day they watched it, as year-month-day: "2025-12-19". */
  watchedOn: string;
  /** What they wrote: their review, of any length. Empty when they only rated. */
  text: string;
  /** How they watched it, when they said. One of the HOW_WATCHED ids in lib/config.ts. */
  howWatched?: HowWatched;
  /** Which cut they watched, when they said. One of the FILM_CUTS ids in lib/config.ts. */
  cut?: FilmCut;
  /** A note on the version, in their own words: "4K restoration, live score". */
  versionNote?: string;
  /** Where they saw it, in their own words, such as a cinema's name. */
  where?: string;
  /** Who they saw it with, in their own words. Only they ever see this. See detailsForOthers in lib/logs/log.ts. */
  watchedWith?: string;
  /** True when they stopped watching before the end. It then counts toward no score. */
  didNotFinish?: boolean;
  /** True when only they can see this log: the film, the date, the rating and the review. */
  onlyMe?: boolean;
};
