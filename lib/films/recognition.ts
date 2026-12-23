import type { FilmAwardsFound } from "@/lib/awards/film";
import type { SourceCredit } from "@/lib/awards/types";
import { AWARD_PEOPLE_SHOWN, FILM_AWARDS_SHOWN } from "@/lib/config";
import { formatFullDate } from "@/lib/format";
import { checkedPremiere } from "@/lib/tmdb/premiere";
import type { Film, FilmAward, FilmAwards, FilmPremiere } from "./types";

/** One row of the recognition block on a film page: a label ("Won"), then one or more lines of text. */
export type RecognitionRow = {
  label: string;
  lines: string[];
  /** True for the nominations, which the page sets quieter and together on one wrapped line. */
  quiet?: boolean;
  /** The awards past the first few, which stay closed until the reader opens them: "and 6 more". */
  more?: { summary: string; lines: string[] };
};

/** Everything the recognition block shows: its rows, and the sources to credit under them. */
export type Recognition = {
  rows: RecognitionRow[];
  /** Where the awards and a checked premiere came from. Empty when neither is shown. */
  credits: SourceCredit[];
};

/**
 * How a film was received, top to bottom: its premiere, the awards it won, the ones it was nominated for,
 * and the National Film Registry. A row with nothing to say is left out. We never say a film has no awards.
 *
 * "found" is the fuller answer from lib/awards. Without it (still loading, or no source answered) the rows
 * are built from what the film already has: the awards on the film's own Wikidata page, and TMDB's premiere.
 */
export function recognition(film: Film, found?: FilmAwardsFound | null): Recognition {
  const details = film.details;
  if (!details) return { rows: [], credits: [] };

  const premiere = found
    ? checkedPremiere(details.premiere, details.earliestPremiere, found.firstRelease)
    : details.premiere;
  const credits = found ? [...found.credits] : [];
  const rows: RecognitionRow[] = [];

  if (premiere) {
    rows.push({ label: "Premiered", lines: [`${premiere.place}, ${formatFullDate(premiere.date)}`] });
    // Wikipedia is credited when it changed what we show: it confirmed a premiere, or named the festival.
    if (found?.article && !samePremiere(premiere, details.premiere)) credits.push(found.article);
  }

  if (found && found.awards.length > 0) {
    rows.push(...foundAwardRows(found.awards));
  } else if (details.awards) {
    // Nothing fuller: either no source answered, or the one that did had none of this film's awards.
    rows.push(...firstAwardRows(details.awards));
    if (film.wikidataId) {
      credits.push({ source: "wikidata", title: "Wikidata", url: `https://www.wikidata.org/wiki/${film.wikidataId}` });
    }
  }

  if (details.registryYear !== undefined) {
    rows.push({ label: "Registry", lines: [`National Film Registry, added ${details.registryYear}`] });
  }
  // The same page is credited once, even when both the awards and the premiere came from it.
  const once = credits.filter((credit, index) => credits.findIndex((other) => other.url === credit.url) === index);
  return { rows, credits: once };
}

function samePremiere(a: FilmPremiere, b: FilmPremiere | undefined): boolean {
  return b !== undefined && a.place === b.place && a.date === b.date;
}

/**
 * The fuller awards as a "Won" row and a "Nominated for" row. The first FILM_AWARDS_SHOWN awards are listed,
 * wins first. The rest are all there too, closed until the reader opens them.
 */
function foundAwardRows(awards: FilmAward[]): RecognitionRow[] {
  const listed = awards.slice(0, FILM_AWARDS_SHOWN);
  const rest = awards.slice(FILM_AWARDS_SHOWN);

  const rows: RecognitionRow[] = [];
  for (const won of [true, false]) {
    const lines = listed.filter((award) => award.won === won).map(awardText);
    const closed = rest.filter((award) => award.won === won).map(awardText);
    if (lines.length === 0 && closed.length === 0) continue;

    const row: RecognitionRow = { label: won ? "Won" : "Nominated for", lines };
    if (!won) row.quiet = true;
    if (closed.length > 0) {
      const count = lines.length > 0 ? `and ${closed.length} more` : `${closed.length} ${closed.length === 1 ? "award" : "awards"}`;
      row.more = { summary: count, lines: closed };
    }
    rows.push(row);
  }
  return rows;
}

/**
 * The awards a film already has before the fuller ones arrive, as the same two rows.
 * Here the awards past the first few are only counted, so the count is a last line: "and 6 more".
 */
export function firstAwardRows(awards: FilmAwards): RecognitionRow[] {
  const rows: RecognitionRow[] = [];
  for (const won of [true, false]) {
    const lines = awards.shown.filter((award) => award.won === won).map(awardText);
    const more = won ? awards.moreWins : awards.moreNominations;
    if (lines.length === 0 && more === 0) continue;

    if (more > 0) lines.push(lines.length > 0 ? `and ${more} more` : `${more} ${more === 1 ? "award" : "awards"}`);
    rows.push(won ? { label: "Won", lines } : { label: "Nominated for", lines, quiet: true });
  }
  return rows;
}

/**
 * "Golden Bear, 1957", or "Academy Award for Best Actress, 2018 (Saoirse Ronan)" for a person's award.
 * The name stands alone when we do not know the year.
 */
export function awardText(award: FilmAward): string {
  const dated = award.year === undefined ? award.name : `${award.name}, ${award.year}`;
  const people = peopleText(award.people ?? []);
  return people === "" ? dated : `${dated} (${people})`;
}

/** "A", "A and B", "A, B and C", and past AWARD_PEOPLE_SHOWN names "A, B, C and 2 others". */
function peopleText(people: string[]): string {
  if (people.length <= 1) return people.join("");
  if (people.length > AWARD_PEOPLE_SHOWN) {
    const others = people.length - AWARD_PEOPLE_SHOWN;
    return `${people.slice(0, AWARD_PEOPLE_SHOWN).join(", ")} and ${others} ${others === 1 ? "other" : "others"}`;
  }
  return `${people.slice(0, -1).join(", ")} and ${people[people.length - 1]}`;
}

/**
 * The sentence that says what on a film page came from Wikidata, so it is only said about what is shown:
 * "The aspect ratio and colour come from Wikidata." "" when nothing did.
 * The awards are not in it: they are credited next to themselves, because they can have two sources.
 */
export function wikidataSentence(details: Film["details"]): string {
  if (!details) return "";

  const things = [];
  if (details.aspectRatio) things.push("aspect ratio");
  if (details.colour) things.push("colour");
  if (details.registryYear !== undefined) things.push("National Film Registry year");
  if (things.length === 0) return "";

  const verb = things.length === 1 ? "comes" : "come";
  const last = things.pop();
  const list = things.length > 0 ? `${things.join(", ")} and ${last}` : last;
  return `The ${list} ${verb} from Wikidata.`;
}
