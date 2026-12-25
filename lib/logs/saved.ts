import "server-only";
import { and, count, desc, eq, gt, inArray, isNotNull, not, sql, type SQL } from "drizzle-orm";
import { LOGS_API_PAGE_MAX_CHARS, LOGS_API_PAGE_SIZE, LOGS_MAX, LOGS_TOTAL_CHARS_MAX, TMDB_POSTER_SIZE } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction, type Transaction } from "@/lib/db";
import { films, imports, logs, peopleCredits } from "@/lib/db/schema";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";
import { SAYS_NOT_WATCHED } from "@/lib/reviews/check/standing";
import { tmdbImageUrl } from "@/lib/tmdb/client";
import { filmRowsFor, type FilmRowIds } from "./films";
import { cutSchema, howWatchedSchema } from "./log";
import { filmIdForTmdb, type MyLog } from "./mine";
import { notInTheFuture, type BatchAdd, type BatchAnswer, type BatchChange, type LogBatch, type LogChange, type NewLog, type NotSavedReason } from "./wire";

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
export const DIRECTORS = sql<string | null>`(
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
  detailsLine: logs.detailsLine,
  didNotFinish: logs.didNotFinish,
  onlyMe: logs.onlyMe,
  tags: logs.tags,
  importId: logs.importId,
  // A new row has the same moment in both columns, and changeLog below moves only the first. So this is true of a
  // log that was changed after it was saved, by the person or by a later import that filled it in.
  edited: sql<boolean>`${logs.updatedAt} > ${logs.receivedAt}`,
  // As the screens read a moment: "2026-12-22T19:30:00.000Z". Made by the database, so it is the same from every
  // driver and for every year, where JavaScript reading Postgres's own "0099-01-01 00:00:00+00" would guess a century.
  loggedAt: sql<string>`to_char(${logs.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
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
    loggedAt: string;
    edited: boolean;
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
    ...(row.detailsLine && { detailsLine: row.detailsLine }),
    ...(row.didNotFinish && { didNotFinish: true as const }),
    ...(row.onlyMe && { onlyMe: true as const }),
    ...(row.spoilers && { spoilers: true as const }),
    ...(row.rewatch && { rewatch: true as const }),
    ...(row.tags.length > 0 && { tags: row.tags }),
    ...(row.reviewPrivate && { unpublished: true as const }),
    ...(row.importId !== null && { importId: row.importId }),
    ...(row.edited && { edited: true as const }),
    loggedAt: row.loggedAt,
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

/** How much more one person's log may hold. A write takes from it as it goes, so one batch cannot pass either limit. */
type Room = { logs: number; chars: number };

/** The room the person has left, counted inside the transaction that holds them. */
async function roomOf(transaction: Transaction, userId: string): Promise<Room> {
  const [held] = await transaction
    .select({ logs: count(), chars: sql<number>`coalesce(sum(char_length(${logs.review})), 0)`.mapWith(Number) })
    .from(logs)
    .where(eq(logs.userId, userId));
  return { logs: LOGS_MAX - held.logs, chars: LOGS_TOTAL_CHARS_MAX - held.chars };
}

/**
 * How many characters a review takes from the room. JavaScript counts an emoji as two where Postgres counts one,
 * so this is never less than what the database will hold, and the limit can only be the stricter for it.
 */
const charsOf = (review: string) => review.length;

/**
 * A log to add: one from the log window, which may carry its details line, or one from a batch, which may carry
 * the four things only a file has and never has a line.
 */
type LogToAdd = Omit<BatchAdd, "rewatch" | "tags" | "importId" | "loggedAt"> &
  Partial<Pick<BatchAdd, "rewatch" | "tags" | "importId" | "loggedAt">> & { detailsLine?: string };

type NotSaved = { id: string; reason: NotSavedReason };

type Added = {
  /** The ids of the logs this added. */
  added: string[];
  /** The ids that were the person's own logs already. Those rows are left exactly as they are. */
  alreadyThere: string[];
  notSaved: NotSaved[];
};

/**
 * Adds logs for one person, inside a transaction that holds them (holdPerson), taking from `room`.
 * `filmRows` says which row each TMDB film is, and which films could not be loaded. Each log is added, or found
 * to be there already, or named in `notSaved` with the reason.
 */
async function addMany(transaction: Transaction, userId: string, toAdd: LogToAdd[], filmRows: FilmRowIds, room: Room): Promise<Added> {
  const outcome: Added = { added: [], alreadyThere: [], notSaved: [] };
  const refuse = (log: LogToAdd, reason: NotSavedReason) => void outcome.notSaved.push({ id: log.id, reason });
  if (toAdd.length === 0) return outcome;

  // Ids that are in use. Sending a log twice must save it once, so the person's own are "already there".
  // An id that is someone else's log is answered like any id that cannot be used, with nothing about the log.
  const inUse = await transaction
    .select({ id: logs.id, userId: logs.userId })
    .from(logs)
    .where(inArray(logs.id, toAdd.map((log) => log.id)));
  const logOwner = new Map(inUse.map((log) => [log.id, log.userId]));

  // The imports these logs name that already have a row, and whose each one is.
  const importIds = [...new Set(toAdd.flatMap((log) => (log.importId === undefined ? [] : [log.importId])))];
  const known = importIds.length === 0 ? [] : await transaction.select({ id: imports.id, userId: imports.userId }).from(imports).where(inArray(imports.id, importIds));
  const importOwner = new Map(known.map((one) => [one.id, one.userId]));

  let fits: { log: LogToAdd; filmId: string }[] = [];
  for (const log of toAdd) {
    const filmId = filmRows.rows.get(log.tmdbId);
    // The film comes first. Whether an id is in use is then only ever answered to a request that would
    // otherwise have added a real log to the asker's own account.
    if (filmId === undefined) refuse(log, filmRows.unavailable.has(log.tmdbId) ? "film-unavailable" : "film-not-found");
    else if (logOwner.get(log.id) === userId) outcome.alreadyThere.push(log.id);
    else if (logOwner.has(log.id)) refuse(log, "not-found");
    else if (log.importId !== undefined && (importOwner.get(log.importId) ?? userId) !== userId) refuse(log, "not-found");
    else if (room.logs <= 0) refuse(log, "full");
    else if (charsOf(log.text) > room.chars) refuse(log, "too-much-text");
    else {
      fits.push({ log, filmId });
      room.logs--;
      room.chars -= charsOf(log.text);
    }
  }

  // Only now does an import get its row, and only an import that a log about to be saved names. So a request
  // whose logs are all refused leaves nothing behind.
  const newImports = [...new Set(fits.flatMap(({ log }) => (log.importId === undefined || importOwner.has(log.importId) ? [] : [log.importId])))];
  if (newImports.length > 0) {
    const made = await transaction
      .insert(imports)
      .values(newImports.map((id) => ({ id, userId, status: "done" })))
      // Someone else can make an import with this id between the question above and this insert. Theirs is left alone.
      .onConflictDoNothing({ target: imports.id })
      .returning({ id: imports.id });
    const mine = new Set(made.map((one) => one.id));
    for (const { log } of fits) {
      if (log.importId !== undefined && newImports.includes(log.importId) && !mine.has(log.importId)) refuse(log, "not-found");
    }
    fits = fits.filter(({ log }) => log.importId === undefined || !newImports.includes(log.importId) || mine.has(log.importId));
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
        detailsLine: log.detailsLine ?? null,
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
    else refuse(log, "not-found");
  }
  return outcome;
}

/**
 * What came of adding one log. `made` is false when a log with that id was the person's already: the row that was
 * there comes back, untouched, so sending a log again after no answer is safe.
 * "taken" is an id that cannot be used, "full" is a log at LOGS_MAX, "too-much-text" is reviews at
 * LOGS_TOTAL_CHARS_MAX, "film-not-found" is a film TMDB does not have, and "film-unavailable" is a film that
 * could not be loaded from TMDB just now.
 */
export type AddedLog = { log: MyLog; made: boolean } | "taken" | "full" | "too-much-text" | "film-not-found" | "film-unavailable";

/** Adds one log to the person's own log, and gives it back as the database saved it. */
export async function addLog(userId: string, log: NewLog): Promise<AddedLog> {
  // Before the transaction, because a film we do not have is fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor([log.tmdbId]);
  // Nothing of the person's is written without a film: not a profile row, and no question about the id.
  if (!filmRows.rows.has(log.tmdbId)) return filmRows.unavailable.has(log.tmdbId) ? "film-unavailable" : "film-not-found";

  return getDatabase().transaction(async (transaction) => {
    await ensureProfileRow(userId, transaction);
    await holdPerson(transaction, userId);
    const { added, notSaved } = await addMany(transaction, userId, [log], filmRows, await roomOf(transaction, userId));
    const [refused] = notSaved;
    if (refused) return refused.reason === "not-found" ? "taken" : refused.reason;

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
  detailsLine: logs.detailsLine,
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
    // The person's own words. A change to the columns alone (a batch, or the API) leaves them as they were written.
    detailsLine: sentOr(change.detailsLine, stored.detailsLine),
    didNotFinish: sentOr(change.didNotFinish, stored.didNotFinish),
    onlyMe: sentOr(change.onlyMe, stored.onlyMe),
    tags: sentOr(change.tags, stored.tags),
  };
}

/** True for a finished film with no rating, which the log window never lets a person save. */
function lacksRating(log: Pick<Changeable, "rating" | "didNotFinish">): boolean {
  return !log.didNotFinish && log.rating === null;
}

/**
 * Which of the log window's own rules a change would break, or null. The window never saves a finished film
 * with no rating, or a log with no watch date. A change is refused only when it is what breaks the rule:
 * - A log a file brought with no rating can still be changed in every other way.
 * - A log a file brought (it has an import) may lose its date, because a file's log may have none. A log made
 *   in the log window may not.
 */
export function brokenWindowRule(stored: Changeable & { importId: string | null }, next: Changeable): "needs-rating" | "needs-date" | null {
  if (lacksRating(next) && !lacksRating(stored)) return "needs-rating";
  if (next.watchedOn === null && stored.watchedOn !== null && stored.importId === null) return "needs-date";
  return null;
}

type ChangeOutcome = "changed" | "not-found" | "needs-rating" | "needs-date" | "too-much-text";

/**
 * True when a change left the review's words, or who may read them, different from what was stored. Only then
 * is there anything new for the review check to read, or anything of an earlier check to forget (#44).
 */
export function changesReview(stored: Pick<Changeable, "review" | "reviewPrivate" | "onlyMe">, next: Pick<Changeable, "review" | "reviewPrivate" | "onlyMe">): boolean {
  return next.review !== stored.review || next.reviewPrivate !== stored.reviewPrivate || next.onlyMe !== stored.onlyMe;
}

/**
 * Changes one of the person's own logs, inside a transaction that holds them (holdPerson), taking from `room`
 * when the review grows. "not-found" is a log that does not exist or is someone else's, and nothing is written.
 * A review may always get shorter or stay as it is. "too-much-text" is a longer one that does not fit.
 *
 * `windowRules` is for a change made on the site. A batch carries a file's logs and what an undo puts back, and
 * a file's log may have no rating and no date, so a batch does not apply them.
 */
async function changeOne(
  transaction: Transaction,
  userId: string,
  id: string,
  change: Change,
  room: Room,
  windowRules: boolean,
  /** Told whether the change touched the review (changesReview), once it is known that the log will be changed. */
  onReview?: (changed: boolean) => void,
): Promise<ChangeOutcome> {
  const mine = and(eq(logs.id, id), eq(logs.userId, userId));
  const [found] = await transaction
    .select({ ...CHANGEABLE_COLUMNS, importId: logs.importId, chars: sql<number>`char_length(${logs.review})`.mapWith(Number) })
    .from(logs)
    .where(mine)
    // Held until the transaction ends, so the log cannot be removed between this and the answer being read back.
    .for("update");
  if (!found) return "not-found";

  const { chars, ...stored } = found;
  const next = withChange(stored, change);
  const broken = windowRules ? brokenWindowRule(stored, next) : null;
  if (broken) return broken;

  const grows = charsOf(next.review) - chars;
  if (grows > 0 && grows > room.chars) return "too-much-text";
  room.chars -= grows;
  onReview?.(changesReview(stored, next));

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
      detailsLine: next.detailsLine,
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
 * log or it is someone else's: the two are never told apart. Any other word is why the change was refused,
 * and nothing was changed.
 */
export async function changeLog(userId: string, id: string, change: LogChange): Promise<MyLog | null | Exclude<ChangeOutcome, "changed" | "not-found">> {
  const changed = await changeLogAndReview(userId, id, change);
  return changed !== null && typeof changed === "object" ? changed.log : changed;
}

/**
 * The same as changeLog, and it also says whether the change touched the review: its words, or who may read
 * them (changesReview). PATCH /me/logs/:id asks for the review check only then, so fixing a rating or a date
 * never has the same words read again.
 */
export async function changeLogAndReview(
  userId: string,
  id: string,
  change: LogChange,
): Promise<{ log: MyLog; reviewChanged: boolean } | null | Exclude<ChangeOutcome, "changed" | "not-found">> {
  return getDatabase().transaction(async (transaction) => {
    // A person with a log has a profile row, so there is none to make. With no row there is nothing to hold, and no log.
    await holdPerson(transaction, userId);
    let reviewChanged = false;
    const outcome = await changeOne(transaction, userId, id, change, await roomOf(transaction, userId), true, (changed) => (reviewChanged = changed));
    if (outcome === "not-found") return null;
    if (outcome !== "changed") return outcome;

    const [saved] = await readLogsById(transaction, userId, [id]);
    return { log: saved, reviewChanged };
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
  // Before the transaction, because the films we do not have are fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor(batch.add.map((log) => log.tmdbId));

  return getDatabase().transaction(async (transaction) => {
    // The row is made only when a log may really be added, so a batch of nothing but refusals leaves nothing behind.
    if (batch.add.some((log) => filmRows.rows.has(log.tmdbId))) await ensureProfileRow(userId, transaction);
    await holdPerson(transaction, userId);
    const notSaved: NotSaved[] = [];

    const removed = await removeMany(transaction, userId, batch.remove);
    for (const id of batch.remove) {
      if (!removed.includes(id)) notSaved.push({ id, reason: "not-found" });
    }

    // Counted after the removals, so what a batch removes makes room for what it changes and adds.
    const room = await roomOf(transaction, userId);
    const changed: string[] = [];
    for (const { id, ...change } of batch.change) {
      const outcome = await changeOne(transaction, userId, id, change, room, false);
      if (outcome === "changed") changed.push(id);
      else notSaved.push({ id, reason: outcome === "too-much-text" ? outcome : "not-found" });
    }

    const added = await addMany(transaction, userId, batch.add, filmRows, room);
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

/** The order that puts the viewing whose rating counts first among one person's rated, finished viewings of one film. See countedRatings. */
export const COUNTED_RATING_FIRST = [
  sql`(${logs.importId} is null) desc`,
  sql`${logs.watchedOn} desc nulls last`,
  desc(logs.createdAt),
  desc(logs.id),
];

/**
 * True for a log whose public review says, in its own words as the review check quoted them, that the writer did
 * not watch or did not finish the film, unless the writer answered "I watched it" (#44). Such a viewing is left
 * out of the Everyone score exactly as one marked "Did not finish" is. Only a review anyone may read is ever
 * checked, so a private one never counts as saying so.
 */
export const REVIEW_SAYS_NOT_WATCHED = sql<boolean>`(${REVIEW_IS_PUBLIC} and ${SAYS_NOT_WATCHED})`;

/**
 * The one rating each person has of a film: their most recent finished, rated viewing, where a rating made on
 * the site beats one that came in a file. A viewing whose public review says it was not watched is not one
 * (REVIEW_SAYS_NOT_WATCHED), so the person's next viewing counts, or none. "Most recent" is by watch date, then by when the log was made, and a
 * log with no watch date comes after every log that has one.
 *
 * "Only me" is deliberately not looked at: a private rating counts, as one number among everyone's. This takes a
 * film's row and no person, because it is every person's rating. The Everyone score is built on it
 * (lib/scores/saved.ts), and nothing is stored, so nothing can drift.
 *
 * `receivedAt` is when our server received that viewing, in milliseconds. No file and no browser can set it.
 */
export async function countedRatings(filmRowId: string): Promise<{ userId: string; rating: number; receivedAt: number }[]> {
  const rows = await getDatabase()
    .selectDistinctOn([logs.userId], {
      userId: logs.userId,
      rating: logs.rating,
      // Asked for as a number, so nothing has to read Postgres's own way of writing a moment.
      receivedAt: sql`(extract(epoch from ${logs.receivedAt}) * 1000)::float8`.mapWith(Number),
    })
    .from(logs)
    .where(and(eq(logs.filmId, filmRowId), isNotNull(logs.rating), not(logs.didNotFinish), not(REVIEW_SAYS_NOT_WATCHED)))
    .orderBy(logs.userId, ...COUNTED_RATING_FIRST);
  return rows.map((row) => ({ userId: row.userId, rating: Number(row.rating), receivedAt: row.receivedAt }));
}

type RatedLog = Pick<typeof logs.$inferSelect, "id" | "rating" | "didNotFinish" | "importId" | "watchedOn" | "createdAt">;

/**
 * The same rule as countedRatings, for one person's logs of one film that were already read. Null when none of
 * them counts. A test runs one table of cases through both and they must agree. It knows nothing of the review
 * check, so it agrees only for logs the check has not read as "did not watch".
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
