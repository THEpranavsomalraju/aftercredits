import "server-only";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { RECORD_MAX, TMDB_POSTER_SIZE } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction } from "@/lib/db";
import { films, recordEntries } from "@/lib/db/schema";
import { filmRowsFor } from "@/lib/logs/films";
import { filmIdForTmdb } from "@/lib/logs/mine";
import { DIRECTORS } from "@/lib/logs/saved";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";
import { tmdbImageUrl } from "@/lib/tmdb/client";
import type { Entry, FrozenGuess } from "./model";
import type { RecordBatch, RecordBatchAnswer } from "./wire";

// The record in the database. One row of record_entries is one film: the person's call on it, the site's guess,
// and the rating that answered them.
//
// Every function takes the person's id first. It is the id requireUser() gave, never one the browser sent, and
// every statement here carries it. That is the whole permission check, and there is no other reader:
// NOTHING HERE MAY EVER TAKE ANOTHER PERSON'S ID TO READ THEIR RECORD. A call is private to the person who made it.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/** As the screens read a moment: "2026-12-22T19:30:00.000Z". Made by the database, so it is the same from every driver. */
const asMoment = (column: typeof recordEntries.madeAt | typeof recordEntries.settledAt) =>
  sql<string | null>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** What an entry on the wire is built from: its own row, and the little of its film a row on screen needs. */
const ENTRY_COLUMNS = {
  siteGuess: recordEntries.siteGuess,
  siteUsual: recordEntries.siteUsual,
  siteUsualFrom: recordEntries.siteUsualFrom,
  mine: recordEntries.mine,
  madeAt: asMoment(recordEntries.madeAt),
  settledRating: recordEntries.settledRating,
  settledAt: asMoment(recordEntries.settledAt),
  filmRowId: films.id,
  tmdbId: films.tmdbId,
  title: films.title,
  year: films.year,
  posterPath: films.posterPath,
  accentHex: films.accentHex,
  director: DIRECTORS,
};

type EntryRow = {
  siteGuess: string | null;
  siteUsual: string | null;
  siteUsualFrom: string | null;
  mine: string | null;
  madeAt: string | null;
  settledRating: string | null;
  settledAt: string | null;
  filmRowId: string;
  tmdbId: number | null;
  title: string;
  year: number | null;
  posterPath: string | null;
  accentHex: string | null;
  director: string | null;
};

/** A row as the entry the screens draw (Entry in lib/calls/model.ts). What the row does not have is left out. A numeric column comes back as text. */
function toEntry(row: EntryRow): Entry {
  const from = row.siteUsualFrom === "everyone" || row.siteUsualFrom === "tmdb" ? row.siteUsualFrom : null;
  const site: FrozenGuess | undefined =
    row.siteGuess !== null && row.siteUsual !== null && from !== null ? { value: Number(row.siteGuess), usual: Number(row.siteUsual), from } : undefined;
  return {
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
    ...(site && { site }),
    ...(row.mine !== null && { mine: Number(row.mine) }),
    madeAt: row.madeAt ?? "",
    ...(row.settledRating !== null && row.settledAt !== null && { settled: { gave: Number(row.settledRating), at: row.settledAt } }),
  };
}

/** One person's entries, newest made first. `which` narrows them further, and can never widen them to another person's. */
async function readEntries(database: DatabaseOrTransaction, userId: string, which?: SQL): Promise<Entry[]> {
  const rows = await database
    .select(ENTRY_COLUMNS)
    .from(recordEntries)
    .innerJoin(films, eq(films.id, recordEntries.filmId))
    .where(and(eq(recordEntries.userId, userId), which))
    // The film's row breaks a tie, so two entries made in one moment always come in the same order.
    .orderBy(desc(recordEntries.madeAt), films.id);
  return rows.map(toEntry);
}

/** The person's whole record, newest made first. At most RECORD_MAX entries, so it is one read. */
export async function listRecord(userId: string): Promise<Entry[]> {
  return readEntries(getDatabase(), userId);
}

/** A moment the browser gave, but never later than the server's own clock. */
function notInTheFuture(moment: string, now: Date): string {
  return Date.parse(moment) > now.getTime() ? now.toISOString() : moment;
}

/**
 * Keeps a batch for one person in one transaction: first the entries it takes off, then the ones it keeps, so a
 * batch that takes entries off makes room for the ones it adds.
 *
 * A film that has no entry gets one, as sent. A film that has one keeps what must never change:
 * - The site's guess and the moment the entry was made are written once. What is sent for them is not read.
 * - The call can change only until a rating answers it.
 * - The rating that answered it is written once. A settled entry never changes again.
 *
 * One entry that cannot be kept does not stop the rest. It is named in `notSaved` with the reason. `entries` is
 * read back from the database, so it is what is kept and not what was sent.
 */
