import { z } from "zod";
import {
  FILM_ASPECT_RATIOS_SHOWN,
  WIKIDATA_IDS_PER_REQUEST,
  WIKIDATA_TIMEOUT_MS,
  WIKIDATA_USER_AGENT,
} from "@/lib/config";
import { toRecognition, type Recognition } from "./recognition";

// Talks to Wikidata (wikidata.org), where a film's aspect ratio, color, awards and registry year come from.
// Its facts are in the public domain. TMDB tells us each film's Wikidata id.
//
// Wikidata lets a visitor who does not say who they are make only about ten requests a minute,
// so we ask for many films in one request and never one request per film.

const API_URL = "https://www.wikidata.org/w/api.php";

// Wikidata's names for the two facts we read.
const ASPECT_RATIO = "P2061";
const COLOR = "P462";

/**
 * Wikidata stores an aspect ratio as a link to a page about that ratio, not as a number.
 * These are the pages for the ratios films are shot and shown in, each with the number film people write.
 * So 4:3 is 1.33, the Academy ratio (1.375) is 1.37, and 5:3 is 1.66. A page that is not here is ignored.
 * Checked against Wikidata in December 2026.
 */
const ASPECT_RATIOS = new Map<string, number>([
  ["Q20970430", 1], // 1:1
  ["Q71403635", 1.19], // 19:16, early sound films
  ["Q20970432", 1.33], // 4:3
  ["Q1541540", 1.37], // Academy ratio
  ["Q22987783", 1.43], // 10:7, IMAX film
  ["Q20970431", 1.5], // 3:2
  ["Q10397024", 1.66], // 1.66:1
  ["Q30302686", 1.66], // 5:3
  ["Q30302728", 1.75], // 7:4
  ["Q1383069", 1.78], // 16:9
  ["Q21037379", 1.85], // 1.85:1
  ["Q30302737", 1.9], // 1.90:1, digital IMAX
  ["Q4218095", 2], // 2:1
  ["Q28858964", 2.2], // 2.2:1, 70mm
  ["Q21062414", 2.35], // 2.35:1
  ["Q24668302", 2.39], // 2.39:1
  ["Q123923646", 2.4], // 2.4:1
  ["Q111217826", 2.55], // 2.55:1, early CinemaScope
  ["Q122643780", 2.76], // 2.76:1, Ultra Panavision 70
]);

// Wikidata's pages for "color" and "black-and-white". Any other page is ignored.
const IN_COLOR = "Q22006653";
const IN_BLACK_AND_WHITE = "Q838368";

/** What Wikidata says about how a film looks. A text is "" when Wikidata has nothing we can show. */
export type PictureFacts = {
  /** "2.39:1". Several ratios are joined with commas, the narrowest first: "1.37:1, 1.85:1". */
  aspectRatio: string;
  /** "Colour", "Black and white", or "Colour and black and white". */
  colour: string;
};

/** Everything we read about one film from Wikidata: how it looks (here) and how it was received (recognition.ts). */
export type FilmFacts = PictureFacts &
  Recognition & {
    /** The title of the film's article on the English Wikipedia: "Lady Bird (film)". Missing when it has none. */
    wikipediaTitle?: string;
  };

/** True for text shaped like a Wikidata id: "Q34414". Check this before putting an id in an address. */
export function isWikidataId(text: string): boolean {
  // Nine digits is far more than Wikidata has pages. A longer number makes it refuse the whole request.
  return /^Q[1-9]\d{0,8}$/.test(text);
}

/** A ratio the way film people write it, always with two decimals: 2.39 gives "2.39:1" and 2 gives "2.00:1". */
export function formatAspectRatio(ratio: number): string {
  return `${ratio.toFixed(2)}:1`;
}

/**
 * The aspect ratios behind these Wikidata pages as one line of text, the narrowest first.
 * Each ratio shows once, and at most FILM_ASPECT_RATIOS_SHOWN of them. "" when none is a ratio we know.
 */
export function aspectRatioText(pageIds: string[]): string {
  const known = pageIds.flatMap((id) => ASPECT_RATIOS.get(id) ?? []);
  const narrowestFirst = [...new Set(known)].sort((a, b) => a - b);
  return narrowestFirst.slice(0, FILM_ASPECT_RATIOS_SHOWN).map(formatAspectRatio).join(", ");
}

/** Whether these Wikidata pages say color, black and white, or both. "" when they say neither. */
export function colourText(pageIds: string[]): string {
  const color = pageIds.includes(IN_COLOR);
  const blackAndWhite = pageIds.includes(IN_BLACK_AND_WHITE);
  if (color && blackAndWhite) return "Colour and black and white";
  if (color) return "Colour";
  if (blackAndWhite) return "Black and white";
  return "";
}

