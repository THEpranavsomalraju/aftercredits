import { z } from "zod";
import { IMPORT_TITLE_MAX_CHARS, LOG_STORED_TEXT_MAX_CHARS, LOGS_MAX } from "@/lib/config";
import { filmIdForTmdb, logDetailsSchema, type MyLog } from "@/lib/logs/mine";
import { isValidRating } from "@/lib/reviews";

// Before logs were kept in one place, the films from an import were kept apart, one entry per
// film. A browser that imported back then still has them. This reads them as logs, once, so
// nothing a person brought is lost (see takeKeptFilms in lib/logs/store.ts).
// Once the database holds logs (#4) and no browser has the old entries, this file can go.

const keptFilmSchema = z.object({
  tmdbId: z.number().int().positive(),
  title: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().optional(),
  poster: z.string().startsWith("https://image.tmdb.org/t/p/").max(300).optional(),
  rating: z.number().refine(isValidRating).optional(),
  review: z.object({ text: z.string().min(1).max(LOG_STORED_TEXT_MAX_CHARS) }).optional(),
  watchedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  log: logDetailsSchema.optional(),
  importId: z.string().min(1).max(64),
  importedAt: z.iso.datetime(),
});

/**
 * The films an older import kept, as logs: one log per film, under the import that brought
 * it, so that import can still be undone. Every review stays private, as it was. Never
 * throws: text that is not a list gives no logs, and an entry that cannot be read is dropped on its own.
 */
export function logsFromKept(text: string | null): MyLog[] {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];

  const logs: MyLog[] = [];
  const have = new Set<number>();
  for (const entry of stored) {
    const parsed = keptFilmSchema.safeParse(entry);
    if (!parsed.success || have.has(parsed.data.tmdbId)) continue;
    const { tmdbId, title, year, poster, rating, review, watchedOn, log, importId, importedAt } = parsed.data;
    have.add(tmdbId);
    logs.push({
      ...log,
      // The old entries had no id of their own. One film was kept once, so this is never there twice.
      id: `kept-${tmdbId}`,
      film: { filmId: filmIdForTmdb(tmdbId), tmdbId, title, ...(year !== undefined && { year }), ...(poster && { poster }) },
      ...(rating !== undefined && { rating }),
      ...(watchedOn && { watchedOn }),
      text: review?.text ?? "",
      ...(review && { unpublished: true as const }),
      loggedAt: importedAt,
      importId,
    });
  }
  return logs.slice(0, LOGS_MAX);
}
