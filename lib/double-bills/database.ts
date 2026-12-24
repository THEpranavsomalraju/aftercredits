import "server-only";
import { eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { DOUBLE_BILL_DIRECTOR_MAX_CHARS } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction } from "@/lib/db";
import { doubleBills, films, peopleCredits } from "@/lib/db/schema";
import { filmRowsFor } from "@/lib/logs/films";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";
import { toFilmToSave, type FilmRow } from "@/lib/saved/film-row";
import type { DoubleBill, PairedFilm } from "./model";
import type { BillsToKeep, SavedBillsAnswer } from "./wire";

// Double bills in the database. One row of double_bills is two films a person programmes together, and why.
//
// Every function takes the person's id first. It is the id requireUser() gave, never one the browser sent, and
// every statement here carries it. That is the whole permission check: nothing here can read or change another
// person's bills. No screen shows a person's bills to anyone else yet, so there is no other reader.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

const firstFilm = alias(films, "first_film");
const secondFilm = alias(films, "second_film");

/** The columns of one of a bill's two films, and its directors as one line: "Ana Reyes and Jun Sato". */
function filmColumns(film: typeof firstFilm | typeof secondFilm) {
  return {
    filmRowId: film.id,
    tmdbId: film.tmdbId,
    title: film.title,
    year: film.year,
    runtime: film.runtime,
    releaseDate: film.releaseDate,
    posterPath: film.posterPath,
    accentHex: film.accentHex,
    director: sql<string | null>`(
      select string_agg(${peopleCredits.name}, ' and ' order by ${peopleCredits.position})
      from ${peopleCredits}
      where ${peopleCredits.filmId} = ${film.id} and ${peopleCredits.role} = 'director'
    )`,
  };
}

/**
 * A film's row as a bill's film. The director is there when we know one. A film saved in a hurry may have no
 * director or running time yet, so the profile still asks for what is missing (lib/double-bills/details.ts).
 */
function toPairedFilm(row: FilmRow & { director: string | null }): PairedFilm {
  const director = row.director?.trim().slice(0, DOUBLE_BILL_DIRECTOR_MAX_CHARS).trim();
  return { ...toFilmToSave(row), ...(director && { director }) };
}

/** One person's double bills, in the order they chose. */
async function readBills(database: DatabaseOrTransaction, userId: string): Promise<DoubleBill[]> {
  const rows = await database
    .select({
      id: doubleBills.id,
      line: doubleBills.line,
      // As the screens read a moment: "2026-12-22T19:30:00.000Z". Made by the database, so it is the same from every driver.
      createdAt: sql<string>`to_char(${doubleBills.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      first: filmColumns(firstFilm),
      second: filmColumns(secondFilm),
    })
    .from(doubleBills)
    .innerJoin(firstFilm, eq(firstFilm.id, doubleBills.firstFilmId))
    .innerJoin(secondFilm, eq(secondFilm.id, doubleBills.secondFilmId))
    .where(eq(doubleBills.userId, userId))
    .orderBy(doubleBills.position);
  return rows.map((row) => ({ id: row.id, first: toPairedFilm(row.first), second: toPairedFilm(row.second), line: row.line, createdAt: row.createdAt }));
}

/** The person's own double bills, in order. At most DOUBLE_BILLS_MAX, so it is one read. */
export async function listBills(userId: string): Promise<DoubleBill[]> {
  return readBills(getDatabase(), userId);
}

/**
 * Makes the person's double bills exactly the ones given, in that order, in one transaction. A new bill, a new
 * line, a bill turned around, one removed and a new order are all this one write, so the bills can never end with
 * a gap, two in one place, or the same two films twice. The answer is read back from the database.
 *
 * A bill with a film that could not be loaded is left out and named in `notSaved`. A bill that stays keeps the
 * moment it was programmed. A new one keeps the moment it says, but never one later than the server's own clock.
 * When two of these arrive together, the later one wins.
 */
export async function setBills(userId: string, bills: BillsToKeep["bills"]): Promise<SavedBillsAnswer> {
  // Before the transaction, because the films we do not have are fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor(bills.flatMap((bill) => [bill.first, bill.second]));

  const notSaved: SavedBillsAnswer["notSaved"] = [];
  const kept: { id: string; firstFilmId: string; secondFilmId: string; line: string; createdAt: string | undefined }[] = [];
  for (const bill of bills) {
    const firstFilmId = filmRows.rows.get(bill.first);
    const secondFilmId = filmRows.rows.get(bill.second);
    if (firstFilmId === undefined || secondFilmId === undefined) {
      const missing = [bill.first, bill.second].filter((tmdbId) => !filmRows.rows.has(tmdbId));
      notSaved.push({ id: bill.id, reason: missing.some((tmdbId) => filmRows.unavailable.has(tmdbId)) ? "film-unavailable" : "film-not-found" });
    } else {
      kept.push({ id: bill.id, firstFilmId, secondFilmId, line: bill.line, createdAt: bill.createdAt });
    }
  }

  return getDatabase().transaction(async (transaction) => {
    // The row is made only when a bill is really kept, so a write of nothing leaves nothing behind.
    if (kept.length > 0) await ensureProfileRow(userId, transaction);
    // Held, so two writes of one person's bills happen one after the other.
    await holdPerson(transaction, userId);

    const mine = eq(doubleBills.userId, userId);
    // Every bill is taken out and the ones to keep are put back, so no rule is checked against a bill that is
    // about to change: not the place, and not "the same two films once".
    const before = await transaction.delete(doubleBills).where(mine).returning({ id: doubleBills.id, createdAt: doubleBills.createdAt });
    if (kept.length > 0) {
      const madeAt = new Map(before.map((bill) => [bill.id, bill.createdAt]));
      const now = new Date();
      await transaction.insert(doubleBills).values(
        kept.map((bill, position) => ({
          userId,
          id: bill.id,
          firstFilmId: bill.firstFilmId,
          secondFilmId: bill.secondFilmId,
          line: bill.line,
          position,
          // Left out for a new bill that names no moment, so the database gives it its own clock's.
          createdAt: madeAt.get(bill.id) ?? (bill.createdAt === undefined ? undefined : Date.parse(bill.createdAt) > now.getTime() ? now.toISOString() : bill.createdAt),
        })),
      );
    }

    return { bills: await readBills(transaction, userId), notSaved };
  });
}
