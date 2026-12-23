import "server-only";
import { and, count, desc, eq, gt, inArray, isNotNull, not, sql, type SQL } from "drizzle-orm";
import { LOGS_API_PAGE_MAX_CHARS, LOGS_API_PAGE_SIZE, LOGS_MAX, TMDB_POSTER_SIZE } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction, type Transaction } from "@/lib/db";
import { films, imports, logs, peopleCredits, profiles } from "@/lib/db/schema";
import { ensureProfileRow } from "@/lib/profile/saved";
import { tmdbImageUrl } from "@/lib/tmdb/client";
import { filmRowsFor } from "./films";
import { cutSchema, howWatchedSchema } from "./log";
import { filmIdForTmdb, type MyLog } from "./mine";
import type { BatchAdd, BatchAnswer, BatchChange, LogBatch, LogChange, NewLog, NotSavedReason } from "./wire";

// A person's logs in the database. One row of the logs table is one viewing.
//
// Every function that reads or writes a person's logs takes that person's id first. It is the id requireUser()
// gave, never one the browser sent, and every statement here carries it. That is the whole permission check:
// a log that is not yours is not found, exactly like a log that does not exist.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

// ---------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------

/** A film's directors as one line, "Ana Reyes and Jun Sato", in billing order. Null when we know of none. */
const DIRECTORS = sql<string | null>`(
  select string_agg(${peopleCredits.name}, ' and ' order by ${peopleCredits.position})
  from ${peopleCredits}
  where ${peopleCredits.filmId} = ${films.id} and ${peopleCredits.role} = 'director'
)`;

/** What a log on the wire is built from: the log's own row, and the little of its film a row on screen needs. */
const LOG_COLUMNS = {
  id: logs.id,
  watchedOn: logs.watchedOn,
  rewatch: logs.rewatch,
  rating: logs.rating,
  review: logs.review,
  reviewPrivate: logs.reviewPrivate,
  spoilers: logs.spoilers,
  howWatched: logs.howWatched,
  cut: logs.cut,
  versionNote: logs.versionNote,
  place: logs.place,
  watchedWith: logs.watchedWith,
  didNotFinish: logs.didNotFinish,
  onlyMe: logs.onlyMe,
  tags: logs.tags,
  importId: logs.importId,
  createdAt: logs.createdAt,
  filmRowId: films.id,
  tmdbId: films.tmdbId,
  title: films.title,
  year: films.year,
  posterPath: films.posterPath,
  accentHex: films.accentHex,
  director: DIRECTORS,
};

type LogRow = Pick<typeof logs.$inferSelect, Extract<keyof typeof LOG_COLUMNS, keyof typeof logs.$inferSelect>> &
  Pick<typeof films.$inferSelect, "tmdbId" | "title" | "year" | "posterPath" | "accentHex"> & {
    filmRowId: string;
    director: string | null;
  };

/**
 * A row as the log the screens draw (MyLog in lib/logs/mine.ts). A column that is empty, and a choice that is
 * "no", is left out, exactly as the browser keeps a log. The columns go by the names the screens know:
 * review is `text`, place is `where`, review_private is `unpublished`, created_at is `loggedAt`.
 */
