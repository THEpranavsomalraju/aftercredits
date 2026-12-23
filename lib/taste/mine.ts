import { filmKeyOf, type MyLog } from "@/lib/logs/mine";
import type { Catalogue } from "@/lib/logs/view";
import { buildTasteStory, type FilmForStory, type LogForStory, type TasteStory } from "./story";

/**
 * A person's taste story from their own logs, or null when they have finished too few films.
 *
 * A film in the catalogue is known in full. A film brought from another place is known by its
 * title, year and poster only, so the story leaves out what it cannot say honestly about all
 * the films: the hours, the runtime line, and the top genre (see buildTasteStory).
 */
export function myTasteStory(logs: MyLog[], catalogue: Catalogue): TasteStory | null {
  const films = new Map<string, FilmForStory>();
  const forStory: LogForStory[] = logs.map((log) => {
    const key = filmKeyOf(log.film);
    if (!films.has(key)) {
      const known = catalogue.find(log.film);
      films.set(key, {
        id: key,
        title: known?.title ?? log.film.title,
        poster: known?.poster ?? log.film.poster,
        runtime: known?.runtime ?? 0,
        genre: known?.genre ?? "",
        year: known?.year ?? log.film.year,
        accent: known?.accent ?? log.film.accent,
      });
    }
    const { film, ...rest } = log;
    void film;
    return { ...rest, filmId: key };
  });
  return buildTasteStory(forStory, [...films.values()]);
}
