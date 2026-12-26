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
  /** `picture` is the name of the writer's profile picture (lib/profile/picture-wire.ts), left out when they have none. */
  author: z.object({ username: z.string(), displayName: z.string(), picture: z.string().optional() }),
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
  /**
   * True when the person asking follows the writer, and left out when they do not. It is about the asker's own
   * follows and nobody else's: no answer says that anyone else follows a writer, or how many people do.
   */
  followed: z.literal(true).optional(),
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

/** The id of the part of a film's page that holds both tabs. An address that ends in `#reviews` opens the page there. */
export const REVIEWS_SECTION_ID = "reviews";

/**
 * The address of one tab of what is written about a film, from the address of the film's page ("/films/tmdb-27205").
 * It names the section, so the page opens on the reviews and not at its top, and the tab when that is Thoughts.
 */
export function reviewsAddress(filmPage: string, tab: ReviewTab = "reviews"): string {
  return `${filmPage}${tab === "thoughts" ? "?tab=thoughts" : ""}#${REVIEWS_SECTION_ID}`;
}

/**
 * The two orders of the Reviews tab. "reader" is the order made for the person reading: writers they follow
 * first, then everyone else, each newest first. "newest" is plain newest first. Thoughts are always newest first.
 */
export type ReviewOrder = "reader" | "newest";

/** `?order=` on the reviews route. Only "newest" is ever sent: with nothing said, the order is the reader's. */
const orderSchema = z.literal("newest");

/** What GET /films/:filmId/reviews answers: one page, and what to ask for the next page with. Null on the last. */
export const reviewsAnswerSchema = z.object({ reviews: z.array(publicReviewSchema), next: z.string().nullable() });

export type ReviewsAnswer = z.infer<typeof reviewsAnswerSchema>;

/** What GET /reviews/:id answers. `mine` is true when the person asking wrote it. `tab` is where it sits on its film's page. */
export const reviewAnswerSchema = z.object({ review: publicReviewSchema, mine: z.boolean(), tab: reviewTabSchema });

export type ReviewAnswer = z.infer<typeof reviewAnswerSchema>;

/** Where a page of reviews ended: the last review's watch day, the moment its log was made, and its id. */
export type ReviewsCursor = { watchedOn: string | null; madeAt: string; id: string };

/**
 * Where a page ended in the reader's order: the same, and whether the reader followed that last review's writer
 * when the page was read. It is what says the pages before were in the reader's order.
 */
export type ReaderOrderCursor = ReviewsCursor & { followed: boolean };

const NO_DAY = "-";
/** Stands between the parts. None of them can hold it. */
const BETWEEN = "~";
/** The first part of a cursor in the reader's order: the page ended among followed writers, or after them. */
const AMONG_FOLLOWED = "f";
const AFTER_FOLLOWED = "e";

/** A moment to the millionth of a second, as the database keeps it: "2026-12-22T19:30:00.123456Z". */
const MOMENT_SHAPE = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/;

const cursorParts = [
  // A review whose file did not say which day has "-" where the day goes.
  z.union([z.literal(NO_DAY), z.string().refine(isRealDay)]),
  z.string().refine((moment) => isRealDay(MOMENT_SHAPE.exec(moment)?.[1] ?? "")),
  idSchema,
] as const;
const cursorPartsSchema = z.tuple(cursorParts);
const readerOrderPartsSchema = z.tuple([z.enum([AMONG_FOLLOWED, AFTER_FOLLOWED]), ...cursorParts]);

/** The one string a page of reviews gives for the next page. Nothing reads inside it but the two schemas below. */
export function writeCursor(cursor: ReviewsCursor | ReaderOrderCursor): string {
  const place = [cursor.watchedOn ?? NO_DAY, cursor.madeAt, cursor.id];
  return ("followed" in cursor ? [cursor.followed ? AMONG_FOLLOWED : AFTER_FOLLOWED, ...place] : place).join(BETWEEN);
}

const dayOf = (watchedOn: string) => (watchedOn === NO_DAY ? null : watchedOn);

/** A cursor of the newest-first order inside the string, or null when it is not one we made. */
function readCursor(text: string): ReviewsCursor | null {
  const parts = cursorPartsSchema.safeParse(text.split(BETWEEN));
  if (!parts.success) return null;
  const [watchedOn, madeAt, id] = parts.data;
  return { watchedOn: dayOf(watchedOn), madeAt, id };
}

/** A cursor of the reader's order inside the string, or null when it is not one we made. */
function readReaderOrderCursor(text: string): ReaderOrderCursor | null {
  const parts = readerOrderPartsSchema.safeParse(text.split(BETWEEN));
  if (!parts.success) return null;
  const [group, watchedOn, madeAt, id] = parts.data;
  return { followed: group === AMONG_FOLLOWED, watchedOn: dayOf(watchedOn), madeAt, id };
}

/** A schema for `?after=`: a cursor we made, checked on the way back in. Anything else is refused. */
function cursorRead<Cursor>(read: (text: string) => Cursor | null) {
  return z.string().transform((text, context): Cursor => {
    const cursor = read(text);
    if (cursor) return cursor;
    context.issues.push({ code: "custom", input: text });
    return z.NEVER;
  });
}

/** `?after=` wherever logs are paged newest first: a person's logs and reviews, "Lately", and Thoughts. */
export const cursorSchema = cursorRead(readCursor);

/** `?after=` on a film's reviews: a cursor of either order. Which one it is says which order the next page is in. */
const filmReviewsCursorSchema = cursorRead((text): ReviewsCursor | ReaderOrderCursor | null => readReaderOrderCursor(text) ?? readCursor(text));

/** The film in the address of the reviews route: "tmdb-" and a TMDB id. Gives the TMDB id. */
const filmIdSchema = z
  .string()
  .regex(/^tmdb-[1-9]\d{0,8}$/)
  .transform((filmId) => Number(filmId.slice("tmdb-".length)))
  .pipe(tmdbIdSchema);

/**
 * Everything GET /films/:filmId/reviews is sent: the film in the address, which tab (Reviews when it is not
 * said), `order=newest` for plain newest first, and where the page before ended.
 *
 * A cursor already says which order its pages are in, so the next page is in that order. One that contradicts
 * the rest is refused: a cursor of the reader's order with `order=newest`, or with Thoughts, which has one order.
 */
export const reviewsRequestSchema = z
  .object({ filmId: filmIdSchema, tab: reviewTabSchema.default("reviews"), order: orderSchema.optional(), after: filmReviewsCursorSchema.optional() })
  .refine((asked) => !(asked.after && "followed" in asked.after && (asked.order === "newest" || asked.tab === "thoughts")));

/** Everything GET /reviews/:id is sent. */
export const reviewRequestSchema = z.object({ id: idSchema });