function toMyLog(row: LogRow): MyLog {
  return {
    id: row.id,
    film: {
      // The browser knows a film by its TMDB id. A made-up film has none, so it goes by its row.
      filmId: row.tmdbId === null ? row.filmRowId : filmIdForTmdb(row.tmdbId),
      ...(row.tmdbId !== null && { tmdbId: row.tmdbId }),
      title: row.title,
      ...(row.year !== null && { year: row.year }),
      ...(row.director && { director: row.director }),
      ...(row.posterPath && { poster: tmdbImageUrl(row.posterPath, TMDB_POSTER_SIZE) }),
      ...(row.accentHex && { accent: row.accentHex }),
    },
    ...(row.watchedOn !== null && { watchedOn: row.watchedOn }),
    // The numeric column comes back as text.
    ...(row.rating !== null && { rating: Number(row.rating) }),
    text: row.review,
    // An id that is no longer in lib/config.ts is left out, so the rest of the log can still be read.
    ...(row.howWatched !== null && { howWatched: howWatchedSchema.safeParse(row.howWatched).data }),
    ...(row.cut !== null && { cut: cutSchema.safeParse(row.cut).data }),
    ...(row.versionNote && { versionNote: row.versionNote }),
    ...(row.place && { where: row.place }),
    ...(row.watchedWith && { watchedWith: row.watchedWith }),
    ...(row.didNotFinish && { didNotFinish: true as const }),
    ...(row.onlyMe && { onlyMe: true as const }),
    ...(row.spoilers && { spoilers: true as const }),
    ...(row.rewatch && { rewatch: true as const }),
    ...(row.tags.length > 0 && { tags: row.tags }),
    ...(row.reviewPrivate && { unpublished: true as const }),
    ...(row.importId !== null && { importId: row.importId }),
    // Postgres writes a moment as "2026-12-22 19:30:00+00". The screens read "2026-12-22T19:30:00.000Z".
    loggedAt: new Date(row.createdAt).toISOString(),
  };
}

/** One person's logs, in order of id. `which` narrows them further, and can never widen them to another person's. */
async function readLogs(database: DatabaseOrTransaction, userId: string, which: SQL | undefined): Promise<MyLog[]> {
  const rows = await database
    .select(LOG_COLUMNS)
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .where(and(eq(logs.userId, userId), which))
    .orderBy(logs.id);
  return rows.map(toMyLog);
}

/** One person's logs with these ids. An id that is someone else's, or nobody's, is simply not in the answer. */
async function readLogsById(database: DatabaseOrTransaction, userId: string, ids: string[]): Promise<MyLog[]> {
  return ids.length === 0 ? [] : readLogs(database, userId, inArray(logs.id, ids));
}

/**
 * How many of the next logs fit on one page, given how many characters each one's review has.
 * A page ends at LOGS_API_PAGE_SIZE logs or LOGS_API_PAGE_MAX_CHARS of review text, whichever comes first.
 * It always holds at least one log, or a log longer than the limit could never be read at all.
 */
export function logsOnPage(reviewChars: number[]): number {
  let logCount = 0;
  let chars = 0;
  for (const size of reviewChars) {
    if (logCount === LOGS_API_PAGE_SIZE) break;
    if (logCount > 0 && chars + size > LOGS_API_PAGE_MAX_CHARS) break;
    logCount++;
    chars += size;
  }
  return logCount;
}

export type LogsPage = {
  logs: MyLog[];
  /** The id to ask for the next page with. Null when this page is the last. */
  next: string | null;
  /** How many logs the person has in all. */
  total: number;
};

/** One page of the person's own logs, in order of id, starting after the log with the id `after`. */
export async function listLogs(userId: string, after?: string): Promise<LogsPage> {
  const database = getDatabase();
  const mine = eq(logs.userId, userId);
  const [{ total }] = await database.select({ total: count() }).from(logs).where(mine);

  // First only the ids and how long each review is, for one log more than a page holds, so the page can be
  // measured before any review is read. The extra log says whether there is a next page.
  const sizes = await database
    .select({ id: logs.id, chars: sql<number>`char_length(${logs.review})`.mapWith(Number) })
    .from(logs)
    .where(after === undefined ? mine : and(mine, gt(logs.id, after)))
    .orderBy(logs.id)
    .limit(LOGS_API_PAGE_SIZE + 1);
  const onPage = logsOnPage(sizes.map((size) => size.chars));
  if (onPage === 0) return { logs: [], next: null, total };

  const ids = sizes.slice(0, onPage).map((size) => size.id);
  const page = await readLogsById(database, userId, ids);
  return { logs: page, next: onPage < sizes.length ? ids[ids.length - 1] : null, total };
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

/**
 * Makes the person's profile row if it is missing, and holds it until the transaction ends. Every write that can
 * add a log starts here, so two of one person's writes never run at the same moment. That is what makes the
 * LOGS_MAX check true when two logs arrive together: the second waits, and then counts the first.
 */
async function holdPerson(transaction: Transaction, userId: string): Promise<void> {
  await ensureProfileRow(userId, transaction);
  await transaction.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).for("update");
}

