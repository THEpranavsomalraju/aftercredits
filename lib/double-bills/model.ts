import { z } from "zod";
import { DOUBLE_BILL_DIRECTOR_MAX_CHARS, DOUBLE_BILL_LINE_MAX_CHARS, DOUBLE_BILLS_MAX } from "@/lib/config";
import { filmToSaveSchema, isSameFilm, type FilmRef, type FilmToSave } from "@/lib/saved/model";

// Double bills: two films a person programmes together, and one line on why.
// Everything here is a plain function of what it is given. Nothing reads the clock
// or makes an id, so a new bill's `id` and the moment `now` are always passed in.
// A function that changes nothing hands back the very same bills, so the caller can tell.

/** A bill's id. Only letters, digits and dashes. */
export const billIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);

/**
 * One film of a bill: a film as a list keeps it, and its director, which a bill names. A film found by search
 * comes with no director and no running time. The profile asks for both once (lib/double-bills/details.ts).
 */
export const pairedFilmSchema = filmToSaveSchema.extend({
  /** The director's line: "Ana Reyes", or "Ana Reyes and Jun Sato". Left out when not known. */
  director: z.string().min(1).max(DOUBLE_BILL_DIRECTOR_MAX_CHARS).optional(),
  /** True once the film's details have been asked for and answered, so a film that has none is not asked for again. */
  detailsChecked: z.boolean().optional(),
});

export type PairedFilm = z.infer<typeof pairedFilmSchema>;

/** A film as a bill keeps it, with its director when one is known. "" is no director. */
export function toPairedFilm(film: FilmToSave, director: string): PairedFilm {
  const line = director.trim().slice(0, DOUBLE_BILL_DIRECTOR_MAX_CHARS).trim();
  return line === "" ? film : { ...film, director: line };
}

/** One double bill. It carries each film's details, like a saved film, so a film with no page here still shows. */
export const doubleBillSchema = z.object({
  id: billIdSchema,
  /** The film that plays first. */
  first: pairedFilmSchema,
  /** The film that plays second. */
  second: pairedFilmSchema,
  /** Why the two belong together, in the person's words. Never empty. */
  line: z.string().min(1).max(DOUBLE_BILL_LINE_MAX_CHARS),
  /** When it was programmed, as a full date and time: "2026-12-22T19:30:00.000Z". */
  createdAt: z.iso.datetime(),
});

export type DoubleBill = z.infer<typeof doubleBillSchema>;

/** What the person gives to programme a bill. */
export type NewBill = Pick<DoubleBill, "id" | "first" | "second" | "line">;

/** Why two films cannot be programmed together. */
export type PairProblem = "same film" | "already paired" | "full";

/** The line as it is kept: on one line, no space at either end, cut to the longest allowed. Empty when nothing was typed. */
export function tidyLine(line: string): string {
  return line.replace(/\s+/g, " ").trim().slice(0, DOUBLE_BILL_LINE_MAX_CHARS).trim();
}

export function findBill(bills: DoubleBill[], billId: string): DoubleBill | undefined {
  return bills.find((bill) => bill.id === billId);
}

/** True when the profile holds as many bills as it may. */
export function hasEveryBill(bills: DoubleBill[]): boolean {
  return bills.length >= DOUBLE_BILLS_MAX;
}

/** True when the bill shows the film, first or second. */
export function billHasFilm(bill: DoubleBill, film: FilmRef): boolean {
  return isSameFilm(bill.first, film) || isSameFilm(bill.second, film);
}

/** True when some bill already holds these two films, in either order. */
export function arePaired(bills: DoubleBill[], a: FilmRef, b: FilmRef): boolean {
  return bills.some((bill) => billHasFilm(bill, a) && billHasFilm(bill, b));
}

/**
 * Why these two films cannot become a new bill, or null when they can.
 * A film cannot play with itself, a pair is kept once whichever film comes first,
 * and a full profile takes no more.
 */
export function pairProblem(bills: DoubleBill[], first: FilmRef, second: FilmRef): PairProblem | null {
  if (isSameFilm(first, second)) return "same film";
  if (arePaired(bills, first, second)) return "already paired";
  if (hasEveryBill(bills)) return "full";
  return null;
}

/**
 * The bills with a new one at the end. Nothing changes when the line is empty,
 * the id is not a bill id or is taken, or the two films cannot be paired (see pairProblem).
 */
