import { z } from "zod";
import type { Reader } from "@/lib/logs/reader";
import { createPersonStore, type PersonStore } from "@/lib/person-store";
import { filmKeyOf } from "@/lib/logs/mine";
import type { Grading, RatedLogFilm } from "./guess";

// How tough a grader the person is, kept in this browser under their id (lib/person-store.ts),
// beside the rated films it was read from. Working it out takes a question to the server (lib/calls/actions.ts), and it is the
// same for every film, so it is worked out once and again only when those rated films change.
// A film page then needs nothing but its own film's usual rating, which it already has.

const keptGradingSchema = z.object({
  /** Names the rated films it was read from (see ratedSignature). A different one means it is out of date. */
  signature: z.string().min(1).max(4000),
  lift: z.number().min(-5).max(5),
  ratings: z.number().int().min(0),
  leftOut: z.number().int().min(0),
});

export type KeptGrading = z.infer<typeof keptGradingSchema>;

/** The films and ratings a grading was read from, as one text. It changes when any of them does. */
export function ratedSignature(rated: RatedLogFilm[]): string {
  return rated.length === 0 ? "none" : rated.map(({ film, rating }) => `${filmKeyOf(film)}=${rating}`).join(" ");
}

/** Reads the kept grading. Never throws: anything that is not one gives null. */
export function parseKeptGrading(text: string): KeptGrading | null {
  try {
    return keptGradingSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The grading to use for these rated films, or null when what is kept is for other films, or nothing is kept. */
export function gradingFor(kept: KeptGrading | null, signature: string): Grading | null {
  if (kept?.signature !== signature) return null;
  return { lift: kept.lift, ratings: kept.ratings, leftOut: kept.leftOut };
}

export type GradingStore = PersonStore<KeptGrading | null>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const GRADING_KEY = "grading:v1";

export function createGradingStore(hasSignIn?: boolean, reader?: Reader | null): GradingStore {
  return createPersonStore<KeptGrading | null>(GRADING_KEY, parseKeptGrading, null, hasSignIn, reader);
}

/** The store every screen uses. */
export const gradingStore: GradingStore = createGradingStore();
