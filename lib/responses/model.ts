import { z } from "zod";
import { RESPONSES_KEPT_MAX, THANKS_NAMES_SHOWN, THANKS_REACH_WRITER } from "@/lib/config";

// What a reader said back to other people's reviews. There are two things, and a review has one or neither:
//
// - a thank. The writer of the review sees who thanked them, on that review only. Nobody else sees
//   anything, there is no count for readers, and NOTHING MAY EVER BE ORDERED BY THANKS.
// - "Not for me". It is the reader's own and never reaches the writer or any count. It does one
//   thing: that writer's reviews go last for this reader (orderForReader in lib/films/detail.ts).
//
// Everything here is a plain function of what it is given, and a function that
// changes nothing hands back the very same list, so the caller can tell.

/** A writer's username. Long enough for any we allow, short enough that a damaged entry cannot be huge. */
const writerSchema = z.string().min(1).max(200);

const reviewIdSchema = z.string().min(1).max(64);

/** One review a reader responded to. Saying nothing keeps no entry. */
export const responseSchema = z.discriminatedUnion("kind", [
  // The writer is missing on a thank that began as one of the two reasons this replaced.
  z.object({ reviewId: reviewIdSchema, kind: z.literal("thanks"), writer: writerSchema.optional() }),
  // Always with its writer, because the writer is who the reader sees less of.
  z.object({ reviewId: reviewIdSchema, kind: z.literal("less"), writer: writerSchema }),
]);

export type ReviewResponse = z.infer<typeof responseSchema>;
export type ResponseKind = ReviewResponse["kind"];

/**
 * What this browser kept before the thank: a review and one or both of two reasons
 * ("changed", "noticed"). Any of them is read as a thank. The reasons are not kept.
 */
const oldReasonsSchema = z.object({ reviewId: reviewIdSchema, said: z.array(z.enum(["changed", "noticed"])).min(1) });

/** Before anything is known: on the server, and in a browser where nothing was said. */
export const NO_RESPONSES: ReviewResponse[] = [];

/**
 * Reads what the browser kept. Never throws: text that is not a list gives nothing, an entry
 * that is not one of ours is dropped on its own, and a review is there once.
 */
export function parseResponses(text: string): ReviewResponse[] {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return NO_RESPONSES;
  }
  if (!Array.isArray(stored)) return NO_RESPONSES;

  const all: ReviewResponse[] = [];
  const seen = new Set<string>();
  for (const entry of stored) {
    const response = readEntry(entry);
    if (!response || seen.has(response.reviewId)) continue;
    seen.add(response.reviewId);
    all.push(response);
  }
  return all.length === 0 ? NO_RESPONSES : all.slice(-RESPONSES_KEPT_MAX);
}

function readEntry(entry: unknown): ReviewResponse | null {
  const parsed = responseSchema.safeParse(entry);
  if (parsed.success) return parsed.data;
  const old = oldReasonsSchema.safeParse(entry);
  return old.success ? { reviewId: old.data.reviewId, kind: "thanks" } : null;
}

/** What this reader said back to one review, or null when they said nothing. */
export function responseTo(all: ReviewResponse[], reviewId: string): ResponseKind | null {
  return all.find((one) => one.reviewId === reviewId)?.kind ?? null;
}

/** Nobody can respond to their own review. `reader` is the reader's username, when they have one. */
export function canRespond(review: { author: string }, reader: string | null): boolean {
  return reader === null || review.author !== reader;
}

/**
 * Says one thing back to a review, in place of whatever was said before, or with null takes it
 * back. Nothing changes for the reader's own review, or when it is already so.
 */
export function respond(
  all: ReviewResponse[],
  review: { id: string; author: string },
  kind: ResponseKind | null,
  reader: string | null,
): ReviewResponse[] {
  if (!canRespond(review, reader) || responseTo(all, review.id) === kind) return all;

  const others = all.filter((one) => one.reviewId !== review.id);
  if (kind === null) return others;

  const entry = responseSchema.safeParse({ reviewId: review.id, kind, writer: review.author });
  if (!entry.success) return all;
  // The newest goes last, so a full list lets go of the oldest.
  return [...others, entry.data].slice(-RESPONSES_KEPT_MAX);
}

/** The writers this reader pressed "Not for me" on, each once. */
export function writersNotForMe(all: ReviewResponse[]): string[] {
  return [...new Set(all.flatMap((one) => (one.kind === "less" ? [one.writer] : [])))];
}

/** The usernames of the people who thanked the writer for one review. Only its writer is ever given this. */
export const thanksSchema = z.array(writerSchema);

/** "ann", "ann and bo", "ann, bo and cy". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The names a writer reads after "Thanks from": all of them, or the first few and how many
 * others. One other is never counted, because their name is as short as the count.
 */
export function thanksNames(names: string[], showAll: boolean): { named: string[]; others: number } {
  if (showAll || names.length <= THANKS_NAMES_SHOWN + 1) return { named: names, others: 0 };
  return { named: names.slice(0, THANKS_NAMES_SHOWN), others: names.length - THANKS_NAMES_SHOWN };
}

/** The name a button uses for a writer: the first word of what they go by. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

type NoteFor = {
  /** What the reader said back, or null for nothing yet. */
  said: ResponseKind | null;
  /** The writer, as the button names them. */
  name: string;
  /** The review's own screen says who sees a thank before anything is pressed. A row in a list says it once pressed. */
  place: "page" | "row";
  /** Whether a thank reaches the writer. Only tests give this. */
  reachesWriter?: boolean;
};

/**
 * The small line under the two responses. It is a promise about who sees what, so it has two
 * wordings: what is true while a thank is only kept in the reader's browser, and what is true
 * once thanks reach the writer (THANKS_REACH_WRITER in lib/config.ts). "" when there is nothing to say.
 */
export function responseNote({ said, name, place, reachesWriter = THANKS_REACH_WRITER }: NoteFor): string {
  if (said === "less") return `You’ll see fewer reviews from ${name}.`;
  if (reachesWriter) {
    if (said === "thanks") return `Only ${name} sees your name.`;
    return place === "page" ? `If you thank ${name}, only ${name} sees your name. Nobody sees “Not for me”.` : "";
  }
  if (said === "thanks") return `Kept in this browser for now. Once thanks are sent, ${name} sees your name.`;
  return place === "page"
    ? `A thank stays in this browser for now. Once thanks are sent, ${name} sees your name. “Not for me” is never sent.`
    : "";
}

/**
 * Whether a review of the person's own says who thanked them. Until thanks reach writers, only the
 * made-up stand-in log does (`ownLogs` false), with its made-up names: nobody can have thanked a real person yet.
 */
export function showsThanksReceived(ownLogs: boolean, reachesWriter: boolean = THANKS_REACH_WRITER): boolean {
  return reachesWriter || !ownLogs;
}
