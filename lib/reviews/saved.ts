import "server-only";
import { and, eq, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import {
  HOME_FOLLOWED_REVIEWS_READ,
  HOME_REVIEWS_PER_PERSON,
  HOME_REVIEWS_SHOWN,
  HOME_WRITTEN_LATELY_DAYS,
  HOME_WRITTEN_LATELY_READ,
  HOME_WRITTEN_LATELY_SHOWN,
  MORE_FROM_WRITER_COUNT,
  REVIEWS_PAGE_SIZE,
} from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { blocks, films, follows, logs, profiles } from "@/lib/db/schema";
import { cutSchema, howWatchedSchema } from "@/lib/logs/log";
import { filmIdForTmdb } from "@/lib/logs/mine";
import { REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { PICTURE_OF_PERSON } from "@/lib/profile/picture-saved";
import { displayNameFrom } from "@/lib/profile/random-username";
import { SITS_IN_THOUGHTS } from "./check/standing";
import { writeCursor, type PublicReview, type ReaderOrderCursor, type ReviewOrder, type ReviewsCursor, type ReviewTab } from "./wire";

// Other people's reviews, read from the database. A review is the words on a log, and its id is the log's id.
//
// Every function takes the reader's id, the one requireUser() gave. What a reader may see is decided in one
// place, mayRead below, on top of REVIEW_IS_PUBLIC in lib/logs/saved.ts. A review a reader may not see is
// answered exactly like one that does not exist: the same query runs, and it finds no row.
//
// Nothing here is kept in a cache, so a review that is made private, removed or blocked is gone from the very
// next request. And nothing here asks TMDB: a film we have no row for has no reviews.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/**
 * True when this watch was not the writer's first, as anyone may know it: the file said so, or the same writer
 * has an earlier log of the film that is itself not "only me". A private earlier log is never counted, because
 * "Rewatch" on the public one would tell a reader that the private one exists.
 *
 * "Earlier" is the rule the writer's own screens use (rewatchIds in lib/logs/mine.ts): a log with no day is
 * earlier than any day, and two logs of the same day are not rewatches of each other.
 */
export const REWATCH_AS_OTHERS_SEE_IT = sql<boolean>`(
  ${logs.rewatch} or exists (
    select 1 from ${logs} as earlier
    where earlier.user_id = ${logs.userId} and earlier.film_id = ${logs.filmId} and not earlier.only_me
      and ${logs.watchedOn} is not null and (earlier.watched_on is null or earlier.watched_on < ${logs.watchedOn})
  )
)`;

/**
 * THE ONLY COLUMNS OF A LOG THAT ANOTHER PERSON EVER GETS. It has no watched_with, tags, import_id, only_me or
 * review_private, and nothing of the writer but the two names on their profile and the name of their picture. Both queries below select
 * exactly this, so a column that is not here cannot leak.
 */
export const PUBLIC_REVIEW_COLUMNS = {
  id: logs.id,
  tmdbId: films.tmdbId,
  username: profiles.username,
  displayName: profiles.displayName,
  picture: PICTURE_OF_PERSON,
  rating: logs.rating,
  review: logs.review,
  spoilers: logs.spoilers,
  watchedOn: logs.watchedOn,
  howWatched: logs.howWatched,
  cut: logs.cut,
  versionNote: logs.versionNote,
  place: logs.place,
  rewatch: REWATCH_AS_OTHERS_SEE_IT,
  didNotFinish: logs.didNotFinish,
  // To the millionth of a second, which is how exactly the database keeps it. The next page starts after this
  // very moment, so a rounded one would skip or repeat a review.
  madeAt: sql<string>`to_char(${logs.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};

type PublicReviewRow = Pick<
  typeof logs.$inferSelect,
  "id" | "rating" | "review" | "spoilers" | "watchedOn" | "howWatched" | "cut" | "versionNote" | "place" | "didNotFinish"
> & { tmdbId: number | null; username: string | null; displayName: string | null; picture: string | null; rewatch: boolean; madeAt: string; followed?: boolean };

/** A row as the review another person reads. The one function that builds it, for both routes and both pages. */
export function toPublicReview(row: PublicReviewRow): PublicReview {
  // Only the writer's own review can be read while they have no username yet.
  const username = row.username ?? "";
  return {
    id: row.id,
    // Both queries leave out a film with no TMDB id, so there is always one.
    filmId: filmIdForTmdb(row.tmdbId ?? 0),
    author: { username, displayName: row.displayName ?? displayNameFrom(username), ...(row.picture && { picture: row.picture }) },
    // The numeric column comes back as text.
    ...(row.rating !== null && { rating: Number(row.rating) }),
    text: row.review,
    spoilers: row.spoilers,
    ...(row.watchedOn !== null && { watchedOn: row.watchedOn }),
    // An id that is no longer in lib/config.ts is left out, so the rest of the review can still be read.
    ...(row.howWatched !== null && { howWatched: howWatchedSchema.safeParse(row.howWatched).data }),
    ...(row.cut !== null && { cut: cutSchema.safeParse(row.cut).data }),
    ...(row.versionNote && { versionNote: row.versionNote }),
    ...(row.place && { where: row.place }),
    rewatch: row.rewatch,
    didNotFinish: row.didNotFinish,
    // Only ever about the reader's own follows (followedBy below), and only said when it is true.
    ...(row.followed && { followed: true as const }),
  };
}

/**
 * WHO MAY READ A REVIEW THAT IS NOT THEIR OWN. The review is public (REVIEW_IS_PUBLIC), its writer has a
 * username, and neither of the two has blocked the other.
 */
function mayRead(readerId: string): SQL {
  const blocked = sql`exists (
    select 1 from ${blocks}
    where (${blocks.blockerId} = ${readerId} and ${blocks.blockedId} = ${logs.userId})
       or (${blocks.blockerId} = ${logs.userId} and ${blocks.blockedId} = ${readerId})
  )`;
  return sql`(${REVIEW_IS_PUBLIC} and ${profiles.username} is not null and not ${blocked})`;
}

/** The tab a review sits in, as a word. See SITS_IN_THOUGHTS: with no answers about its words, a review sits in Reviews. */
const TAB = sql<ReviewTab>`case when ${SITS_IN_THOUGHTS} then 'thoughts' else 'reviews' end`;

/**
 * The reviews of one film that this reader may read, in one tab. The two tabs between them hold every review
 * the reader may read, each exactly once: nothing is left out of both.
 */
function readableReviewsOf(tmdbId: number, readerId: string, tab: ReviewTab): SQL | undefined {
  return and(eq(films.tmdbId, tmdbId), mayRead(readerId), tab === "thoughts" ? SITS_IN_THOUGHTS : sql`not ${SITS_IN_THOUGHTS}`);
}

/** The reviews that come after the one a page ended on, in the order of publicReviewsOf. A person's logs page the same way (lib/people/profile.ts). */
export function after(cursor: ReviewsCursor): SQL {
  const later = sql`(${logs.createdAt}, ${logs.id}) < (${cursor.madeAt}::timestamptz, ${cursor.id}::uuid)`;
  // Reviews with no watch day come last, so after one of them come only more of them.
  if (cursor.watchedOn === null) return sql`(${logs.watchedOn} is null and ${later})`;
  return sql`(
    ${logs.watchedOn} is null or ${logs.watchedOn} < ${cursor.watchedOn}::date
    or (${logs.watchedOn} = ${cursor.watchedOn}::date and ${later})
  )`;
}

/**
 * True when this reader follows the review's writer. It is asked of the reader's own follows only, by the id
 * requireUser() gave: nothing here reads who follows the reader, or what anyone else follows. A person cannot
 * follow themselves, so a reader's own review is never among the followed.
 */
function followedBy(readerId: string): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from ${follows}
    where ${follows.followerId} = ${readerId} and ${follows.followeeId} = ${logs.userId}
  )`;
}

/** Newest first: the newest watch day, then the newest made. Reviews with no watch day come last. */
const NEWEST_FIRST = [sql`${logs.watchedOn} desc nulls last`, sql`${logs.createdAt} desc`, sql`${logs.id} desc`];

/**
 * THE ORDER OF THE REVIEWS TAB FOR ONE READER (docs/PROJECT.md): writers the reader follows, then everyone
 * else, each newest first. It is worked out here, in the query, so that it holds across every page and not
 * only inside the one a browser has.
 *
 * CLOSEST TASTE GOES HERE AND IS NOT BUILT (#51). The decided order has a middle group, writers whose taste is
 * closest to the reader's, between the followed and everyone else. Matches are not stored yet, so there is no
 * such group and nothing stands in for it. When they are, it becomes a second key in `order`, a second part of
 * `after`, and one more thing the cursor carries (ReaderOrderCursor in lib/reviews/wire.ts).
 *
 * NOTHING ELSE MAY ORDER REVIEWS: not thanks, not how many people follow the writer.
 */
function readerOrder(readerId: string) {
  const followed = followedBy(readerId);
  return {
    order: [sql`${followed} desc`, ...NEWEST_FIRST],
    /**
     * The reviews that come after the one a page ended on. A page that ended among the followed is followed by
     * the rest of them and then by everyone else. One that ended after them is followed only by everyone else.
     *
     * Who is followed is asked again for every page, as it stands at that moment. See publicReviewsOf for what
     * that means when the reader follows or unfollows someone between two pages.
     */
    after: (cursor: ReaderOrderCursor): SQL =>
      cursor.followed ? sql`(not ${followed} or ${after(cursor)})` : sql`(not ${followed} and ${after(cursor)})`,
  };
}

export type PublicReviewsPage = {
  reviews: PublicReview[];
  /** What to ask for the next page with. Null when this page is the last. */
  next: string | null;
};

/**
 * One page of one tab of a film's reviews as this reader may read them, REVIEWS_PAGE_SIZE at a time. The film is
 * named by its TMDB id. A film we have no row for has none.
 *
 * Reviews come in the reader's order (readerOrder above) unless `order` is "newest". Thoughts are always newest
 * first. A page after the first is in the order its cursor was made in. Every review says whether the reader
 * follows its writer, in either order and either tab.
 *
 * WHEN THE READER FOLLOWS OR UNFOLLOWS SOMEONE BETWEEN TWO PAGES, the next page is what comes after the cursor
 * in the order as it now stands. No page fails and none comes back empty for that reason. A review whose writer
 * changed group may be met a second time (unfollowed after their review was shown among the followed) or not at
 * all (followed after the followed were already passed) until the film is opened again, which gives the new
 * order from the top. The film page drops one it already shows (components/film-reviews.tsx).
 *
 * The reader's own public reviews are among them. Their private ones never are: those come from /me/logs.
 */
export async function publicReviewsOf(
  tmdbId: number,
  readerId: string,
  tab: ReviewTab,
  asked: { order?: ReviewOrder; after?: ReviewsCursor | ReaderOrderCursor } = {},
): Promise<PublicReviewsPage> {
  const cursor = asked.after;
  // A cursor says which order its pages are in. With none, it is the reader's order unless newest was asked for.
  const forReader = tab === "reviews" && (cursor ? "followed" in cursor : asked.order !== "newest");
  const inReaderOrder = readerOrder(readerId);
  const afterCursor = cursor && ("followed" in cursor ? inReaderOrder.after(cursor) : after(cursor));

  const rows = await getDatabase()
    .select({ ...PUBLIC_REVIEW_COLUMNS, followed: followedBy(readerId) })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(readableReviewsOf(tmdbId, readerId, tab), afterCursor))
    .orderBy(...(forReader ? inReaderOrder.order : NEWEST_FIRST))
    // One more than a page holds. It says whether there is a next page, and is not given out.
    .limit(REVIEWS_PAGE_SIZE + 1);

  const page = rows.slice(0, REVIEWS_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    reviews: page.map(toPublicReview),
    next:
      rows.length > page.length
        ? writeCursor({ watchedOn: last.watchedOn, madeAt: last.madeAt, id: last.id, ...(forReader && { followed: last.followed }) })
        : null,
  };
}

/** How many reviews of a film this reader may read, in each tab. */
export async function countPublicReviews(tmdbId: number, readerId: string): Promise<Record<ReviewTab, number>> {
  const [counts] = await getDatabase()
    .select({
      reviews: sql`count(*) filter (where not ${SITS_IN_THOUGHTS})`.mapWith(Number),
      thoughts: sql`count(*) filter (where ${SITS_IN_THOUGHTS})`.mapWith(Number),
    })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(eq(films.tmdbId, tmdbId), mayRead(readerId)));
  return counts;
}