export async function saveRecordBatch(userId: string, batch: RecordBatch): Promise<RecordBatchAnswer> {
  // Before the transaction, because the films we do not have are fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor(batch.keep.map((entry) => entry.tmdbId));

  return getDatabase().transaction(async (transaction) => {
    // The row is made only when an entry may really be kept, so a batch of nothing but refusals leaves nothing behind.
    if (batch.keep.some((entry) => filmRows.rows.has(entry.tmdbId))) await ensureProfileRow(userId, transaction);
    // Held, so two of this person's writes never count the record at the same moment and both fit under the limit.
    await holdPerson(transaction, userId);
    const mine = eq(recordEntries.userId, userId);
    const notSaved: RecordBatchAnswer["notSaved"] = [];

    // The entries to take off, where this person has them. A film we have no row for never had one.
    const toRemove =
      batch.remove.length === 0
        ? []
        : await transaction
            .select({ filmId: films.id, tmdbId: films.tmdbId })
            .from(recordEntries)
            .innerJoin(films, eq(films.id, recordEntries.filmId))
            .where(and(mine, inArray(films.tmdbId, batch.remove)));
    if (toRemove.length > 0) {
      await transaction.delete(recordEntries).where(and(mine, inArray(recordEntries.filmId, toRemove.map((film) => film.filmId))));
    }
    const removed = batch.remove.filter((tmdbId) => toRemove.some((film) => film.tmdbId === tmdbId));
    for (const tmdbId of batch.remove) {
      if (!removed.includes(tmdbId)) notSaved.push({ tmdbId, reason: "not-found" });
    }

    // Counted after the removals, so what a batch takes off makes room for what it adds.
    const held = await transaction.select({ filmId: recordEntries.filmId }).from(recordEntries).where(mine);
    const there = new Set(held.map((entry) => entry.filmId));
    let room = RECORD_MAX - there.size;

    const now = new Date();
    const toKeep: (typeof recordEntries.$inferInsert)[] = [];
    for (const entry of batch.keep) {
      const filmId = filmRows.rows.get(entry.tmdbId);
      if (filmId === undefined) {
        notSaved.push({ tmdbId: entry.tmdbId, reason: filmRows.unavailable.has(entry.tmdbId) ? "film-unavailable" : "film-not-found" });
        continue;
      }
      if (!there.has(filmId)) {
        if (room <= 0) {
          notSaved.push({ tmdbId: entry.tmdbId, reason: "full" });
          continue;
        }
        room--;
        // Two TMDB ids never share a row, and a batch names a film once, so no film is added twice here.
        there.add(filmId);
      }
      toKeep.push({
        userId,
        filmId,
        siteGuess: entry.site === undefined ? null : String(entry.site.value),
        siteUsual: entry.site === undefined ? null : String(entry.site.usual),
        siteUsualFrom: entry.site?.from ?? null,
        mine: entry.mine === undefined ? null : String(entry.mine),
        // Left out, the database gives it its own clock's moment.
        madeAt: entry.madeAt === undefined ? undefined : notInTheFuture(entry.madeAt, now),
        settledRating: entry.settled === undefined ? null : String(entry.settled.gave),
        settledAt: entry.settled === undefined ? null : notInTheFuture(entry.settled.at, now),
      });
    }

    if (toKeep.length > 0) {
      await transaction
        .insert(recordEntries)
        .values(
          toKeep.map((entry) => ({
            userId: entry.userId,
            filmId: entry.filmId,
            siteGuess: entry.siteGuess,
            siteUsual: entry.siteUsual,
            siteUsualFrom: entry.siteUsualFrom,
            mine: entry.mine,
            madeAt: entry.madeAt,
            settledRating: entry.settledRating,
            settledAt: entry.settledAt,
          })),
        )
        .onConflictDoUpdate({
          target: [recordEntries.userId, recordEntries.filmId],
          // Each is worked out from the row as it was before this statement. site_guess, site_usual,
          // site_usual_from and made_at are not named, so an entry that is there keeps the ones it has.
          set: {
            mine: sql`case when ${recordEntries.settledAt} is null then coalesce(excluded.mine, ${recordEntries.mine}) else ${recordEntries.mine} end`,
            settledRating: sql`coalesce(${recordEntries.settledRating}, excluded.settled_rating)`,
            settledAt: sql`coalesce(${recordEntries.settledAt}, excluded.settled_at)`,
          },
        });
    }

    const answered = toKeep.map((entry) => entry.filmId);
    const entries = answered.length === 0 ? [] : await readEntries(transaction, userId, inArray(recordEntries.filmId, answered));
    return { entries, removed, notSaved };
  });
}
