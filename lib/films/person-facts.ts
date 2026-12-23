import { crewRoleLine, type PersonJob } from "./crew";

// The few lines at the top of a person's page: when and where they were born, how many films they have in the job on
// screen and over which years, and the start of TMDB's biography. Every word of it is a fact from TMDB.
// Everything here is a plain function of what it is given.

/** What the lines are worked out from. */
export type PersonFactsInput = {
  /** The days they were born and died, as year-month-day. Null when TMDB does not say. */
  born: string | null;
  died: string | null;
  /** Where they were born, as TMDB writes it. "" when it does not say. */
  birthplace: string;
  /** The job on screen. */
  role: PersonJob;
  /** How many released films they have in that job. */
  total: number;
  /** The years of the first and the last of those films. Missing when there are none. */
  years?: { first: number; last: number };
  /** How many of those films the page shows, which is fewer than the total for a long career. */
  shown: number;
};

const yearOf = (day: string | null): number | null => (day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Number(day.slice(0, 4)) : null);

/**
 * When and where a person was born, and when they died: "Born 1940 in New York City, New York, USA.",
 * "1910–1998, born in Tokyo, Japan." "" when TMDB says none of it.
 */
export function lifeLine({ born, died, birthplace }: Pick<PersonFactsInput, "born" | "died" | "birthplace">): string {
  const bornIn = yearOf(born);
  const diedIn = yearOf(died);
  const place = birthplace.trim();

  if (bornIn !== null && diedIn !== null) return `${bornIn}–${diedIn}${place && `, born in ${place}`}.`;
  if (bornIn !== null) return `Born ${bornIn}${place && ` in ${place}`}.`;
  if (diedIn !== null) return place ? `Born in ${place}, died ${diedIn}.` : `Died ${diedIn}.`;
  return place ? `Born in ${place}.` : "";
}

/**
 * The films a person has in the job on screen: "Acted in 72 films, 1969 to 2023.", "Directed 1 film, 1994."
 * A person with films to come and none out yet gets "No films out yet."
 * When the page shows fewer films than there are, a second sentence says which: "The newest 60 are shown."
 */
export function workLine({ role, total, years, shown }: Pick<PersonFactsInput, "role" | "total" | "years" | "shown">): string {
  if (total === 0) return "No films out yet.";

  const span = !years ? "" : years.first === years.last ? `, ${years.first}` : `, ${years.first} to ${years.last}`;
  const line = `${crewRoleLine(role, total)}${span}.`;
  // The films a person acted in are sorted by how well known they are, and every other job's by date.
  return shown < total ? `${line} The ${role === "acting" ? "best known" : "newest"} ${shown} are shown.` : line;
}

/** The line under a person's name: their life, then their films in the job on screen. */
export function personFacts(input: PersonFactsInput): string {
  return [lifeLine(input), workLine(input)].filter(Boolean).join(" ");
}

/** A biography in two parts. Put together again, "start" and "rest" are the whole text. */
export type CutBiography = {
  /** What is shown first. */
  start: string;
  /** What "More" adds. "" when the whole biography is short enough to show at once. */
  rest: string;
  /** True when the start stops in the middle of a sentence, so it is shown with an ellipsis after it. */
  midSentence: boolean;
};

// Short forms that end in a full stop without ending a sentence.
const SHORT_FORMS = new Set(["mr", "mrs", "ms", "dr", "jr", "sr", "st", "vs", "prof", "no", "vol", "etc"]);

/** The places in a text just after a sentence ends: after its full stop, and any quotation mark or bracket closing it. */
function sentenceEnds(text: string): number[] {
  const ends: number[] = [];
  for (const mark of text.matchAll(/[.!?]["'”’)\]]*(?=\s)/g)) {
    const before = /(\p{L}+)$/u.exec(text.slice(0, mark.index))?.[1] ?? "";
    // "Richard S. Castellano" and "Dr. Strangelove" do not end a sentence at their full stops.
    const shortForm = mark[0].startsWith(".") && (before.length === 1 || SHORT_FORMS.has(before.toLowerCase()));
    if (!shortForm) ends.push(mark.index + mark[0].length);
  }
  return ends;
}

/**
 * Cuts a biography so that its start is at most "limit" characters: at the last end of a sentence inside the limit.
 * When the first sentence alone is longer than that, the cut is at the last whole word inside the limit.
 * A biography no longer than the limit is not cut at all.
 */
export function cutBiography(biography: string, limit: number): CutBiography {
  const text = biography.trim();
  if (text.length <= limit) return { start: text, rest: "", midSentence: false };

  const sentenceEnd = sentenceEnds(text).findLast((end) => end <= limit);
  if (sentenceEnd !== undefined) return { start: text.slice(0, sentenceEnd), rest: text.slice(sentenceEnd), midSentence: false };

  // The last space inside the limit, or just after it when the limit falls at the end of a word.
  const space = text.slice(0, limit + 1).search(/\s\S*$/);
  // One word longer than the limit has no better place to be cut.
  const wordEnd = space > 0 ? space : limit;
  return { start: text.slice(0, wordEnd), rest: text.slice(wordEnd), midSentence: true };
}

/**
 * True when at least "share" of a text's letters (0 to 1) are in the Latin alphabet. TMDB is asked for the English
 * biography, and now and then the one it has under English is written in another script.
 */
export function isLatinText(text: string, share: number): boolean {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  return letters > 0 && latin / letters >= share;
}