export function addBill(bills: DoubleBill[], bill: NewBill, now: string): DoubleBill[] {
  const line = tidyLine(bill.line);
  const idIsFree = billIdSchema.safeParse(bill.id).success && !findBill(bills, bill.id);
  if (line === "" || !idIsFree || pairProblem(bills, bill.first, bill.second)) return bills;
  return [...bills, { id: bill.id, first: bill.first, second: bill.second, line, createdAt: now }];
}

/** Swaps one bill for a changed copy. `change` returns the new parts, or null to leave the bill alone. */
function changeBill(
  bills: DoubleBill[],
  billId: string,
  change: (bill: DoubleBill) => Partial<DoubleBill> | null,
): DoubleBill[] {
  const bill = findBill(bills, billId);
  const changed = bill && change(bill);
  if (!bill || !changed) return bills;
  return bills.map((one) => (one === bill ? { ...bill, ...changed } : one));
}

/** Gives a bill a new line. An empty line changes nothing, because a bill always says why. */
export function editLine(bills: DoubleBill[], billId: string, line: string): DoubleBill[] {
  const tidy = tidyLine(line);
  return changeBill(bills, billId, (bill) => (tidy === "" || tidy === bill.line ? null : { line: tidy }));
}

/** Turns a bill around: the second film now plays first. */
export function swapFilms(bills: DoubleBill[], billId: string): DoubleBill[] {
  return changeBill(bills, billId, (bill) => ({ first: bill.second, second: bill.first }));
}

/** The bills without one. The same bills come back when it was not there. */
export function removeBill(bills: DoubleBill[], billId: string): DoubleBill[] {
  return findBill(bills, billId) ? bills.filter((bill) => bill.id !== billId) : bills;
}

/**
 * Moves a bill to `position`, counting from 0, and shifts the bills between.
 * A position past either end means that end. Nothing changes when the bill is
 * not there or is already at that position.
 */
export function moveBill(bills: DoubleBill[], billId: string, position: number): DoubleBill[] {
  const from = bills.findIndex((bill) => bill.id === billId);
  const to = Math.max(0, Math.min(Math.trunc(position), bills.length - 1));
  if (from === -1 || from === to) return bills;

  const moved = [...bills];
  const [bill] = moved.splice(from, 1);
  moved.splice(to, 0, bill);
  return moved;
}

/** Moves a bill `places` along: -1 is one place earlier, 1 is one place later. */
export function moveBillBy(bills: DoubleBill[], billId: string, places: number): DoubleBill[] {
  const from = bills.findIndex((bill) => bill.id === billId);
  return from === -1 ? bills : moveBill(bills, billId, from + places);
}

/** The films a person has paired with `film`, in the order of their bills. */
export function pairedWith(bills: DoubleBill[], film: FilmRef): FilmToSave[] {
  return bills
    .filter((bill) => billHasFilm(bill, film))
    .map((bill) => (isSameFilm(bill.first, film) ? bill.second : bill.first));
}

/** A place on the page, in pixels. */
export type Point = { x: number; y: number };

/**
 * Where a dragged bill would land. `middles` is the middle of every bill's
 * place, in order, and `point` is the middle of the bill being carried. The
 * bill takes the place it is closest to, whether the bills sit in rows or in one column.
 */
export function nearestPlace(middles: Point[], point: Point): number {
  let nearest = 0;
  let shortest = Infinity;
  middles.forEach((middle, at) => {
    const distance = Math.hypot(middle.x - point.x, middle.y - point.y);
    if (distance < shortest) {
      shortest = distance;
      nearest = at;
    }
  });
  return nearest;
}

/**
 * Reads the bills as the browser kept them. Never throws: text that is not an
 * array gives no bills, and a bill is dropped on its own when it is not a bill,
 * pairs a film with itself, repeats an earlier pair or id, or comes after the profile is full.
 */
export function parseBills(text: string | null): DoubleBill[] {
  let kept: unknown;
  try {
    kept = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(kept)) return [];

  let bills: DoubleBill[] = [];
  for (const item of kept) {
    const parsed = doubleBillSchema.safeParse(item);
    // addBill applies every rule a new bill must pass, so kept bills pass them too.
    if (parsed.success) bills = addBill(bills, parsed.data, parsed.data.createdAt);
  }
  return bills;
}
