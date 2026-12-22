import { demoLogs } from "@/lib/demo/logs";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import { buildTasteStory, type TasteStory } from "./story";

/**
 * The signed-in person's taste story, or null when they have not finished enough films for one.
 *
 * For now it is built from the demo's made-up log, on laptops and preview links only.
 * The live site has no logs yet, so it has no story. The Log API (#21) replaces the inside
 * of this function, and gives the story the person's name for the final card.
 */
export async function getMyTasteStory(): Promise<TasteStory | null> {
  if (isLiveSite()) return null;
  return buildTasteStory(demoLogs, await getDevFilms());
}
