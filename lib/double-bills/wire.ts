import { z } from "zod";
import { DOUBLE_BILLS_MAX, LOGGED_AT_EARLIEST } from "@/lib/config";
import { tmdbIdSchema } from "@/lib/logs/wire";
import { doubleBillSchema, tidyLine } from "./model";

// What travels between the browser and the routes under /api/v1/me/double-bills: the body a request may carry,
// and the answers. A bill comes back as a DoubleBill (lib/double-bills/model.ts), the shape the profile already draws.
//
// Whose bills they are is in none of these. The server takes that from the sign-in and from nowhere else, and a
// body that names a person is refused.

/** A bill's id, as the database writes it: a uuid in lower case. The browser chooses it, so the same bill sent twice is made once. */
const billIdToKeepSchema = z.uuid().transform((id) => id.toLowerCase());

/**
 * When a bill was programmed, for one made a moment ago in the browser. Not before LOGGED_AT_EARLIEST, which keeps
 * out years the database cannot hold. The server never keeps a moment later than its own clock.
 */
const createdAtSchema = z.iso.datetime().refine((moment) => Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST));

/** A bill's line as it is kept (tidyLine). One with no words is refused, because a bill always says why. */
const lineSchema = z
  .string()
  .transform(tidyLine)
  .refine((line) => line !== "", { error: "Say what links the two films." });

/** One bill as PUT /me/double-bills carries it: its two films by TMDB's id, the one that plays first named first. */
const billToKeepSchema = z
  .strictObject({
    id: billIdToKeepSchema,
    first: tmdbIdSchema,
    second: tmdbIdSchema,
    line: lineSchema,
    createdAt: createdAtSchema.optional(),
  })
  // A film cannot play with itself.
  .refine((bill) => bill.first !== bill.second);

/** The two films of a bill as one text that is the same whichever plays first. */
const pairOf = (bill: { first: number; second: number }) => `${Math.min(bill.first, bill.second)}-${Math.max(bill.first, bill.second)}`;

/**
 * What PUT /me/double-bills carries: every bill the person now has, in order. An id is there once, and the same
 * two films are there once, whichever plays first.
 */
export const billsToKeepSchema = z.strictObject({
  bills: z
    .array(billToKeepSchema)
    .max(DOUBLE_BILLS_MAX)
    .refine((bills) => new Set(bills.map((bill) => bill.id)).size === bills.length)
    .refine((bills) => new Set(bills.map(pairOf)).size === bills.length),
});
export type BillsToKeep = z.infer<typeof billsToKeepSchema>;

/** Why a bill was left out: TMDB does not have one of its films, or one could not be loaded just now, so sending it again may work. */
export const billNotSavedReasonSchema = z.enum(["film-not-found", "film-unavailable"]);
export type BillNotSavedReason = z.infer<typeof billNotSavedReasonSchema>;

/**
 * What GET /me/double-bills answers. "account" comes with who the server took the person to be and their bills
 * in order. "browser" is a copy of the site with no database: the browser keeps them there.
 */
export const billsAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({ keptIn: z.literal("account"), person: z.uuid(), bills: z.array(doubleBillSchema) }),
  z.object({ keptIn: z.literal("browser") }),
]);
export type BillsAnswer = z.infer<typeof billsAnswerSchema>;

/** What PUT /me/double-bills answers: the bills as saved, in order, and each bill that was left out with the reason. */
export const savedBillsAnswerSchema = z.object({
  bills: z.array(doubleBillSchema),
  notSaved: z.array(z.object({ id: z.uuid(), reason: billNotSavedReasonSchema })),
});
export type SavedBillsAnswer = z.infer<typeof savedBillsAnswerSchema>;