/**
 * Which of this reader's own public reviews of a film sit in Thoughts, as log ids. The film page draws a
 * reader's own review from their log, and this says which tab to draw it in. It is about the reader's own
 * logs and nobody else's.
 */
export async function myThoughtsOf(tmdbId: number, readerId: string): Promise<string[]> {
  const rows = await getDatabase()
    .select({ id: logs.id })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .where(and(eq(films.tmdbId, tmdbId), eq(logs.userId, readerId), REVIEW_IS_PUBLIC, SITS_IN_THOUGHTS));
  return rows.map((row) => row.id);
}

export type ReviewWithFilm = {
  review: PublicReview;
  /** The little of its film that a row naming it draws. All of it is public: it came from TMDB. */
  film: { title: string; year: number | null; posterPath: string | null; accentHex: string | null };
};

/**
 * A few more reviews by one writer that this reader may read, newest first as in publicReviewsOf, for "More
 * from" on the review page: up to MORE_FROM_WRITER_COUNT, and never the review the page is showing (`exceptId`).
 *
 * The writer is named by their username, which the reader already has from a review they could read. So this
 * can only ever say what the film pages already say. It goes through mayRead like every other read here: a
 * private or removed review, and any review of a writer who blocked the reader or whom the reader blocked, is not found.
 */
