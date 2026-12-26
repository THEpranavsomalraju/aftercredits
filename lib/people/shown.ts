import type { Route } from "next";
import { z } from "zod";
import { EVERYONE_MAX_PAGES, PEOPLE_SEARCH_MAX_CHARS, PEOPLE_SEARCH_MAX_PAGES, PEOPLE_SEARCH_MIN_CHARS, SHARED_MAX_PAGES } from "@/lib/config";
import { cursorSchema } from "@/lib/reviews/wire";
import { usernameSchema } from "@/lib/profile/username";

// Another person, as anyone but them is shown them: who they are, their logs and their reviews. These are the
// shapes that leave the server, for the profile at /@username and for the two routes under it:
// GET /api/v1/people/:username/logs and GET /api/v1/people/:username/reviews.
//
// NOTHING A PERSON KEEPS TO THEMSELVES HAS A PLACE IN THESE SHAPES. No log that is "only me" and no review kept
// private is ever built into one, and no shape has who they watched with, their tags, where they watched or the
// details line. A person is named by username: nobody's account id is here.

/**
 * The address of a person's profile, and of a screen under it: "/@mara" and "/@mara/log". The pages themselves
 * are at /people/<username>, which the "@" address is rewritten to (next.config.ts).
 */
export function personAddress(username: string, screen?: "log" | "shared"): Route {
  return `/@${username}${screen ? `/${screen}` : ""}` as Route;
}

/** A person's log narrowed to the films watched in one year. */
export function personLogAddress(username: string, year?: number): Route {
  return (year === undefined ? personAddress(username, "log") : `${personAddress(username, "log")}?year=${year}`) as Route;
}

/** One of a person's public lists, at its own screen: "/@mara/lists/<id>". */
export function personListAddress(username: string, listId: string): Route {
  return `${personAddress(username)}/lists/${listId}` as Route;
}

/** Everything the reader and a person both rated, a page at a time: "/@mara/shared?page=2". */
export function personSharedAddress(username: string, page = 1): Route {
  return (page <= 1 ? personAddress(username, "shared") : `${personAddress(username, "shared")}?page=${page}`) as Route;
}

/** Who a person is, as their profile says it to someone else. */
export type PersonShown = {
  username: string;
  displayName: string;
  /** The name of their profile picture (lib/profile/picture-wire.ts). Left out when they have none. */
  picture?: string;
  pronouns: string | null;
  about: string | null;
  link: string | null;
  /** How many films they have logged where others can see. Null when they turned "Show my counts" off. */
  filmsLogged: number | null;
};

/** The little of a film that a row or a poster draws. All of it came from TMDB. */
const shownFilmSchema = z.object({
  /** The film as the pages know it: "tmdb-27205". */
  filmId: z.string(),
  title: z.string(),
  year: z.number().optional(),
  director: z.string().optional(),
  poster: z.string().optional(),
  accent: z.string().optional(),
});

/** One of a person's logs, as someone else is shown it. */
export const publicLogSchema = z.object({
  id: z.string(),
  film: shownFilmSchema,
  /** The day they watched it. Missing when a file did not say. */
  watchedOn: z.string().optional(),
  rating: z.number().optional(),
  didNotFinish: z.boolean(),
  rewatch: z.boolean(),
  /** True when the log has a review the reader may read, at /reviews/<id>. */
  reviewed: z.boolean(),
});
export type PublicLog = z.infer<typeof publicLogSchema>;

/** One of a person's reviews, as someone else is shown it on their profile. */
export const personReviewSchema = z.object({
  /** The id of the review, which is the id of its log. */
  id: z.string(),
  film: shownFilmSchema,
  rating: z.number().optional(),
  text: z.string(),
  spoilers: z.boolean(),
  watchedOn: z.string().optional(),
  rewatch: z.boolean(),
  didNotFinish: z.boolean(),
});
export type PersonReview = z.infer<typeof personReviewSchema>;

/** A year a person watched films in. `films` is null when they turned "Show my counts" off. */
export type PersonLogYear = { year: number; films: number | null };

