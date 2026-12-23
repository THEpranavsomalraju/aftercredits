import { AWARD_FIRST_YEAR, AWARD_PERSON_MAX_CHARS, WIKIDATA_USER_AGENT, WIKIPEDIA_PLACE_MAX_CHARS, WIKIPEDIA_TIMEOUT_MS } from "@/lib/config";
import { askWikimedia } from "./ask";
import { awardWritten, ceremonyYear, plainWords } from "./catalogue";
import { decodeEntities, tableGrid, textOf, wikiTables, type Cell } from "./html";
import type { SourceAward } from "./types";

// Reads a film's awards, and the day it was first shown, from its article on the English Wikipedia.
//
// Wikipedia's text is under the CC BY-SA 4.0 licence, so the film page credits the article and links to it
// and to the licence. We take facts from its tables (who won what, and when). We never copy its sentences.
//
// We read the ordinary article address (/wiki/Title), which Wikipedia's robots file allows and its
// robot policy asks programs to use: https://wikitech.wikimedia.org/wiki/Robot_policy

const ARTICLE_URL = "https://en.wikipedia.org/wiki/";

/** True for text that can be the title of a Wikipedia article. Check this before putting one in an address. */
export function isArticleTitle(title: string): boolean {
  // Wikipedia allows no title over 255 characters, and none with these characters.
  return title.trim() !== "" && title.length <= 255 && !/[#<>[\]{}|\n]/.test(title);
}

/** The address of an article. Wikipedia writes the spaces of a title as underscores. */
export function articleUrl(title: string): string {
  return ARTICLE_URL + encodeURIComponent(title.replace(/ /g, "_"));
}

/**
 * The part of a film's article under its "Accolades" or "Awards" heading, down to the next heading of the
 * same size or bigger. "" when the article has no such heading.
 */
export function accoladesPart(articleHtml: string): string {
  // Every heading, with its size (2 is the biggest inside an article) and the name the page gives it.
  const headings = [...articleHtml.matchAll(/<h([2-4])\b[^>]*?\bid="([^"]*)"/gi)].map((found) => ({
    size: Number(found[1]),
    id: found[2],
    at: found.index,
  }));

  const start = headings.findIndex((heading) => /^(accolades|awards)(_|$)/i.test(heading.id));
  if (start === -1) return "";
  const end = headings.find((heading, index) => index > start && heading.size <= headings[start].size);
  return articleHtml.slice(headings[start].at, end?.at);
}

/**
 * The title of the film's own list of awards, when its article points to one: "List of accolades received
 * by Lady Bird (film)". Only a "Main article" note under the awards heading counts, because the links at the
 * foot of an article point to other films' lists. Undefined when there is none.
 */
export function accoladesListTitle(articleHtml: string): string | undefined {
  const notes = accoladesPart(articleHtml).match(/<div\b[^>]*class="[^"]*\bhatnote\b[^"]*"[\s\S]*?<\/div>/gi) ?? [];
  for (const note of notes) {
    const link = /title="(List of (?:accolades|awards and nominations) received by [^"]+)"/.exec(note);
    const title = link ? decodeEntities(link[1]) : "";
    if (isArticleTitle(title)) return title;
  }
  return undefined;
}

// The headings a table of awards gives its columns, after plainWords(). Tables differ, so each has a few.
const GIVER_HEADINGS = ["award", "awards", "award ceremony", "award film festival", "award festival", "ceremony", "organization", "organisation", "association", "festival", "event"];
const CATEGORY_HEADINGS = ["category"];
const DATE_HEADINGS = ["date of ceremony", "date", "year", "ceremony date"];
const PEOPLE_HEADINGS = ["recipient", "recipients", "recipient s", "nominee", "nominees", "nominee s", "recipients and nominees", "recipient s and nominee s", "subject"];
const RESULT_HEADINGS = ["result", "results", "outcome"];

/** Which column is which. With no "giver" column, the giver is a heading across the table above its awards. */
type Columns = { giver?: number; category: number; result: number; date?: number; people?: number };

/**
 * Which column is which, from a table's row of headings. Undefined unless it has a category and a result.
 * Most tables have a column for who gave the award. Some instead put each giver on a row of its own,
 * right across the table, with its awards on the rows below.
 */
