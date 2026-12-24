import type { Route } from "next";
import { z } from "zod";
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
export function personAddress(username: string, screen?: "log"): Route {
  return `/@${username}${screen ? `/${screen}` : ""}` as Route;
}

/** A person's log narrowed to the films watched in one year. */
export function personLogAddress(username: string, year?: number): Route {
  return (year === undefined ? personAddress(username, "log") : `${personAddress(username, "log")}?year=${year}`) as Route;
}

/** Who a person is, as their profile says it to someone else. */
export type PersonShown = {
  username: string;
  displayName: string;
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