/** What GET /people/:username/logs answers: one page, newest watch day first, and what to ask for the next page with. Null on the last. */
export const personLogsAnswerSchema = z.object({ logs: z.array(publicLogSchema), next: z.string().nullable() });
export type PersonLogsAnswer = z.infer<typeof personLogsAnswerSchema>;

/** What GET /people/:username/reviews answers. */
export const personReviewsAnswerSchema = z.object({ reviews: z.array(personReviewSchema), next: z.string().nullable() });
export type PersonReviewsAnswer = z.infer<typeof personReviewsAnswerSchema>;

/** The person in the address. Text that could never be a username is answered as a username nobody has. */
export const personSchema = z.object({ username: usernameSchema });

/** `?year=` on a person's log: four digits, from the year 1000 on. */
export const logYearSchema = z
  .string()
  .regex(/^[1-9]\d{3}$/)
  .transform(Number);

/** What GET /people/:username/logs is sent beside the address: where the page before ended, and a year to narrow to. */
export const personLogsAskedSchema = z.object({ after: cursorSchema.optional(), year: logYearSchema.optional() });

/** What GET /people/:username/reviews is sent beside the address. */
export const personReviewsAskedSchema = z.object({ after: cursorSchema.optional() });

// "You and them" (#297): what the reader and one other person both rated. It is only ever worked out between
// the person asking and the person named, and only from logs that neither keeps to themselves.

/** A film on a shelf of "You and them". `tmdbId` is there so the film can be saved to Want to watch. */
const sharedFilmShownSchema = shownFilmSchema.omit({ director: true }).extend({ tmdbId: z.number() });

/** A film both rated: the reader's rating, the other person's, and their review of it when the reader may read one. */
export const sharedFilmSchema = z.object({
  film: sharedFilmShownSchema,
  yours: z.number(),
  theirs: z.number(),
  /** Their review of it, at /reviews/<id>. Missing when there is none the reader may read. */
  reviewId: z.string().optional(),
});
export type SharedFilm = z.infer<typeof sharedFilmSchema>;

/** A film the other person rated highly and the reader has not logged. */
export const lovedFilmSchema = z.object({ film: sharedFilmShownSchema, theirs: z.number() });
export type LovedFilm = z.infer<typeof lovedFilmSchema>;

/**
 * What GET /people/:username/shared answers without `?page=`: how many films both rated, and the first few of
 * each group. Never a percentage or a score of how alike two people are.
 */
export const sharedAnswerSchema = z.object({
  /** How many films both have rated. */
  total: z.number(),
  /** Films both rated SHARED_LOVED_MIN_RATING or more, the highest rated first, and how many there are in all. */
  bothLoved: z.array(sharedFilmSchema),
  bothLovedTotal: z.number(),
  /** Films they rated that highly and the reader has not logged. */
  newToYou: z.array(lovedFilmSchema),
  /** Films whose two ratings are SHARED_DISAGREE_MIN_STARS or more apart, the furthest apart first, and how many in all. */
  disagree: z.array(sharedFilmSchema),
  disagreeTotal: z.number(),
});
export type SharedAnswer = z.infer<typeof sharedAnswerSchema>;

/** What GET /people/:username/shared?page=N answers: one page of every film both rated, in alphabetical order. */
export const sharedPageAnswerSchema = z.object({
  total: z.number(),
  page: z.number(),
  /** How many pages there are. */
  pages: z.number(),
  films: z.array(sharedFilmSchema),
});
export type SharedPageAnswer = z.infer<typeof sharedPageAnswerSchema>;

/** `?page=` of the shared films: a whole number from 1. */
export const sharedPageSchema = z
  .string()
  .regex(/^[1-9]\d{0,5}$/)
  .transform(Number)
  .pipe(z.number().max(SHARED_MAX_PAGES));

/** What GET /people/:username/shared is sent beside the address. */
export const sharedAskedSchema = z.object({ page: sharedPageSchema.optional() });

// The People page (#297): what the people a reader follows watched lately, people reached through a film, and
// the search for a person (#290). The same promise holds: nothing a person keeps to themselves has a place here.

/** A person as a row names them. `picture` is the name of their profile picture (lib/profile/picture-wire.ts), left out when they have none. */
export const personNamedSchema = z.object({ username: z.string(), displayName: z.string(), picture: z.string().optional() });
export type PersonNamed = z.infer<typeof personNamedSchema>;