function columnsOf(headings: (Cell | undefined)[]): Columns | undefined {
  const names = headings.map((cell) => (cell ? plainWords(textOf(cell.html)) : ""));
  const find = (known: string[]) => {
    const at = names.findIndex((name) => known.includes(name));
    return at === -1 ? undefined : at;
  };

  const result = find(RESULT_HEADINGS);
  let category = find(CATEGORY_HEADINGS);
  let giver = find(GIVER_HEADINGS);
  // Some tables call the columns "Organization" and "Award": there "Award" is the category.
  if (category === undefined) {
    const award = names.indexOf("award");
    giver = find(GIVER_HEADINGS.filter((name) => name !== "award"));
    if (award !== -1) category = award;
  }
  if (category === undefined || result === undefined) return undefined;
  return { giver, category, result, date: find(DATE_HEADINGS), people: find(PEOPLE_HEADINGS) };
}

/** The one year written in a piece of text: "January 7, 2018" gives 2018. Undefined when there is none, or two. */
export function oneYear(text: string): number | undefined {
  const years = new Set(text.match(/\b(1[89]|20)\d{2}\b/g) ?? []);
  if (years.size !== 1) return undefined;
  const year = Number([...years][0]);
  return year >= AWARD_FIRST_YEAR ? year : undefined;
}

/**
 * The ways a cell names something: its words, then the title of each article its words link to.
 * A table may write "BAFTA Award" and link it to "British Academy Film Awards", or write "Best Actor"
 * and link it to "Golden Globe Award for Best Actor – Motion Picture Drama".
 */
function waysWritten(cell: Cell | undefined): string[] {
  const html = cell?.html ?? "";
  const linked = [...html.matchAll(/<a\b[^>]*\btitle="([^"]*)"/gi)].map((link) => decodeEntities(link[1]));
  return [textOf(html), ...linked];
}

/** The award a table row is about, by the first way its giver and its category are written that we know. */
function awardOfRow(row: (Cell | undefined)[], columns: Columns, giverCell: Cell | undefined): string | undefined {
  for (const giver of waysWritten(giverCell)) {
    for (const category of waysWritten(row[columns.category])) {
      const name = awardWritten(giver, category);
      if (name !== undefined) return name;
    }
  }
  return undefined;
}

/**
 * The year of the ceremony a table row is about. It is the first of these that is there: the year in the
 * date column, a year in the giver's name ("2019 Cannes Film Festival"), and the year that follows from a
 * numbered ceremony, as the giver's cell names it or links to it ("49th Academy Awards" was in 1977).
 */
function yearOfRow(row: (Cell | undefined)[], columns: Columns, giverCell: Cell | undefined): number | undefined {
  const dated = columns.date === undefined ? undefined : oneYear(textOf(row[columns.date]?.html ?? ""));
  if (dated !== undefined) return dated;

  for (const written of waysWritten(giverCell)) {
    const year = oneYear(written) ?? ceremonyYear(written);
    if (year !== undefined) return year;
  }
  return undefined;
}

/**
 * The people named in a table cell: "Julius J. Epstein, Philip G. Epstein and Howard Koch" gives three.
 * A title in italics is a film and not a person, and a note in brackets ("also for Bugsy Malone") is not a name.
 *
 * Every name must be a full one, of two words or more. If any is not, the whole cell gives nobody:
 * "Joel and Ethan Coen" would otherwise give a person called "Joel", and "Daniels" is two people.
 */
export function peopleIn(cellHtml: string): string[] {
  const text = textOf(cellHtml.replace(/<i\b[\s\S]*?<\/i>/gi, "")).replace(/\([^()]*\)/g, "");
  const names = text
    .split(/[;,&]|\band\b/)
    .map((name) => name.trim())
    // Not a name: nothing at all, and the "Jr." left over after a comma.
    .filter((name) => name !== "" && !/^(jr|sr)\.?$/i.test(name));
  // A full name: letters and no digits, in two words or more. "The cast of Lady Bird" is not a person.
  const allFull = names.every(
    (name) => /^\p{L}[\p{L}\p{M}.'’-]*( [\p{L}\p{M}.'’-]+)+$/u.test(name) && !/^the /i.test(name) && name.length <= AWARD_PERSON_MAX_CHARS,
  );
  return allFull ? [...new Set(names)] : [];
}

/**
 * The awards in one table of a Wikipedia page, each award and result once, with everyone named for it.
 * Only a row that says "Won" or "Nominated", for an award written in a way we know, is read.
 * A table that is not a table of awards gives nothing.
 */
