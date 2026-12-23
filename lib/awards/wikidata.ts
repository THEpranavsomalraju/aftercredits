import { z } from "zod";
import { WIKIDATA_QUERY_MAX_ROWS, WIKIDATA_TIMEOUT_MS, WIKIDATA_USER_AGENT } from "@/lib/config";
import { isWikidataId } from "@/lib/wikidata/film";
import { awardNameOfId, isPersonAward } from "./catalogue";
import { askWikimedia } from "./ask";
import type { SourceAward } from "./types";

// Reads a film's awards from Wikidata's query service, in one request for the whole film.
//
// Wikidata keeps an award in one of two places. A film's own award (Best Picture) is a statement on the
// film's page. A person's award (Best Actress) is usually a statement on the person's page, with a note
// saying which film it was "for work" on. One query reads both, so we never make a request per person.

const QUERY_URL = "https://query.wikidata.org/sparql";

/**
 * The query for one film, in SPARQL, the language Wikidata's query service speaks. It has four parts:
 * awards the film won, awards it was nominated for, and the same two for people "for work" on the film.
 *
 * Wikidata's names: P166 is "award received", P1411 "nominated for", P1686 "for work",
 * P585 "point in time", P1346 "winner" and P2453 "nominee". "p:" reaches a statement, "ps:" its value,
 * "pq:" a note on it, and "pqv:" a note's full value, which for a date says how exact the date is.
 *
 * A person's name is only looked up inside the part that found the person. Looked up outside it, a
 * statement with no person would match every name in Wikidata, and the answer would be enormous.
 * A name is in English, or in "mul", where Wikidata now keeps names that are the same in every language.
 */
export function awardsQuery(filmId: string): string {
  if (!isWikidataId(filmId)) throw new Error("Not a Wikidata id");
  const name = (person: string) =>
    `OPTIONAL { ${person} rdfs:label ?english FILTER(LANG(?english) = "en") } ` +
    `OPTIONAL { ${person} rdfs:label ?anyLanguage FILTER(LANG(?anyLanguage) = "mul") }`;

  // The day of the award, and how exactly Wikidata knows it: 9 is to the year, 11 to the day.
  const DATED = "OPTIONAL { ?statement pqv:P585 ?when . ?when wikibase:timeValue ?date ; wikibase:timePrecision ?precision }";

  return `SELECT ?kind ?award ?date ?precision ?rank ?person ?english ?anyLanguage WHERE {
  {
    wd:${filmId} p:P166 ?statement . ?statement ps:P166 ?award ; wikibase:rank ?rank . BIND("film-won" AS ?kind)
    ${DATED}
    OPTIONAL { ?statement pq:P1346 ?person . ${name("?person")} }
  } UNION {
    wd:${filmId} p:P1411 ?statement . ?statement ps:P1411 ?award ; wikibase:rank ?rank . BIND("film-nominated" AS ?kind)
    ${DATED}
    OPTIONAL { ?statement pq:P2453 ?person . ${name("?person")} }
  } UNION {
    ?statement pq:P1686 wd:${filmId} . ?person p:P166 ?statement . ?statement ps:P166 ?award ; wikibase:rank ?rank . BIND("person-won" AS ?kind)
    ${DATED}
    ${name("?person")}
  } UNION {
    ?statement pq:P1686 wd:${filmId} . ?person p:P1411 ?statement . ?statement ps:P1411 ?award ; wikibase:rank ?rank . BIND("person-nominated" AS ?kind)
    ${DATED}
    ${name("?person")}
  }
}
LIMIT ${WIKIDATA_QUERY_MAX_ROWS}`;
}

// One value in a row of the answer. A link to a page is its full address: "http://www.wikidata.org/entity/Q41417".
const valueSchema = z.object({ value: z.string() });

// One row of the answer. Only "kind" and "award" are always there.
const rowSchema = z.object({
  kind: valueSchema,
  award: valueSchema,
  date: valueSchema.optional(),
  precision: valueSchema.optional(),
  rank: valueSchema.optional(),
  english: valueSchema.optional(),
  anyLanguage: valueSchema.optional(),
});

const answerSchema = z.object({ results: z.object({ bindings: z.array(z.unknown()) }) });

// How Wikidata numbers a date known only to the year. A bigger number is more exact: 11 is to the day.
const YEAR_PRECISION = 9;

// The four parts of the query, as each row names the part it came from.
const KINDS = new Set(["film-won", "film-nominated", "person-won", "person-nominated"]);

/**
 * The awards in the query service's answer, each award and result once, with everyone named for it.
 * A row we cannot read, an award we do not show, and a statement Wikidata's editors marked as wrong are left out.
 * Throws when the answer as a whole is not the shape we expect.
 */
export function awardsFromAnswer(answer: unknown): SourceAward[] {
  const awards = new Map<string, SourceAward>();

  for (const unread of answerSchema.parse(answer).results.bindings) {
    const row = rowSchema.safeParse(unread);
    if (!row.success || !KINDS.has(row.data.kind.value)) continue;
    // "deprecated" marks a statement Wikidata's editors know to be wrong.
    if (row.data.rank?.value.endsWith("DeprecatedRank")) continue;

    const name = awardNameOfId(row.data.award.value.replace(/^.*\//, ""));
    if (name === undefined) continue;
    // A film's own award (the Golden Lion) is only believed from the film's page. On a director's page it is
    // sometimes a mistake: one such statement gives Oldboy a Venice prize that it never won.
    if (row.data.kind.value.startsWith("person-") && !isPersonAward(name)) continue;

    const won = row.data.kind.value.endsWith("-won");
    const key = `${name}|${won}`;
    const award = awards.get(key) ?? { name, won, people: [] };
    awards.set(key, award);

    // A day as the query service writes it: "2018-03-04T00:00:00Z". A year alone is "2018-01-01T00:00:00Z".
    const year = /^(\d{4})-/.exec(row.data.date?.value ?? "");
    if (year) {
      // A date known only to the year (9) may be the film's year and not the ceremony's. merge.ts decides what to do with it.
      const toTheYear = Number(row.data.precision?.value ?? YEAR_PRECISION) <= YEAR_PRECISION;
      const kind = toTheYear ? "roughYear" : "year";
      // The latest among the rows: a nomination is dated when it was announced, the win at the ceremony.
      award[kind] = Math.max(award[kind] ?? 0, Number(year[1]));
    }

    const person = (row.data.english ?? row.data.anyLanguage)?.value.trim();
    if (person && !award.people.includes(person)) award.people.push(person);
  }
  return [...awards.values()];
}

/**
 * A film's awards as Wikidata has them, on the film's page and on the pages of the people who made it.
 * Never throws. Null means Wikidata did not answer properly, so the caller knows they are missing and not just none.
 */
export async function fetchWikidataAwards(filmId: string): Promise<SourceAward[] | null> {
  if (!isWikidataId(filmId)) return null;
  try {
    const answer = await askWikimedia(`${QUERY_URL}?${new URLSearchParams({ query: awardsQuery(filmId) })}`, {
      headers: { "User-Agent": WIKIDATA_USER_AGENT, Accept: "application/sparql-results+json" },
      timeoutMs: WIKIDATA_TIMEOUT_MS,
    });
    return awardsFromAnswer(JSON.parse(answer));
  } catch (error) {
    console.warn(`Could not load the awards of ${filmId} from Wikidata, leaving them out.`, error);
    return null;
  }
}