/** A log to add: one from the log window, or one from a batch, which may carry the four things only a file has. */
type LogToAdd = Omit<BatchAdd, "rewatch" | "tags" | "importId" | "loggedAt"> &
  Partial<Pick<BatchAdd, "rewatch" | "tags" | "importId" | "loggedAt">>;

type NotSaved = { id: string; reason: NotSavedReason };

type Added = {
  /** The ids of the logs this added. */
  added: string[];
  /** The ids that were the person's own logs already. Those rows are left exactly as they are. */
  alreadyThere: string[];
  notSaved: NotSaved[];
};

/** The moment a log says it was made, but never later than the server's own clock. */
function notInTheFuture(loggedAt: string, now: Date): string {
  return Date.parse(loggedAt) > now.getTime() ? now.toISOString() : loggedAt;
}

/**
 * Adds logs for one person, inside a transaction that holds them (holdPerson). `filmRows` says which row each
 * TMDB film is. Each log is added, or found to be there already, or named in `notSaved` with the reason.
 */
async function addMany(transaction: Transaction, userId: string, toAdd: LogToAdd[], filmRows: Map<number, string>): Promise<Added> {
  const outcome: Added = { added: [], alreadyThere: [], notSaved: [] };
  if (toAdd.length === 0) return outcome;

  // Ids that are in use. Sending a log twice must save it once, so the person's own are "already there".
  // An id that is someone else's log is answered like any id that cannot be used, with nothing about the log.
  const inUse = await transaction
    .select({ id: logs.id, userId: logs.userId })
    .from(logs)
    .where(inArray(logs.id, toAdd.map((log) => log.id)));
  const owner = new Map(inUse.map((log) => [log.id, log.userId]));

  // Each import a log names gets its row, unless it has one. Then only the person's own imports may be pointed at.
  const importIds = [...new Set(toAdd.flatMap((log) => (log.importId === undefined ? [] : [log.importId])))];
  const myImports = new Set<string>();
  if (importIds.length > 0) {
    await transaction
      .insert(imports)
      .values(importIds.map((id) => ({ id, userId, status: "done" })))
      .onConflictDoNothing({ target: imports.id });
    const mine = await transaction
      .select({ id: imports.id })
      .from(imports)
      .where(and(eq(imports.userId, userId), inArray(imports.id, importIds)));
    for (const { id } of mine) myImports.add(id);
  }

  const [{ held }] = await transaction.select({ held: count() }).from(logs).where(eq(logs.userId, userId));
  let room = LOGS_MAX - held;

  const fits: { log: LogToAdd; filmId: string }[] = [];
  for (const log of toAdd) {
    const filmId = filmRows.get(log.tmdbId);
    if (owner.get(log.id) === userId) outcome.alreadyThere.push(log.id);
    else if (owner.has(log.id)) outcome.notSaved.push({ id: log.id, reason: "not-found" });
    else if (filmId === undefined) outcome.notSaved.push({ id: log.id, reason: "film-not-found" });
    else if (log.importId !== undefined && !myImports.has(log.importId)) outcome.notSaved.push({ id: log.id, reason: "not-found" });
    else if (room <= 0) outcome.notSaved.push({ id: log.id, reason: "full" });
    else {
      fits.push({ log, filmId });
      room--;
    }
  }
  if (fits.length === 0) return outcome;

  const now = new Date();
  const made = await transaction
    .insert(logs)
    .values(
      fits.map(({ log, filmId }) => ({
        id: log.id,
        userId,
        filmId,
        watchedOn: log.watchedOn ?? null,
        rewatch: log.rewatch ?? false,
        rating: log.rating === undefined ? null : String(log.rating),
        review: log.text,
        reviewPrivate: log.unpublished,
        spoilers: log.spoilers,
        howWatched: log.howWatched ?? null,
        cut: log.cut ?? null,
        versionNote: log.versionNote ?? null,
        place: log.where ?? null,
        watchedWith: log.watchedWith ?? null,
        didNotFinish: log.didNotFinish,
        onlyMe: log.onlyMe,
        tags: log.tags ?? [],
        importId: log.importId ?? null,
        // Left out for a log made just now, so the database gives it its own clock's moment.
        createdAt: log.loggedAt === undefined ? undefined : notInTheFuture(log.loggedAt, now),
      })),
    )
    // Someone else can take an id between the question above and this insert. Their log is then left alone.
    .onConflictDoNothing({ target: logs.id })
    .returning({ id: logs.id });

  const madeIds = new Set(made.map((log) => log.id));
  for (const { log } of fits) {
    if (madeIds.has(log.id)) outcome.added.push(log.id);
    else outcome.notSaved.push({ id: log.id, reason: "not-found" });
  }
  return outcome;
}