export function awardsInTable(tableHtml: string): SourceAward[] {
  const grid = tableGrid(tableHtml);
  // The headings are on the first row, or the second when the first is a title across the whole table.
  const headingRow = grid.slice(0, 3).findIndex((row) => columnsOf(row) !== undefined);
  if (headingRow === -1) return [];
  const columns = columnsOf(grid[headingRow])!;

  const awards = new Map<string, SourceAward>();
  // The giver named on a row of its own, for the tables with no giver column.
  let giverAbove: Cell | undefined;
  for (const row of grid.slice(headingRow + 1)) {
    // A row that is one cell from side to side names the giver of the rows under it.
    if (row.length > 1 && row.every((cell) => cell === row[0])) {
      giverAbove = row[0];
      continue;
    }
    const giverCell = columns.giver === undefined ? giverAbove : row[columns.giver];

    const result = plainWords(textOf(row[columns.result]?.html ?? ""));
    if (result !== "won" && result !== "nominated") continue;

    const name = awardOfRow(row, columns, giverCell);
    if (name === undefined) continue;

    const won = result === "won";
    const key = `${name}|${won}`;
    const award = awards.get(key) ?? { name, won, people: [] };
    awards.set(key, award);

    award.year ??= yearOfRow(row, columns, giverCell);

    const people = columns.people === undefined ? [] : peopleIn(row[columns.people]?.html ?? "");
    for (const person of people) if (!award.people.includes(person)) award.people.push(person);
  }
  return [...awards.values()];
}

/** The awards in every table of a piece of a Wikipedia page. When two tables tell of the same award, the first is kept. */
export function awardsInHtml(html: string): SourceAward[] {
  const awards = new Map<string, SourceAward>();
  for (const table of wikiTables(html)) {
    for (const award of awardsInTable(table)) {
      const key = `${award.name}|${award.won}`;
      if (!awards.has(key)) awards.set(key, award);
    }
  }
  return [...awards.values()];
}

/** The first day a film was shown, as the box at the top of its Wikipedia article gives it. */
export type FirstRelease = {
  /** The day, as year-month-day. */
  date: string;
  /** What the article writes after the day, in brackets: "New York City", "Cannes", "France". "" when nothing. */
  place: string;
};

/**
 * The first of the release dates in the box at the top of a film's article.
 * Wikipedia writes each as "August 4, 1954 (1954-08-04) (New York City)", the middle part hidden from readers.
 * Undefined when the box has no release date written that way.
 */
export function firstRelease(articleHtml: string): FirstRelease | undefined {
  const rows = articleHtml.matchAll(/<th\b[^>]*\binfobox-label\b[^>]*>([\s\S]*?)<\/th>\s*<td\b[^>]*>([\s\S]*?)<\/td>/gi);
  for (const [, label, value] of rows) {
    if (!/^release dates?$/.test(plainWords(textOf(label)))) continue;

    // The first date is everything up to the end of the first line of the list.
    const first = value.split(/<\/li>|<br\b/i)[0];
    const day = /<span\b[^>]*\bbday\b[^>]*>(\d{4}-\d{2}-\d{2})<\/span>/i.exec(first);
    if (!day) return undefined;
    // What follows the hidden date, less the bracket that closes it.
    const after = textOf(first.slice(day.index + day[0].length)).replace(/^\)\s*/, "");
    const place = /^\(([^()]+)\)$/.exec(after)?.[1].trim() ?? "";
    return { date: day[1], place: place.length <= WIKIPEDIA_PLACE_MAX_CHARS ? place : "" };
  }
  return undefined;
}

/** What we read from Wikipedia about one film. */
export type WikipediaFilm = {
  awards: SourceAward[];
  /** The title of the page the awards were read from: the film's article, or its own list of awards. */
  awardsPage: string;
  firstRelease?: FirstRelease;
};

/** One Wikipedia page's HTML. Throws when Wikipedia does not answer with one. */
async function fetchPage(title: string): Promise<string> {
  return askWikimedia(articleUrl(title), {
    headers: { "User-Agent": WIKIDATA_USER_AGENT, Accept: "text/html" },
    timeoutMs: WIKIPEDIA_TIMEOUT_MS,
  });
}

/**
 * A film's awards and first release from its Wikipedia article, by the article's title.
 * When the article points to the film's own list of awards, the awards come from that list: one more request.
 * Never throws. Null means Wikipedia did not answer properly, so the caller knows this is missing and not just empty.
 */
export async function fetchWikipediaFilm(articleTitle: string): Promise<WikipediaFilm | null> {
  if (!isArticleTitle(articleTitle)) return null;
  try {
    const article = await fetchPage(articleTitle);
    const release = firstRelease(article);
    const listTitle = accoladesListTitle(article);
    const film: WikipediaFilm =
      listTitle === undefined
        ? { awards: awardsInHtml(accoladesPart(article)), awardsPage: articleTitle }
        : { awards: awardsInHtml(await fetchPage(listTitle)), awardsPage: listTitle };
    if (release) film.firstRelease = release;
    return film;
  } catch (error) {
    console.warn(`Could not load "${articleTitle}" from Wikipedia, leaving its awards out.`, error);
    return null;
  }
}