export async function moreReviewsBy(username: string, exceptId: string, readerId: string): Promise<ReviewWithFilm[]> {
  const rows = await getDatabase()
    .select({
      ...PUBLIC_REVIEW_COLUMNS,
      filmTitle: films.title,
      filmYear: films.year,
      filmPosterPath: films.posterPath,
      filmAccentHex: films.accentHex,
    })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(eq(profiles.username, username), ne(logs.id, exceptId), isNotNull(films.tmdbId), mayRead(readerId)))
    .orderBy(...NEWEST_FIRST)
    .limit(MORE_FROM_WRITER_COUNT);

  return rows.map(({ filmTitle, filmYear, filmPosterPath, filmAccentHex, ...review }) => ({
    review: toPublicReview(review),
    film: { title: filmTitle, year: filmYear, posterPath: filmPosterPath, accentHex: filmAccentHex },
  }));
}

export type ReviewForReader = {
  review: PublicReview;
  /** True when the reader wrote it. Then it may be one that nobody else can read. */
  mine: boolean;
  /** The tab it sits in on its film's page. */
  tab: ReviewTab;
};

/**
 * One review, when it is the reader's own or one they may read. Null for anything else, and nothing tells a
 * review that is private, removed, blocked or by a writer with no username from one that was never written:
 * each is the same one query finding no row.
 */