/**
 * What came of adding one log. `made` is false when a log with that id was the person's already: the row that was
 * there comes back, untouched, so sending a log again after no answer is safe.
 * "taken" is an id that cannot be used, "full" is a log at LOGS_MAX, and "film-not-found" is a film we do not have.
 */
export type AddedLog = { log: MyLog; made: boolean } | "taken" | "full" | "film-not-found";

/** Adds one log to the person's own log, and gives it back as the database saved it. */
export async function addLog(userId: string, log: NewLog): Promise<AddedLog> {
  const filmRows = await filmRowsFor([log.tmdbId]);

  return getDatabase().transaction(async (transaction) => {
    await holdPerson(transaction, userId);
    const { added, notSaved } = await addMany(transaction, userId, [log], filmRows);
    const [refused] = notSaved;
    if (refused) return refused.reason === "full" || refused.reason === "film-not-found" ? refused.reason : "taken";

    const [saved] = await readLogsById(transaction, userId, [log.id]);
    return { log: saved, made: added.length > 0 };
  });
}

/** The columns of a log that a change may touch. */
const CHANGEABLE_COLUMNS = {
  watchedOn: logs.watchedOn,
  rewatch: logs.rewatch,
  rating: logs.rating,
  review: logs.review,
  reviewPrivate: logs.reviewPrivate,
  spoilers: logs.spoilers,
  howWatched: logs.howWatched,
  cut: logs.cut,
  versionNote: logs.versionNote,
  place: logs.place,
  watchedWith: logs.watchedWith,
  didNotFinish: logs.didNotFinish,
  onlyMe: logs.onlyMe,
  tags: logs.tags,
};

type Changeable = Pick<typeof logs.$inferSelect, keyof typeof CHANGEABLE_COLUMNS>;

/** What a change may carry, from either route. */
type Change = LogChange & Omit<BatchChange, "id">;

/**
 * The stored log with a change laid over it. A field the change leaves out stays as it is, and null empties it.
 * Then the one rule that needs the whole log: with nothing written there is nothing to cover, so the spoiler
 * mark goes when the words go.
 */
export function withChange(stored: Changeable, change: Change): Changeable {
  /** What was sent, or what is kept when nothing was. */
  const sentOr = <Value>(sent: Value | undefined, kept: Value): Value => (sent === undefined ? kept : sent);

  const review = sentOr(change.text, stored.review);
  return {
    watchedOn: sentOr(change.watchedOn, stored.watchedOn),
    rewatch: sentOr(change.rewatch, stored.rewatch),
    rating: change.rating === undefined ? stored.rating : change.rating === null ? null : String(change.rating),
    review,
    reviewPrivate: sentOr(change.unpublished, stored.reviewPrivate),
    spoilers: sentOr(change.spoilers, stored.spoilers) && review !== "",
    howWatched: sentOr(change.howWatched, stored.howWatched),
    cut: sentOr(change.cut, stored.cut),
    versionNote: sentOr(change.versionNote, stored.versionNote),
    place: sentOr(change.where, stored.place),
    watchedWith: sentOr(change.watchedWith, stored.watchedWith),
    didNotFinish: sentOr(change.didNotFinish, stored.didNotFinish),
    onlyMe: sentOr(change.onlyMe, stored.onlyMe),
    tags: sentOr(change.tags, stored.tags),
  };
}

