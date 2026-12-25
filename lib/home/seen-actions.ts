"use server";

import { whoIsAsking } from "@/lib/auth/session";
import { overLimit } from "@/lib/limits";
import { tmdbIdSchema } from "@/lib/logs/wire";
import type { RowToFill } from "./seen-rows";
import { relatedTo } from "./seen-source";

/**
 * The row that joins "Seen any of these?" after a person rates a film there (#336): more by its director, or
 * more from its year. `tmdbId` is the film they rated. Null when there is no such row, and for anything that
 * is not a TMDB id, anyone who is not signed in, and anyone over the limit: the page is complete without it.
 *
 * Nothing here is about the person asking, and nothing is saved. The browser takes out the films they have logged.
 */
export async function relatedRowFor(tmdbId: unknown): Promise<RowToFill | null> {
  const asker = await whoIsAsking();
  if (!asker.signedIn) return null;
  const parsed = tmdbIdSchema.safeParse(tmdbId);
  if (!parsed.success) return null;
  if ((await overLimit("seen-related", asker.id)) !== null) return null;

  try {
    return await relatedTo(parsed.data, new Date());
  } catch (error) {
    console.warn(`No row to go with film ${parsed.data}.`, error);
    return null;
  }
}