// One statement about a film, where the value is a link to another Wikidata page.
// Only the parts we read. A statement of any other shape is skipped.
const linkStatementSchema = z.object({
  // "deprecated" marks a statement Wikidata's editors know to be wrong.
  rank: z.string(),
  mainsnak: z.object({ datavalue: z.object({ value: z.object({ id: z.string() }) }) }),
});

// One film in Wikidata's answer. "claims" is Wikidata's word for its statements, listed by fact.
const filmSchema = z.object({ claims: z.record(z.string(), z.array(z.unknown())) });

// The film's article on the English Wikipedia, which Wikidata calls its "enwiki" site link.
const articleSchema = z.object({ sitelinks: z.object({ enwiki: z.object({ title: z.string().min(1) }) }) });

const answerSchema = z.object({ entities: z.record(z.string(), z.unknown()) });

/** The pages one fact links to, leaving out statements marked as wrong and ones we cannot read. */
function linkedPages(statements: unknown[] | undefined): string[] {
  return (statements ?? []).flatMap((statement) => {
    const read = linkStatementSchema.safeParse(statement);
    if (!read.success || read.data.rank === "deprecated") return [];
    return [read.data.mainsnak.datavalue.value.id];
  });
}

/**
 * Picks the aspect ratio and color out of one film as Wikidata describes it.
 * Never throws: a film that is missing, or not the shape we expect, gives two empty texts.
 */
export function toPictureFacts(wikidataFilm: unknown): PictureFacts {
  const film = filmSchema.safeParse(wikidataFilm);
  if (!film.success) return { aspectRatio: "", colour: "" };

  return {
    aspectRatio: aspectRatioText(linkedPages(film.data.claims[ASPECT_RATIO])),
    colour: colourText(linkedPages(film.data.claims[COLOR])),
  };
}

/** The title of a film's article on the English Wikipedia, as Wikidata gives it. Undefined when it gives none. */
export function wikipediaTitleOf(wikidataFilm: unknown): string | undefined {
  const film = articleSchema.safeParse(wikidataFilm);
  return film.success ? film.data.sitelinks.enwiki.title : undefined;
}

/**
 * Asks Wikidata about many films at once. Gives back the facts by Wikidata id.
 * An id that is not shaped like a Wikidata id is never sent, and a film Wikidata does not have is left out.
 *
 * Never throws. Null means Wikidata did not answer properly (it was down, slow, or said we ask too often),
 * so the caller knows the facts are missing and not just empty. "timeoutMs" is the longest one request may take.
 */
export async function fetchFilmFacts(
  wikidataIds: string[],
  timeoutMs = WIKIDATA_TIMEOUT_MS,
): Promise<Map<string, FilmFacts> | null> {
  const ids = [...new Set(wikidataIds.filter(isWikidataId))];
  const facts = new Map<string, FilmFacts>();

  try {
    // One request after another, never several at once, to stay well inside Wikidata's limits.
    for (let start = 0; start < ids.length; start += WIKIDATA_IDS_PER_REQUEST) {
      const asked = ids.slice(start, start + WIKIDATA_IDS_PER_REQUEST);
      const films = await wikidataFilms(asked, timeoutMs);
      for (const id of asked) {
        if (films[id] === undefined) continue;
        // All are read from the one answer, so the awards and the article's title cost no extra request.
        const wikipediaTitle = wikipediaTitleOf(films[id]);
        facts.set(id, {
          ...toPictureFacts(films[id]),
          ...toRecognition(films[id]),
          ...(wikipediaTitle !== undefined && { wikipediaTitle }),
        });
      }
    }
    return facts;
  } catch (error) {
    console.warn("Could not load film details from Wikidata, leaving them out.", error);
    return null;
  }
}

/** Wikidata's statements about these films, by id, not yet checked. Throws when Wikidata says no or takes too long. */
async function wikidataFilms(ids: string[], timeoutMs: number): Promise<Record<string, unknown>> {
  // "wbgetentities" is the documented way to read several pages in one request. "claims" asks for the statements,
  // and "sitelinks" for the film's article on each Wikipedia, of which we ask only for the English one.
  const query = new URLSearchParams({
    action: "wbgetentities",
    ids: ids.join("|"),
    props: "claims|sitelinks",
    sitefilter: "enwiki",
    format: "json",
  });
  const response = await fetch(`${API_URL}?${query}`, {
    headers: { "User-Agent": WIKIDATA_USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Wikidata answered ${response.status}`);
  return answerSchema.parse(await response.json()).entities;
}
