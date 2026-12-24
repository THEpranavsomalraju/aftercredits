import { z } from "zod";
import { cutSchema, howWatchedSchema } from "@/lib/logs/log";
import { idSchema, isRealDay, tmdbIdSchema } from "@/lib/logs/wire";

// What the two routes that read other people's reviews take and answer:
// GET /api/v1/films/:filmId/reviews and GET /api/v1/reviews/:id. The routes and the film page share it.

/**
 * A review as another person may read it. This is everything about a log that leaves the server for anyone
 * but its writer. Who they watched with, their tags, and whether anything is private are never part of it.
 */
export const publicReviewSchema = z.object({
  /** The id of the review, which is the id of its log. */
  id: z.string(),
  /** The film it is about, as the pages know a film: "tmdb-27205". */
  filmId: z.string(),
  author: z.object({ username: z.string(), displayName: z.string() }),
  /** Missing only when they did not finish the film and chose not to rate it. */
  rating: z.number().optional(),
  text: z.string(),
  spoilers: z.boolean(),
  /** The day they watched it. Missing when a file did not say. */
  watchedOn: z.string().optional(),
  howWatched: howWatchedSchema.optional(),
  cut: cutSchema.optional(),
  versionNote: z.string().optional(),
  where: z.string().optional(),
  rewatch: z.boolean(),
  didNotFinish: z.boolean(),
});

export type PublicReview = z.infer<typeof publicReviewSchema>;

/**
 * The two tabs of what is written about a film (#44). "reviews": the review check found all three things it
 * looks for, or has not answered about these words yet. "thoughts": it answered, and did not find all three.
 * Which one a review sits in is SITS_IN_THOUGHTS in lib/reviews/check/standing.ts. The word is in a film
 * page's address as `?tab=`, so a link can point at Thoughts.
 */
export const REVIEW_TABS = ["reviews", "thoughts"] as const;
export const reviewTabSchema = z.enum(REVIEW_TABS);
export type ReviewTab = z.infer<typeof reviewTabSchema>;

/** The tab an address names. Anything that is not "thoughts", or nothing at all, is Reviews. */
export function reviewTabFrom(sent: unknown): ReviewTab {
  return sent === "thoughts" ? "thoughts" : "reviews";
}

/** What GET /films/:filmId/reviews answers: one page, and what to ask for the next page with. Null on the last. */
export const reviewsAnswerSchema = z.object({ reviews: z.array(publicReviewSchema), next: z.string().nullable() });

export type ReviewsAnswer = z.infer<typeof reviewsAnswerSchema>;

/** What GET /reviews/:id answers. `mine` is true when the person asking wrote it. `tab` is where it sits on its film's page. */
export const reviewAnswerSchema = z.object({ review: publicReviewSchema, mine: z.boolean(), tab: reviewTabSchema });

export type ReviewAnswer = z.infer<typeof reviewAnswerSchema>;

/** Where a page of reviews ended: the last review's watch day, the moment its log was made, and its id. */
export type ReviewsCursor = { watchedOn: string | null; madeAt: string; id: string };

const NO_DAY = "-";
/** Stands between the three parts. None of them can hold it. */
const BETWEEN = "~";

/** A moment to the millionth of a second, as the database keeps it: "2026-12-22T19:30:00.123456Z". */
const MOMENT_SHAPE = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/;

const cursorPartsSchema = z.tuple([
  // A review whose file did not say which day has "-" where the day goes.
  z.union([z.literal(NO_DAY), z.string().refine(isRealDay)]),
  z.string().refine((moment) => isRealDay(MOMENT_SHAPE.exec(moment)?.[1] ?? "")),
  idSchema,
]);

/** The one string a page of reviews gives for the next page. Nothing reads inside it but readCursor. */
export function writeCursor(cursor: ReviewsCursor): string {
  return [cursor.watchedOn ?? NO_DAY, cursor.madeAt, cursor.id].join(BETWEEN);
}

/** The cursor inside the string, or null when it is not one we made. */
function readCursor(text: string): ReviewsCursor | null {
  const parts = cursorPartsSchema.safeParse(text.split(BETWEEN));
  if (!parts.success) return null;
  const [watchedOn, madeAt, id] = parts.data;
  return { watchedOn: watchedOn === NO_DAY ? null : watchedOn, madeAt, id };
}

/** `?after=` on the reviews route: a cursor we made, checked on the way back in. Anything else is refused. */
export const cursorSchema = z.string().transform((text, context): ReviewsCursor => {
  const cursor = readCursor(text);
  if (cursor) return cursor;
  context.issues.push({ code: "custom", input: text });
  return z.NEVER;
});

/** The film in the address of the reviews route: "tmdb-" and a TMDB id. Gives the TMDB id. */
const filmIdSchema = z
  .string()
  .regex(/^tmdb-[1-9]\d{0,8}$/)
  .transform((filmId) => Number(filmId.slice("tmdb-".length)))
  .pipe(tmdbIdSchema);

/**
 * Everything GET /films/:filmId/reviews is sent: the film in the address, which tab (Reviews when it is not
 * said), and where the page before ended.
 */
export const reviewsRequestSchema = z.object({ filmId: filmIdSchema, tab: reviewTabSchema.default("reviews"), after: cursorSchema.optional() });

/** Everything GET /reviews/:id is sent. */
export const reviewRequestSchema = z.object({ id: idSchema });