export async function reviewFor(id: string, readerId: string): Promise<ReviewForReader | null> {
  const [row] = await getDatabase()
    .select({ ...PUBLIC_REVIEW_COLUMNS, mine: sql<boolean>`${logs.userId} = ${readerId}`, tab: TAB })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(and(eq(logs.id, id), isNotNull(films.tmdbId), or(eq(logs.userId, readerId), mayRead(readerId))));
  if (!row) return null;

  const { mine, tab, ...review } = row;
  return { review: toPublicReview(review), mine, tab };
}

/**
 * The day a review is from, for the home page: the day the film was watched, and for a log made on the site
 * with no watch day, the day it was made. A log a file brought with no day has none, so years of reviews
 * imported in one minute are never "lately".
 */
const REVIEW_DAY = sql<string | null>`coalesce(${logs.watchedOn}, case when ${logs.importId} is null then (${logs.createdAt} at time zone 'UTC')::date end)`;
const REVIEW_DAY_NEWEST_FIRST = [sql`${REVIEW_DAY} desc nulls last`, sql`${logs.createdAt} desc`, sql`${logs.id} desc`];

const WITH_FILM_COLUMNS = {
  ...PUBLIC_REVIEW_COLUMNS,
  filmTitle: films.title,
  filmYear: films.year,
  filmPosterPath: films.posterPath,
  filmAccentHex: films.accentHex,
};