/** True for a finished film with no rating, which the log window never lets a person save. */
function lacksRating(log: Pick<Changeable, "rating" | "didNotFinish">): boolean {
  return !log.didNotFinish && log.rating === null;
}

type ChangeOutcome = "changed" | "not-found" | "needs-rating";

/**
 * Changes one of the person's own logs, inside a transaction. "not-found" is a log that does not exist or is
 * someone else's, and nothing is written.
 *
 * With `ratingRule`, a change that would leave a finished film with no rating is refused as "needs-rating".
 * A log that came from a file with no rating can still be changed in every other way, because the change is
 * not what took the rating away.
 */
async function changeOne(transaction: Transaction, userId: string, id: string, change: Change, ratingRule: boolean): Promise<ChangeOutcome> {
  const mine = and(eq(logs.id, id), eq(logs.userId, userId));
  // Held until the transaction ends, so two changes to one log are laid over each other in turn.
  const [stored] = await transaction.select(CHANGEABLE_COLUMNS).from(logs).where(mine).for("update");
  if (!stored) return "not-found";

  const next = withChange(stored, change);
  if (ratingRule && lacksRating(next) && !lacksRating(stored)) return "needs-rating";

  await transaction
    .update(logs)
    .set({
      watchedOn: next.watchedOn,
      rewatch: next.rewatch,
      rating: next.rating,
      review: next.review,
      reviewPrivate: next.reviewPrivate,
      spoilers: next.spoilers,
      howWatched: next.howWatched,
      cut: next.cut,
      versionNote: next.versionNote,
      place: next.place,
      watchedWith: next.watchedWith,
      didNotFinish: next.didNotFinish,
      onlyMe: next.onlyMe,
      tags: next.tags,
      updatedAt: sql`now()`,
    })
    .where(mine);
  return "changed";
}

/**
 * Changes one of the person's own logs and gives it back as the database saved it. Null when there is no such
 * log or it is someone else's: the two are never told apart. "needs-rating" when the change would take the
 * rating off a film they finished, and nothing was changed.
 */
export async function changeLog(userId: string, id: string, change: LogChange): Promise<MyLog | null | "needs-rating"> {
  return getDatabase().transaction(async (transaction) => {
    const outcome = await changeOne(transaction, userId, id, change, true);
    if (outcome === "not-found") return null;
    if (outcome === "needs-rating") return outcome;

    const [saved] = await readLogsById(transaction, userId, [id]);
    return saved;
  });
}

/** Removes these logs where they are the person's own, and gives the ids that were removed. */
async function removeMany(database: DatabaseOrTransaction, userId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const removed = await database
    .delete(logs)
    .where(and(eq(logs.userId, userId), inArray(logs.id, ids)))
    .returning({ id: logs.id });
  return removed.map((log) => log.id);
}

/** Removes one of the person's own logs. Gives its id, or null when there is no such log or it is someone else's. */
export async function removeLog(userId: string, id: string): Promise<string | null> {
  const [removed] = await removeMany(getDatabase(), userId, [id]);
  return removed ?? null;
}

/**
 * Saves a batch for one person in one transaction: first what it removes, then what it changes, then what it adds,
 * so a batch that removes logs makes room for the ones it adds.
 *
 * One log that cannot be saved does not stop the rest. It is named in `notSaved` with the reason, and everything
 * else is saved. A log to add that is the person's already comes back in `saved` as the row that was there.
 * `saved` is read back from the database, so it is what was saved and not what was sent.
 */
