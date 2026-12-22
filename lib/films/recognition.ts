import { formatFullDate } from "@/lib/format";
import type { FilmAward, FilmAwards, FilmDetails } from "./types";

/** One row of the recognition block on a film page: "Awards", then one or more lines of text. */
export type RecognitionRow = {
  label: string;
  lines: string[];
  /**
   * The nominations, which the page sets quieter and together on one wrapped line after the lines above.
   * The last one may be a count of the ones not listed: "and 6 more nominations".
   */
  nominated?: string[];
};

/**
 * How a film was received, top to bottom: its festival premiere, its awards, and the National Film Registry.
 * A row with nothing to say is left out. We never say a film has no awards: it just has no row.
 */
export function recognitionRows(details: FilmDetails | undefined): RecognitionRow[] {
  if (!details) return [];

  const rows: RecognitionRow[] = [];
  if (details.premiere) {
    rows.push({ label: "Premiered", lines: [`${details.premiere.festival}, ${formatFullDate(details.premiere.date)}`] });
  }
  if (details.awards) {
    rows.push(awardsRow(details.awards));
  }
  if (details.registryYear !== undefined) {
    rows.push({ label: "Registry", lines: [`National Film Registry, added ${details.registryYear}`] });
  }
  return rows;
}

/**
 * A film's awards as one row. Each win has its own line: "Palme d'Or, 2019".
 * The nominations are kept apart, so a film with many does not become a wall of lines.
 * The awards that are counted and not listed come last: "and 6 more nominations".
 */
export function awardsRow(awards: FilmAwards): RecognitionRow {
  const lines = awards.shown.filter((award) => award.won).map(awardText);
  const nominated = awards.shown.filter((award) => !award.won).map(awardText);
  const more = moreText(awards);

  if (nominated.length === 0) {
    // Only when the cap is all wins is there something to count and no nomination to put it after.
    if (more) lines.push(`And ${more}`);
    return { label: "Awards", lines };
  }
  if (more) nominated.push(`and ${more}`);
  return { label: "Awards", lines, nominated };
}

/** "Golden Bear, 1957", or the name alone when we do not know the year. */
function awardText(award: FilmAward): string {
  return award.year === undefined ? award.name : `${award.name}, ${award.year}`;
}

/** "2 more wins and 6 more nominations", with only the parts that are not zero. "" when both are. */
function moreText(awards: FilmAwards): string {
  const parts = [];
  if (awards.moreWins > 0) parts.push(`${awards.moreWins} more ${awards.moreWins === 1 ? "win" : "wins"}`);
  if (awards.moreNominations > 0) {
    parts.push(`${awards.moreNominations} more ${awards.moreNominations === 1 ? "nomination" : "nominations"}`);
  }
  return parts.join(" and ");
}

/**
 * The sentence that says what on a film page came from Wikidata, so it is only said about what is shown:
 * "The aspect ratio, colour and awards come from Wikidata." "" when nothing did.
 */
export function wikidataSentence(details: FilmDetails | undefined): string {
  if (!details) return "";

  const things = [];
  if (details.aspectRatio) things.push("aspect ratio");
  if (details.colour) things.push("colour");
  if (details.awards) things.push("awards");
  if (details.registryYear !== undefined) things.push("National Film Registry year");
  if (things.length === 0) return "";

  const verb = things.length === 1 && things[0] !== "awards" ? "comes" : "come";
  const last = things.pop();
  const list = things.length > 0 ? `${things.join(", ")} and ${last}` : last;
  return `The ${list} ${verb} from Wikidata.`;
}
