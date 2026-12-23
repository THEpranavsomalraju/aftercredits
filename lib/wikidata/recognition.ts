import { z } from "zod";
import { FILM_AWARDS_SHOWN } from "@/lib/config";
import type { FilmAward, FilmAwards } from "@/lib/films/types";

// Reads a film's awards and its place in the National Film Registry out of what Wikidata says about the film.
// These come from the same answer as the aspect ratio and color (see film.ts), so they cost no extra request.
//
// Wikidata keeps some awards on the page of the person who won them and not on the film's page.
// Those are not in the film's statements, so they are missing here. We do not make more requests to find them.

// Wikidata's names for the facts we read.
const AWARD_RECEIVED = "P166";
const NOMINATED_FOR = "P1411";
const PART_OF = "P361";
// The extra facts attached to a statement: the day of an award ceremony, and the day something began.
const POINT_IN_TIME = "P585";
const START_TIME = "P580";

// Wikidata's page for the National Film Registry of the United States.
const NATIONAL_FILM_REGISTRY = "Q823422";

/**
 * The awards we show, by their Wikidata page, each with the name we print.
 * Wikidata's answer gives only the page id, never the name, so an award that is not here is ignored.
 * The order matters: when two awards are from the same year, the one higher in this list shows first.
 * Two pages with the same name are one award whose category was once split (cinematography, by color).
 * Checked against Wikidata in December 2026.
 */
const AWARD_NAMES: [id: string, name: string][] = [
  ["Q179808", "Palme d'Or"],
  ["Q209459", "Golden Lion"],
  ["Q154590", "Golden Bear"],
  ["Q102427", "Academy Award for Best Picture"],
  ["Q103360", "Academy Award for Best Director"],
  ["Q103916", "Academy Award for Best Actor"],
  ["Q103618", "Academy Award for Best Actress"],
  ["Q106291", "Academy Award for Best Supporting Actor"],
  ["Q106301", "Academy Award for Best Supporting Actress"],
  ["Q41417", "Academy Award for Best Original Screenplay"],
  ["Q107258", "Academy Award for Best Adapted Screenplay"],
  ["Q131520", "Academy Award for Best Cinematography"],
  ["Q21995136", "Academy Award for Best Cinematography"], // the color category, until 1967
  ["Q21995139", "Academy Award for Best Cinematography"], // the black-and-white category, until 1967
  ["Q281939", "Academy Award for Best Film Editing"],
  ["Q488651", "Academy Award for Best Original Score"],
  ["Q277751", "Academy Award for Best Production Design"],
  ["Q277536", "Academy Award for Best Costume Design"],
  ["Q487136", "Academy Award for Best Makeup and Hairstyling"],
  ["Q830079", "Academy Award for Best Sound"],
  ["Q488645", "Academy Award for Best Sound Editing"],
  ["Q393686", "Academy Award for Best Visual Effects"],
  ["Q105304", "Academy Award for Best International Feature Film"],
  ["Q106800", "Academy Award for Best Animated Feature"],
  ["Q111332", "Academy Award for Best Documentary Feature Film"],
  ["Q844804", "Grand Prix, Cannes Film Festival"],
  ["Q510175", "Best Director, Cannes Film Festival"],
  ["Q944480", "Grand Jury Prize, Venice Film Festival"],
  ["Q1337827", "Silver Lion"],
  ["Q664212", "Silver Bear Grand Jury Prize"],
  ["Q706031", "Silver Bear for Best Director"],
  ["Q139184", "BAFTA Award for Best Film"],
  ["Q645595", "César Award for Best Film"],
  ["Q1011509", "Golden Globe for Best Motion Picture, Drama"],
  ["Q670282", "Golden Globe for Best Motion Picture, Musical or Comedy"],
];

const nameOfAward = new Map(AWARD_NAMES);
// Where each name first comes in the list. A lower number is a bigger award.
const placeOfAward = new Map<string, number>();
AWARD_NAMES.forEach(([, name], place) => {
  if (!placeOfAward.has(name)) placeOfAward.set(name, place);
});

/** What Wikidata says about how a film was received. A part is missing when Wikidata has nothing we can show. */
export type Recognition = {
  awards?: FilmAwards;
  /** The year the film was added to the National Film Registry. */
  registryYear?: number;
};

// A day as Wikidata writes it: "+1957-06-21T00:00:00Z". A year alone is "+1957-00-00T00:00:00Z".
const timeSchema = z.object({
  datavalue: z.object({ value: z.object({ time: z.string() }) }),
});