export async function saveBatch(userId: string, batch: LogBatch): Promise<BatchAnswer> {
  const filmRows = await filmRowsFor(batch.add.map((log) => log.tmdbId));

  return getDatabase().transaction(async (transaction) => {
    await holdPerson(transaction, userId);
    const notSaved: NotSaved[] = [];

    const removed = await removeMany(transaction, userId, batch.remove);
    for (const id of batch.remove) {
      if (!removed.includes(id)) notSaved.push({ id, reason: "not-found" });
    }

    const changed: string[] = [];
    for (const { id, ...change } of batch.change) {
      // A file may hold a finished film with no rating, so the rating rule is the log window's alone.
      const outcome = await changeOne(transaction, userId, id, change, false);
      if (outcome === "changed") changed.push(id);
      else notSaved.push({ id, reason: "not-found" });
    }

    const added = await addMany(transaction, userId, batch.add, filmRows);
    notSaved.push(...added.notSaved);

    const saved = await readLogsById(transaction, userId, [...changed, ...added.added, ...added.alreadyThere]);
    return { saved, removed, notSaved };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The two rules other work reads from here
// ---------------------------------------------------------------------------------------------------------------

/**
 * THE ONE PLACE THAT DECIDES WHAT IS PUBLIC. A review can be read by other people when its log is not "only me",
 * its words are not kept private, no admin took it down, and there are words. In SQL here and in TypeScript just
 * below, and a test checks that the two never disagree. Anything that shows reviews to other people filters on this.
 */
export const REVIEW_IS_PUBLIC = sql<boolean>`(
  not ${logs.onlyMe} and not ${logs.reviewPrivate} and ${logs.reviewRemovedAt} is null and ${logs.review} <> ''
)`;

/** The same rule as REVIEW_IS_PUBLIC, for a row already read. */
export function isReviewPublic(log: Pick<typeof logs.$inferSelect, "onlyMe" | "reviewPrivate" | "reviewRemovedAt" | "review">): boolean {
  return !log.onlyMe && !log.reviewPrivate && log.reviewRemovedAt === null && log.review !== "";
}

/**
 * The one rating each person has of a film: their most recent finished, rated viewing, where a rating made on
 * the site beats one that came in a file. "Most recent" is by watch date, then by when the log was made, and a
 * log with no watch date comes after every log that has one.
 *
 * "Only me" is deliberately not looked at: a private rating counts, as one number among everyone's. This takes a
 * film's row and no person, because it is every person's rating. It answers no route in this step: the Everyone
 * score (#23, #192) is built on it, and nothing is stored, so nothing can drift.
 */
export async function countedRatings(filmRowId: string): Promise<{ userId: string; rating: number }[]> {
  const rows = await getDatabase()
    .selectDistinctOn([logs.userId], { userId: logs.userId, rating: logs.rating })
    .from(logs)
    .where(and(eq(logs.filmId, filmRowId), isNotNull(logs.rating), not(logs.didNotFinish)))
    .orderBy(
      logs.userId,
      sql`(${logs.importId} is null) desc`,
      sql`${logs.watchedOn} desc nulls last`,
      desc(logs.createdAt),
      desc(logs.id),
    );
  return rows.map((row) => ({ userId: row.userId, rating: Number(row.rating) }));
}

type RatedLog = Pick<typeof logs.$inferSelect, "id" | "rating" | "didNotFinish" | "importId" | "watchedOn" | "createdAt">;

/**
 * The same rule as countedRatings, for one person's logs of one film that were already read. Null when none of
 * them counts. A test runs one table of cases through both and they must agree.
 */
export function countedRating(logsOfFilm: RatedLog[]): number | null {
  const [counted] = logsOfFilm
    .filter((log) => log.rating !== null && !log.didNotFinish)
    .sort(
      (a, b) =>
        // Made on the site first.
        Number(b.importId === null) - Number(a.importId === null) ||
        // Then the newest watch date. Days are "YYYY-MM-DD", so comparing them as text compares them as days,
        // and a log with no day sorts as "", after every day.
        (b.watchedOn ?? "").localeCompare(a.watchedOn ?? "") ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
        b.id.localeCompare(a.id),
    );
  return counted ? Number(counted.rating) : null;
}
