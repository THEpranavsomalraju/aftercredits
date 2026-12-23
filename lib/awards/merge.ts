import { AWARD_FIRST_YEAR } from "@/lib/config";
import { isActingAward, isCeremonyAward, isPersonAward, placeOfAward, plainWords } from "./catalogue";
import type { AwardSource, SourceAward, SourcedAward } from "./types";

// Makes one list of awards out of what Wikidata and Wikipedia each say. The rule, in order:
//
// 1. The same award from both sources is one award. A film cannot receive the same award twice,
//    so the award's name is enough to know it is the same one, even when the sources give different years.
// 2. The year is the ceremony's. Wikipedia's is used when it has one, because its tables give the day of
//    the ceremony. Otherwise Wikidata's, when Wikidata knows the day or the month. A date Wikidata knows
//    only to the year is used for a festival's prize, and left out for the Academy Awards, Golden Globes,
//    BAFTAs and Césars: those are held early in the year after the film came out, and on the films we
//    checked a year-only date was the film's year, one year early, about half the time.
//    An award with no year we can trust is still shown, without a year, and after the ones that have one.
// 3. A win beats a nomination: an award either source says was won is shown as won, and not also as a
//    nomination. Acting awards are the exception, decided person by person, because one actor can have
//    won while another from the same film was only nominated for the same award.
// 4. A person's award needs the person. When both sources name people for the same award and result,
//    Wikipedia's names are used, for the same reason as its year: Wikidata sometimes lists a directing
//    duo as a third person next to its two members. The two lists are never mixed, because the same
//    person spelled two ways would then show twice.
// 5. Every award keeps the sources that told us of it, so the page can credit them.
//
// Neither source is the awarding body's own record. No awarding body publishes one a program may read,
// so there is nothing above these two to settle a disagreement: the rule above does.

type BySource = Record<AwardSource, SourceAward[]>;

/** True when two names are the same person: "Tony Leung" and "Tony Leung Chiu-wai", "Takamasa Oe" and "Takamasa Ōe". */
export function samePerson(a: string, b: string): boolean {
  const wordsA = plainWords(a).split(" ");
  const wordsB = plainWords(b).split(" ");
  const [fewer, more] = wordsA.length <= wordsB.length ? [wordsA, wordsB] : [wordsB, wordsA];
  return fewer.every((word) => more.includes(word));
}

/** One source's entry for an award with one result. Undefined when it has none. */
function entry(awards: SourceAward[], name: string, won: boolean): SourceAward | undefined {
  return awards.find((award) => award.name === name && award.won === won);
}

/**
 * The year one source gives an award, from its win if it has one, else its nomination.
 * "rough" asks for the year the source knows with no day or month, which is less sure.
 */
function yearFrom(awards: SourceAward[], name: string, rough = false): number | undefined {
  const key = rough ? "roughYear" : "year";
  const year = entry(awards, name, true)?.[key] ?? entry(awards, name, false)?.[key];
  return year !== undefined && year >= AWARD_FIRST_YEAR ? year : undefined;
}

/** The award with its year, or with no "year" at all when there is none: never one set to undefined. */
function withYear(award: SourcedAward, year: number | undefined): SourcedAward {
  return year === undefined ? award : { ...award, year };
}

/** A film's own award: won if either source says so, else nominated. */
function filmAward(name: string, year: number | undefined, bySource: BySource): SourcedAward[] {
  const sources = Object.keys(bySource) as AwardSource[];
  for (const won of [true, false]) {
    const tellers = sources.filter((source) => entry(bySource[source], name, won) !== undefined);
    if (tellers.length > 0) return [withYear({ name, won, people: [], sources: tellers }, year)];
  }
  return [];
}

/** A person's award: who won it, then who else was nominated. Either part is left out when it names nobody. */
function personAward(name: string, year: number | undefined, bySource: BySource): SourcedAward[] {
  const merged: SourcedAward[] = [];
  let winners: string[] = [];

  for (const won of [true, false]) {
    // What each source says for this result, less anyone already known to have won. Wikipedia's comes first.
    const lists = (["wikipedia", "wikidata"] as const).map((source) => ({
      source,
      people: (entry(bySource[source], name, won)?.people ?? []).filter(
        (person) => !winners.some((winner) => samePerson(winner, person)),
      ),
    }));
    const named = lists.filter((list) => list.people.length > 0);
    if (named.length === 0) continue;

    const people = named[0].people;
    merged.push(withYear({ name, won, people, sources: named.map((list) => list.source) }, year));
    // Only an acting award can also have nominees who did not win.
    if (won && !isActingAward(name)) break;
    if (won) winners = people;
  }
  return merged;
}

/** Wins first. Then earlier years first, and an award with no year after the ones that have one. Then the bigger award first. */
function byResultThenYearThenAward(a: SourcedAward, b: SourcedAward): number {
  if (a.won !== b.won) return a.won ? -1 : 1;
  const yearA = a.year ?? Infinity;
  const yearB = b.year ?? Infinity;
  if (yearA !== yearB) return yearA < yearB ? -1 : 1;
  return placeOfAward(a.name) - placeOfAward(b.name);
}

/**
 * One list of a film's awards from what the two sources say, by the rule at the top of this file.
 * Pass an empty list for a source that did not answer.
 */
export function mergeAwards(wikidata: SourceAward[], wikipedia: SourceAward[]): SourcedAward[] {
  const bySource = { wikidata, wikipedia };
  const names = new Set([...wikidata, ...wikipedia].map((award) => award.name));

  const merged: SourcedAward[] = [];
  for (const name of names) {
    const year =
      yearFrom(wikipedia, name) ??
      yearFrom(wikidata, name) ??
      (isCeremonyAward(name) ? undefined : yearFrom(wikidata, name, true));
    merged.push(...(isPersonAward(name) ? personAward(name, year, bySource) : filmAward(name, year, bySource)));
  }
  return merged.sort(byResultThenYearThenAward);
}
