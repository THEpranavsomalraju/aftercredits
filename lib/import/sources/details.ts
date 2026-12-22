import { z } from "zod";
import { LOG_VERSION_NOTE_MAX_CHARS, LOG_WATCHED_WITH_MAX_CHARS, LOG_WHERE_MAX_CHARS } from "@/lib/config";
import { cutSchema, howWatchedSchema } from "@/lib/logs/log";

/**
 * The details of a log that came back from our own download: how it was watched, which cut,
 * the three written details, and the three choices. A film from any other place has none.
 * Every part is optional, and a choice that is left out means no.
 */
export const logDetailsSchema = z.object({
  howWatched: howWatchedSchema.optional(),
  cut: cutSchema.optional(),
  versionNote: z.string().min(1).max(LOG_VERSION_NOTE_MAX_CHARS).optional(),
  where: z.string().min(1).max(LOG_WHERE_MAX_CHARS).optional(),
  /** Who they saw it with. Only the person themself ever sees this. */
  watchedWith: z.string().min(1).max(LOG_WATCHED_WITH_MAX_CHARS).optional(),
  didNotFinish: z.literal(true).optional(),
  onlyMe: z.literal(true).optional(),
  spoilers: z.literal(true).optional(),
});

export type LogDetails = z.infer<typeof logDetailsSchema>;
