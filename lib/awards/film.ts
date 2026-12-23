import { cacheLife } from "next/cache";
import { AWARDS_KEPT_FOR } from "@/lib/config";
import { mergeAwards } from "./merge";
import type { SourceCredit, SourcedAward } from "./types";
import { fetchWikidataAwards } from "./wikidata";
import { articleUrl, fetchWikipediaFilm, type FirstRelease, type WikipediaFilm } from "./wikipedia";

// The one function the film page calls for a film's awards. It asks Wikidata and Wikipedia,
// merges what they say (see merge.ts), and keeps the answer so they are asked again only after weeks.

/** A film's awards from every source that answered, and what the page must credit for them. */
export type FilmAwardsFound = {
  /** Wins first. Empty for a film with none of the awards we show. */
  awards: SourcedAward[];
  /** One for each source that gave at least one of the awards. */
  credits: SourceCredit[];
  /** The first release date in the film's Wikipedia article, for checking the premiere against. */
  firstRelease?: FirstRelease;
  /** The film's Wikipedia article, to credit when the first release date is shown. */
  article?: SourceCredit;
};

/**
 * Asks both sources about one film and merges the answers. Never throws.
 * "found" is null when no source answered. "answered" says whether both, one or neither did.
 * A film with no Wikipedia article is only asked about on Wikidata.
 */
export async function loadFilmAwards(
  wikidataId: string,
  wikipediaTitle: string,
): Promise<{ found: FilmAwardsFound | null; answered: keyof typeof AWARDS_KEPT_FOR }> {
  // A film with no article has nothing on Wikipedia to read, which is an answer and not a failure.
  const noArticle: WikipediaFilm = { awards: [], awardsPage: "" };
  // Each waits its turn in ask.ts, so asking for both here does not mean two requests at once.
  const [wikidata, wikipedia] = await Promise.all([
    fetchWikidataAwards(wikidataId),
    wikipediaTitle === "" ? noArticle : fetchWikipediaFilm(wikipediaTitle),
  ]);
  if (wikidata === null && wikipedia === null) return { found: null, answered: "failed" };

  const awards = mergeAwards(wikidata ?? [], wikipedia?.awards ?? []);
  const credits: SourceCredit[] = [];
  if (awards.some((award) => award.sources.includes("wikidata"))) {
    credits.push({ source: "wikidata", title: "Wikidata", url: `https://www.wikidata.org/wiki/${wikidataId}` });
  }
  if (wikipedia && awards.some((award) => award.sources.includes("wikipedia"))) {
    credits.push({ source: "wikipedia", title: wikipedia.awardsPage, url: articleUrl(wikipedia.awardsPage) });
  }

  const found: FilmAwardsFound = { awards, credits };
  if (wikipedia?.firstRelease) {
    found.firstRelease = wikipedia.firstRelease;
    found.article = { source: "wikipedia", title: wikipediaTitle, url: articleUrl(wikipediaTitle) };
  }
  return { found, answered: wikidata !== null && wikipedia !== null ? "complete" : "partial" };
}

/**
 * A film's awards, or null when neither source could be reached.
 *
 * "use cache" makes Next.js keep the answer. The film page shows this inside its own <Suspense>,
 * so a slow source never holds up the rest of the page, and a failed one leaves what the page already had.
 */
export async function getFilmAwards(wikidataId: string, wikipediaTitle: string): Promise<FilmAwardsFound | null> {
  "use cache";
  const { found, answered } = await loadFilmAwards(wikidataId, wikipediaTitle);
  // One call for each lifetime, because Next.js takes a lifetime's name only when it is written out.
  if (answered === "complete") cacheLife(AWARDS_KEPT_FOR.complete);
  else if (answered === "partial") cacheLife(AWARDS_KEPT_FOR.partial);
  else cacheLife(AWARDS_KEPT_FOR.failed);
  return found;
}