/**
 * One watch as "Lately" shows it: a log someone else may be shown, and whose it is. `opening` is the first line
 * of their review, there only when the reader may read the review and it is not marked as a spoiler.
 */
export const watchSchema = publicLogSchema.extend({ by: personNamedSchema, opening: z.string().optional() });
export type Watch = z.infer<typeof watchSchema>;

/** What GET /people/lately answers: one page, newest watch day first, and what to ask for the next page with. Null on the last. */
export const latelyAnswerSchema = z.object({ watches: z.array(watchSchema), next: z.string().nullable() });
export type LatelyAnswer = z.infer<typeof latelyAnswerSchema>;

/** What GET /people/lately is sent: one followed person to narrow to, and where the page before ended. */
export const latelyAskedSchema = z.object({ by: usernameSchema.optional(), after: cursorSchema.optional() });

/** A film the reader loved, and a few people they do not follow who rated it highly too. */
export type ThroughFilm = {
  film: PublicLog["film"];
  people: (PersonNamed & {
    rating: number;
    /** The first line of their review of it, when they published one that is not marked as a spoiler. */
    opening?: string;
    /** Their review of it, at /reviews/<id>, when the reader may read one. */
    reviewId?: string;
  })[];
};

/** A person a search found, and whether the reader follows them. Only the reader is ever told that. */
export const foundPersonSchema = personNamedSchema.extend({ following: z.boolean() });
export type FoundPerson = z.infer<typeof foundPersonSchema>;

/** What GET /people/search answers: one page of people, in alphabetical order, and whether there is another. */
export const peopleSearchAnswerSchema = z.object({ people: z.array(foundPersonSchema), more: z.boolean() });
export type PeopleSearchAnswer = z.infer<typeof peopleSearchAnswerSchema>;

/** What was typed, as the search reads it. An "@" in front means usernames only, and is not part of the text. */
export type PeopleSearch = { text: string; usernamesOnly: boolean };

/** The text of a search as it was typed, or null when it is too short or too long to ask with. The page and the route both read it with this. */
export function readPeopleSearch(typed: string): PeopleSearch | null {
  const trimmed = typed.trim();
  const usernamesOnly = trimmed.startsWith("@");
  const text = usernamesOnly ? trimmed.slice(1).trim() : trimmed;
  if (text.length < PEOPLE_SEARCH_MIN_CHARS || text.length > PEOPLE_SEARCH_MAX_CHARS) return null;
  return { text, usernamesOnly };
}

/** What GET /people/search is sent: `?q=` and, past the first page, `?page=`. */
export const peopleSearchAskedSchema = z.object({
  q: z
    .string()
    // Room for the "@" and the spaces around what was typed. The text itself is measured below.
    .max(PEOPLE_SEARCH_MAX_CHARS * 2)
    .transform((typed, context): PeopleSearch => {
      const asked = readPeopleSearch(typed);
      if (asked) return asked;
      context.issues.push({ code: "custom", input: typed });
      return z.NEVER;
    }),
  page: z.coerce.number().int().min(1).max(PEOPLE_SEARCH_MAX_PAGES).default(1),
});

// Everyone on Halation (#367): the list on the People page, and GET /people/everyone.

/** The People page with everyone on Halation in place of "Lately". */
export const EVERYONE_ADDRESS = "/people?show=everyone" as Route;

/** What GET /people/everyone answers: one page of people, the newest account first, and whether there is another. */
export const everyoneAnswerSchema = peopleSearchAnswerSchema;
export type EveryoneAnswer = z.infer<typeof everyoneAnswerSchema>;

/**
 * What GET /people/everyone is sent: `?page=`, past the first page. Only digits are a page, so "1.5", "1e2" and
 * an empty `?page=` are refused.
 */
export const everyoneAskedSchema = z.object({
  page: z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .transform(Number)
    .pipe(z.number().max(EVERYONE_MAX_PAGES))
    .default(1),
});

/** "Blocked" on the reader's own Account screen: where a block is seen and taken back. */
export const BLOCKED_ADDRESS = "/profile/account#blocked" as Route;