type WithFilmRow = Parameters<typeof toPublicReview>[0] & { filmTitle: string; filmYear: number | null; filmPosterPath: string | null; filmAccentHex: string | null };

function toReviewWithFilm({ filmTitle, filmYear, filmPosterPath, filmAccentHex, ...review }: WithFilmRow): ReviewWithFilm {
  return { review: toPublicReview(review), film: { title: filmTitle, year: filmYear, posterPath: filmPosterPath, accentHex: filmAccentHex } };
}

/** The first `perPerson` of each writer's reviews, in the order given, and no more than `atMost` in all. */
function fewEach(reviews: ReviewWithFilm[], perPerson: number, atMost: number): ReviewWithFilm[] {
  const shown = new Map<string, number>();
  return reviews
    .filter(({ review }) => {
      const before = shown.get(review.author.username) ?? 0;
      shown.set(review.author.username, before + 1);
      return before < perPerson;
    })
    .slice(0, atMost);
}

/**
 * "What they wrote" on the home page (#345): the newest reviews by the people this reader follows, at most
 * HOME_REVIEWS_PER_PERSON by one writer and HOME_REVIEWS_SHOWN in all, out of the newest HOME_FOLLOWED_REVIEWS_READ.
 *
 * Whose reviews these are is decided by the reader's own follows, and every one goes through mayRead: a private
 * or removed review, and any review of a writer a block stands between, is not found. An unfollow and a block
 * are in force from the next request. A reader who follows nobody gets none.
 */
export async function reviewsByFollowed(readerId: string): Promise<ReviewWithFilm[]> {
  const rows = await getDatabase()
    .select(WITH_FILM_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .innerJoin(follows, and(eq(follows.followeeId, logs.userId), eq(follows.followerId, readerId)))
    .where(and(isNotNull(films.tmdbId), mayRead(readerId)))
    .orderBy(...REVIEW_DAY_NEWEST_FIRST)
    .limit(HOME_FOLLOWED_REVIEWS_READ);
  return fewEach(rows.map(toReviewWithFilm), HOME_REVIEWS_PER_PERSON, HOME_REVIEWS_SHOWN);
}

/**
 * "Written lately, across Halation" on the home page (#345): reviews anyone published in the last
 * HOME_WRITTEN_LATELY_DAYS days (REVIEW_DAY), newest first, one a writer, at most HOME_WRITTEN_LATELY_SHOWN.
 *
 * Only what sits in Reviews: nothing from Thoughts (SITS_IN_THOUGHTS). Never the reader's own, never one whose
 * id is in `except` (the page already shows those), and every one goes through mayRead, so blocks and private
 * reviews are left out as everywhere. Nobody is ranked: the order is the day and nothing else.
 */
export async function reviewsWrittenLately(readerId: string, except: readonly string[] = []): Promise<ReviewWithFilm[]> {
  const rows = await getDatabase()
    .select(WITH_FILM_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .innerJoin(profiles, eq(profiles.id, logs.userId))
    .where(
      and(
        isNotNull(films.tmdbId),
        ne(logs.userId, readerId),
        mayRead(readerId),
        sql`not ${SITS_IN_THOUGHTS}`,
        sql`${REVIEW_DAY} >= current_date - ${HOME_WRITTEN_LATELY_DAYS}::int`,
        // A day ahead of the server's own, for a person whose evening is already tomorrow there.
        sql`${REVIEW_DAY} <= current_date + 1`,
      ),
    )
    .orderBy(...REVIEW_DAY_NEWEST_FIRST)
    .limit(HOME_WRITTEN_LATELY_READ);
  const shown = new Set(except);
  return fewEach(rows.map(toReviewWithFilm).filter(({ review }) => !shown.has(review.id)), 1, HOME_WRITTEN_LATELY_SHOWN);
}