// One statement that links to another Wikidata page, with the extra facts attached to it, listed by fact.
// Only the parts we read. A statement of any other shape is skipped.
const statementSchema = z.object({
  // "deprecated" marks a statement Wikidata's editors know to be wrong.
  rank: z.string(),
  mainsnak: z.object({
    datavalue: z.object({ value: z.object({ id: z.string() }) }),
  }),
  qualifiers: z.record(z.string(), z.array(z.unknown())).optional(),
});

// One film in Wikidata's answer. "claims" is Wikidata's word for its statements, listed by fact.
const filmSchema = z.object({
  claims: z.record(z.string(), z.array(z.unknown())),
});

type Statement = {
  /** The Wikidata page the statement links to. */
  pageId: string;
  qualifiers: Record<string, unknown[]>;
};

/** The statements we can read, leaving out the ones marked as wrong. */
function readStatements(statements: unknown[] | undefined): Statement[] {
  return (statements ?? []).flatMap((statement) => {
    const read = statementSchema.safeParse(statement);
    if (!read.success || read.data.rank === "deprecated") return [];
    return [
      {
        pageId: read.data.mainsnak.datavalue.value.id,
        qualifiers: read.data.qualifiers ?? {},
      },
    ];
  });
}

/** The year of the first day we can read among these extra facts. Undefined when there is none. */
function yearOf(times: unknown[] | undefined): number | undefined {
  for (const time of times ?? []) {
    const read = timeSchema.safeParse(time);
    const year = read.success ? /^\+(\d{4})-/.exec(read.data.datavalue.value.time) : null;
    if (year) return Number(year[1]);
  }
  return undefined;
}

/** The awards we know among these statements, each award once. "won" says which kind of statement these are. */
function knownAwards(statements: unknown[] | undefined, won: boolean): FilmAward[] {
  const awards = new Map<string, FilmAward>();
  for (const statement of readStatements(statements)) {
    const name = nameOfAward.get(statement.pageId);
    if (name === undefined || awards.has(name)) continue;
    const year = yearOf(statement.qualifiers[POINT_IN_TIME]);
    awards.set(name, year === undefined ? { name, won } : { name, year, won });
  }
  return [...awards.values()];
}

/** Earlier years first, and an award with no year after the ones that have one. Then the bigger award first. */
function byYearThenAward(a: FilmAward, b: FilmAward): number {
  const yearA = a.year ?? Infinity;
  const yearB = b.year ?? Infinity;
  if (yearA !== yearB) return yearA < yearB ? -1 : 1;
  return (placeOfAward.get(a.name) ?? 0) - (placeOfAward.get(b.name) ?? 0);
}

/**
 * A film's awards from its Wikidata statements: the wins, then the nominations.
 * An award the film won is not also listed as a nomination. An award we do not know is left out.
 * At most FILM_AWARDS_SHOWN are listed and the rest are counted. Undefined when there is nothing to show.
 */
export function awardsFromClaims(claims: Record<string, unknown[]>): FilmAwards | undefined {
  const wins = knownAwards(claims[AWARD_RECEIVED], true).sort(byYearThenAward);
  const namesWon = new Set(wins.map((award) => award.name));
  const nominations = knownAwards(claims[NOMINATED_FOR], false)
    .filter((award) => !namesWon.has(award.name))
    .sort(byYearThenAward);

  const all = [...wins, ...nominations];
  if (all.length === 0) return undefined;

  const shown = all.slice(0, FILM_AWARDS_SHOWN);
  const winsShown = shown.filter((award) => award.won).length;
  return {
    shown,
    moreWins: wins.length - winsShown,
    moreNominations: nominations.length - (shown.length - winsShown),
  };
}

/**
 * The year a film was added to the National Film Registry, from its Wikidata statements.
 * Undefined when the film is not in the registry, or Wikidata does not say when it was added.
 */
export function registryYearFromClaims(claims: Record<string, unknown[]>): number | undefined {
  for (const statement of readStatements(claims[PART_OF])) {
    if (statement.pageId !== NATIONAL_FILM_REGISTRY) continue;
    const year = yearOf(statement.qualifiers[START_TIME]);
    if (year !== undefined) return year;
  }
  return undefined;
}

/**
 * Picks the awards and the registry year out of one film as Wikidata describes it.
 * Never throws: a film that is missing, or not the shape we expect, gives nothing.
 */
export function toRecognition(wikidataFilm: unknown): Recognition {
  const film = filmSchema.safeParse(wikidataFilm);
  if (!film.success) return {};

  const recognition: Recognition = {};
  const awards = awardsFromClaims(film.data.claims);
  const registryYear = registryYearFromClaims(film.data.claims);
  if (awards) recognition.awards = awards;
  if (registryYear !== undefined) recognition.registryYear = registryYear;
  return recognition;
}

// The fuller awards (lib/awards) read the same table, so an award added above shows there too.
export { AWARD_NAMES };
