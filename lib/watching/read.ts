import { WATCHING_TYPO_MAX_EDITS, WATCHING_TYPO_MIN_LETTERS, type FilmCut } from "@/lib/config";
import { withinEdits } from "@/lib/films/match";
import { SPELLINGS, TYPO_KINDS, type Setting, type Spelling } from "./names";
import {
  CINEMA_WORDS,
  DESCRIBES_CINEMA,
  DESCRIBES_PEOPLE,
  ENDS_BEFORE,
  HOMES,
  HONORIFICS,
  JOINING,
  LEADS_IN,
  NAMES_IN_S,
  NOT_A_PLACE,
  NOT_IN_A_NAME,
  NOT_PEOPLE,
  NOT_SO,
  NOT_SO_PAIRS,
  NOT_THE_CINEMA,
  NOT_THERE,
  NOT_THIS,
  RELATIONS,
} from "./words";

// Reads how a person says they watched a film, in their own words, into settled parts.
// "35mm at the Prism with Sam" is the format 35mm, the venue "Prism" and the company "Sam".
//
// It is plain code: no model, no network, no clock. The names it knows are in names.ts and the ordinary words it
// leans on are in words.ts. How accurate it is, is measured in read.test.ts against lines.test-data.ts.
//
// THE RULE WHEN UNSURE: leave it as written, in `leftOver`. A wrong reading ends up on someone's profile.
//
// It says only what the line says. "IMAX" is not read as "in a cinema", nor "Netflix" as "at home".

/** One thing the line says, and the piece of the line it came from: line.slice(start, end) is `text`. */
export type Part<Value extends string = string> = { value: Value; text: string; start: number; end: number };

/** A named cinema. `value` is its name as this person wrote it. Two spellings of one cinema are not joined here. */
export type VenuePart = Part & {
  /** The chain's settled name, when the name has one in it: "AMC". */
  chain?: string;
};

/** What a line says, in the order it says it. Each list is empty when the line does not say. */
export type WatchingParts = {
  service: Part[];
  venue: VenuePart[];
  setting: Part<Setting>[];
  format: Part[];
  cut: Part<FilmCut>[];
  /** One part a person or group, as written: "Sam", "my dad". Only ever for the person who wrote it. */
  company: Part[];
  /** They say they watched alone. Empty means the line does not say, not that they had company. */
  alone: Part<"alone">[];
  /** They say they had seen it before. */
  again: Part<"again">[];
  /** Everything else, as written. A line with nothing in it to read comes back whole. */
  leftOver: Part[];
};

/** One word of the line. */
type Word = {
  /** Lower case, without accents, with straight apostrophes. */
  plain: string;
  /** As written. */
  text: string;
  start: number;
  end: number;
  /** A comma, a slash or the like stands between this word and the one before it. */
  breaks: boolean;
  capital: boolean;
};

/** A name from the table found in the line, from word `from` up to, and not including, word `to`. */
type Found = { spelling: Spelling; from: number; to: number };

const WORD = /w\/|[\p{L}\p{N}]+(?:['’.&][\p{L}\p{N}]+)*['’]?\+?|[&+@]|\p{Extended_Pictographic}/giu;
/** "Sam's", "parents'": something of someone's. */
const OWNER = /('s|s')$/;
/** What may stand between two words without parting them. */
const NO_BREAK = /^[\s-]*$/;

function wordsOf(line: string): Word[] {
  const words: Word[] = [];
  let last = 0;
  for (const match of line.matchAll(WORD)) {
    const text = match[0];
    words.push({
      plain: text.toLowerCase().replace(/’/g, "'").normalize("NFD").replace(/\p{Mn}/gu, ""),
      text,
      start: match.index,
      end: match.index + text.length,
      breaks: words.length > 0 && !NO_BREAK.test(line.slice(last, match.index)),
      capital: /^\p{Lu}/u.test(text),
    });
    last = match.index + text.length;
  }
  return words;
}

/** Reads one line. The same line always gives the same answer. */
export function readWatching(line: string): WatchingParts {
  const words = wordsOf(line);
  const parts: WatchingParts = { service: [], venue: [], setting: [], format: [], cut: [], company: [], alone: [], again: [], leftOver: [] };

  /** Words that are part of an answer already, or that the line takes back ("not at home"). */
  const taken = words.map(() => false);
  const ruledOut = ruledOutWords(words);
  const isFree = (at: number) => at >= 0 && at < words.length && !taken[at] && !ruledOut[at];

  const part = <Value extends string>(value: Value, from: number, to: number): Part<Value> => {
    const [start, end] = [words[from].start, words[to - 1].end];
    return { value, text: line.slice(start, end), start, end };
  };
  const take = (from: number, to: number) => taken.fill(true, from, to);

  const names = findNames(words).filter(({ from, to }) => !ruledOut.slice(from, to).includes(true));
  const nameAt = (at: number) => names.find(({ from, to }) => at >= from && at < to);

  // 1. Who with. First, because a person can have the name of a service: "with Max on Netflix".
  for (const { from, to } of findPeople(words, isFree, nameAt)) {
    parts.company.push(part(line.slice(words[from].start, words[to - 1].end), from, to));
    take(from, to);
  }

  // 2. Someone's home: "at Sam's house". Before cinemas, so a friend's name is never kept as a place.
  for (let at = 0; at < words.length; at++) {
    const to = endOfSomeonesHome(words, at);
    if (to === null || !range(at, to).every(isFree)) continue;
    parts.setting.push(part("someone's home", at, to));
    take(at, to);
  }

  // 3. Named cinemas.
  for (const { from, to, chain } of findVenues(words, isFree, nameAt)) {
    if (!range(from, to).every(isFree)) continue;
    const venue = part(line.slice(words[from].start, words[to - 1].end), from, to);
    parts.venue.push(chain ? { ...venue, chain } : venue);
    take(from, to);
  }

  // 4. Every other name in the table.
  for (const { spelling, from, to } of names) {
    if (spelling.kind === "chain" || !range(from, to).every(isFree)) continue;
    const { kind, name } = spelling;
    if (kind === "setting") parts.setting.push(part(name as Setting, from, to));
    else if (kind === "cut") parts.cut.push(part(name as FilmCut, from, to));
    else if (kind === "alone") parts.alone.push(part("alone", from, to));
    else if (kind === "again") parts.again.push(part("again", from, to));
    else parts[kind].push(part(name, from, to));
    take(from, to);
  }

  for (const list of Object.values(parts) as Part[][]) list.sort((a, b) => a.start - b.start);
  parts.leftOver = leftOver(line, words, taken, part);
  return parts;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index);
}

/** Which words the line takes back: "not at home", "wish I saw it in IMAX", "without Sam". */
function ruledOutWords(words: Word[]): boolean[] {
  const out = words.map(() => false);
  words.forEach((word, at) => {
    const pair = `${word.plain}_${words[at + 1]?.plain}`;
    const whole = NOT_SO.has(word.plain) || NOT_SO_PAIRS.has(pair);
    if (!whole && !NOT_THIS.has(word.plain)) return;
    for (let next = at; next < words.length; next++) {
      const { plain, breaks } = words[next];
      if (next > at && (breaks || plain === "but" || plain === "so")) break;
      if (!whole && next > at + 1 && ENDS_BEFORE.has(plain)) break;
      out[next] = true;
    }
  });
  return out;
}

/** The spellings a typo may be forgiven in: a long enough word of a service, a chain or a format. */
const MAY_HAVE_TYPO = SPELLINGS.filter(
  ({ kind, exact, words }) => !exact && TYPO_KINDS.includes(kind) && words.some((word) => word.length >= WATCHING_TYPO_MIN_LETTERS),
);

/** Every name of the table that is in the line. Where two overlap, the longer one is kept. */
function findNames(words: Word[]): Found[] {
  const found: Found[] = [];
  const free = (from: number, to: number) => !found.some((one) => from < one.to && to > one.from);

  const look = (spellings: Spelling[], typos: boolean) => {
    for (const spelling of spellings) {
      const length = spelling.words.length;
      for (let from = 0; from + length <= words.length; from++) {
        if (free(from, from + length) && isSpelledAt(words, from, spelling, typos)) found.push({ spelling, from, to: from + length });
      }
    }
  };
  // Only the spellings that start with a word of the line can be in it as they stand.
  const inLine = new Set(words.map(({ plain }) => plain));
  look(SPELLINGS.filter((spelling) => inLine.has(spelling.words[0])), false);
  look(MAY_HAVE_TYPO, true);

  // Whether a name counts can depend on the names beside it: "home" counts in "netflix home".
  const counted = found.filter((one) => one.spelling.counts === "anywhere");
  const beside = (at: number) => counted.some((one) => at >= one.from && at < one.to);
  for (const one of found.sort((a, b) => a.from - b.from)) {
    if (one.spelling.counts !== "anywhere" && countsHere(words, one, beside)) counted.push(one);
  }
  return counted.sort((a, b) => a.from - b.from);
}

/** Is this spelling written here? With `typos`, one of its long words may be a letter off. */
function isSpelledAt(words: Word[], from: number, spelling: Spelling, typos: boolean): boolean {
  let slips = 0;
  for (const [index, expected] of spelling.words.entries()) {
    const { plain, breaks } = words[from + index];
    if (index > 0 && breaks) return false;
    if (plain === expected) continue;
    if (!typos || expected.length < WATCHING_TYPO_MIN_LETTERS) return false;
    // A plural is another word, not a typo.
    if (plain === `${expected}s` || !withinEdits(plain, expected, WATCHING_TYPO_MAX_EDITS)) return false;
    slips += 1;
  }
  return typos ? slips === 1 : true;
}

/** Does a name that can mean something else stand here as itself? See `Counts` in names.ts. */
function countsHere(words: Word[], { spelling, from, to }: Found, beside: (at: number) => boolean): boolean {
  const before = words[from - 1];
  const after = words[to];
  const ends = !after || after.breaks || ENDS_BEFORE.has(after.plain) || beside(to);
  // "Regal Brookside": a capital on both says it is a name.
  if (spelling.kind === "chain" && words[from].capital && after?.capital && !after.breaks) return true;
  if (!ends) return false;
  if (spelling.counts === "last") return true;
  if (spelling.counts === "on") {
    const the = before?.plain === "the" || before?.plain === "a" ? words[from - 2] : before;
    return the?.plain === "on" || the?.plain === "via";
  }
  if (!before || words[from].breaks || beside(from - 1)) return true;
  // "what a vue".
  if (spelling.kind === "chain" && ["a", "an"].includes(before.plain)) return false;
  // "faith in cinema" is about film, and "saw it in cinema" is not.
  if (before.plain === "in" && CINEMA_WORDS.has(words[from].plain) && words[from - 2] && !JOINING.has(words[from - 2].plain)) return false;
  if (LEADS_IN.has(before.plain) || before.plain.endsWith("'s")) return true;
  return CINEMA_WORDS.has(words[from].plain) && DESCRIBES_CINEMA.has(before.plain);
}

type NameAt = (at: number) => Found | undefined;

/** The people after "with": "with Sam and my dad" is two. */
function findPeople(words: Word[], isFree: (at: number) => boolean, nameAt: NameAt): { from: number; to: number }[] {
  const people: { from: number; to: number }[] = [];
  words.forEach((word, at) => {
    if (!["with", "w/", "w"].includes(word.plain) || !isFree(at)) return;
    // "double bill with Alien": what follows is a film.
    if (["bill", "feature", "paired", "back"].includes(words[at - 1]?.plain)) return;

    let next = at + 1;
    while (next < words.length) {
      // "with Netflix and Sam": the service is passed over, and Sam is still company.
      const name = nameAt(next);
      const isName = name?.from === next && ["service", "format"].includes(name.spelling.kind);
      const to = isName ? name.to : endOfPerson(words, next, isFree);
      if (to === null) return;
      if (!isName && NOT_THERE.has(words[to + 1]?.plain)) return;
      if (!isName) people.push({ from: next, to });

      const joiner = words[to];
      if (!joiner) return;
      if (!joiner.breaks && ["and", "&", "+"].includes(joiner.plain)) next = to + 1;
      // "with Sam, Maya and Jo": a comma goes on to another person only when the list ends in "and".
      else if (joiner.breaks && listGoesOn(words, to, isFree)) next = to;
      else return;
    }
  });
  return people;
}

/** After a comma: is this another person, followed by "and" and one more? */
function listGoesOn(words: Word[], at: number, isFree: (at: number) => boolean): boolean {
  const to = endOfPerson(words, at, isFree);
  if (to === null || !words[to]) return false;
  if (["and", "&"].includes(words[to].plain) && !words[to].breaks) return endOfPerson(words, to + 1, isFree) !== null;
  return words[to].breaks && listGoesOn(words, to, isFree);
}

/** Where the person or group that starts at this word ends, or null when it is not one. */
function endOfPerson(words: Word[], from: number, isFree: (at: number) => boolean): number | null {
  const stopsAt = (at: number) => !words[at] || words[at].breaks || ENDS_BEFORE.has(words[at].plain);

  // "my dad", "the whole family", "film club".
  let at = from;
  while (isFree(at) && DESCRIBES_PEOPLE.has(words[at].plain) && !RELATIONS.has(words[at].plain) && !words[at + 1]?.breaks) at++;
  // "Sam's mom", "my dad's friends".
  if (isFree(at) && isFree(at + 1) && OWNER.test(words[at].plain) && RELATIONS.has(words[at + 1].plain) && stopsAt(at + 2)) return at + 2;
  if (isFree(at) && RELATIONS.has(words[at].plain)) {
    if (stopsAt(at + 1)) return at + 1;
    // "Uncle Ravi", "my friend Sam".
    if (isFree(at + 1) && words[at + 1].capital && !NOT_PEOPLE.has(words[at + 1].plain) && stopsAt(at + 2)) return at + 2;
    // "her dad": the word before may itself be a relation.
    if (isFree(at + 1) && RELATIONS.has(words[at + 1].plain) && stopsAt(at + 2)) return at + 2;
    return null;
  }
  if (at > from) return null;

  // "Sam", "Priya Nair", "sam".
  const isPersonsName = (index: number) =>
    isFree(index) && /^\p{L}+(['’]\p{L}{2,})?$/u.test(words[index].text) && words[index].text.length > 1 && !NOT_PEOPLE.has(words[index].plain) && !JOINING.has(words[index].plain);
  if (!isPersonsName(from)) return null;
  // "Ravi garu".
  if (HONORIFICS.has(words[from + 1]?.plain) && stopsAt(from + 2)) return from + 2;
  if (words[from].capital) {
    if (stopsAt(from + 1)) return from + 1;
    return isPersonsName(from + 1) && words[from + 1].capital && stopsAt(from + 2) ? from + 2 : null;
  }
  const { plain } = words[from];
  if (plain.endsWith("s") && !NAMES_IN_S.has(plain)) return null;
  return stopsAt(from + 1) ? from + 1 : null;
}

/**
 * Where "Sam's house", "Sam and Maya's place" or "my mom's" ends, or null when no such thing starts here.
 * "Sam's" with nothing after it may be a bar, so it is not one.
 */
function endOfSomeonesHome(words: Word[], from: number): number | null {
  let at = from;
  while (["my", "our", "a", "the", "his", "her"].includes(words[at]?.plain) && !words[at + 1]?.breaks) at++;
  // The owner may be more than one word: "Priya Nair's", "Sam and Maya's".
  const isJoined = (index: number) => ["and", "&"].includes(words[index]?.plain) && !words[index].breaks;
  if (!OWNER.test(words[at]?.plain ?? "")) {
    const next = isJoined(at + 1) ? at + 2 : at + 1;
    const named = words[at]?.capital || (next === at + 2 && RELATIONS.has(words[at].plain));
    if (!named || !words[next] || words[next].breaks || !OWNER.test(words[next].plain)) return null;
    at = next;
  }
  const home = words[at + 1];
  if (home && !home.breaks && HOMES.has(home.plain)) return at + 2;
  const isFamily = RELATIONS.has(words[at].plain.replace(/'s$|'$/, ""));
  return isFamily && (!home || home.breaks || ENDS_BEFORE.has(home.plain)) && ["at", "@"].includes(words[from - 1]?.plain) ? at + 1 : null;
}

type Venue = { from: number; to: number; chain?: string };

/** The named cinemas: after "at", around a chain's name, and before a word like "Cinema". */
function findVenues(words: Word[], isFree: (at: number) => boolean, nameAt: NameAt): Venue[] {
  const venues: Venue[] = [];
  const overlaps = (from: number, to: number) => venues.some((one) => from < one.to && to > one.from);
  /** Can this word be part of a cinema's name? */
  const inName = (at: number) => {
    if (!isFree(at) || NOT_IN_A_NAME.has(words[at].plain)) return false;
    const name = nameAt(at);
    return !name || name.spelling.kind === "chain" || CINEMA_WORDS.has(words[at].plain) || name.spelling.name === "drive-in";
  };
  /** Where a name that starts here ends. "in" goes on only to a town: "the Prism in Millbrook". */
  const endOfName = (from: number) => {
    let to = from;
    while (to < words.length && (to === from || !words[to].breaks) && inName(to)) {
      const name = nameAt(to);
      if (name?.spelling.name === "drive-in") return name.to;
      if (words[to].plain === "in" && !(isFree(to + 1) && words[to + 1].capital && inName(to + 1))) break;
      to++;
    }
    return to;
  };

  // "at the Prism", "@ the Lantern". The words after "at" start the name.
  words.forEach((word, at) => {
    if (!["at", "@"].includes(word.plain) || !isFree(at)) return;
    const from = words[at + 1]?.plain === "the" ? at + 2 : at + 1;
    if (!words[from] || words[at + 1].breaks || nameAt(from)?.spelling.name === "drive-in") return;
    // "at Cinema Paloma" is a name, and "at the cinema" is not.
    const opensName = CINEMA_WORDS.has(words[from].plain) && words[from].capital && words[from + 1]?.capital && inName(from + 1);
    if (NOT_A_PLACE.has(words[from].plain) && !opensName) return;
    // A time, or something of someone's: "at 2am", "at Sam's".
    if (/^\d/.test(words[from].plain) || OWNER.test(words[from].plain)) return;
    let to = endOfName(from);
    if (to === from) return;
    // "at Priya Nair's", "at Sam and Maya's": people, and never kept as a place.
    if (range(from, to).some((index) => OWNER.test(words[index].plain))) return;
    if (["and", "&"].includes(words[to]?.plain) && OWNER.test(words[to + 1]?.plain ?? "")) return;
    // "the Harbour IMAX" is a name. "AMC Fernwood Mills IMAX" is a chain's cinema and the format.
    const chain = chainIn(from, to, nameAt);
    if (!chain && words[to]?.plain === "imax" && !words[to].breaks) to++;
    const named = chain || range(from, to).some((index) => words[index].capital || CINEMA_WORDS.has(words[index].plain));
    // All in lower case with nothing else to go on, it is a name only when it is short and has "the" before it.
    if (!named && (to - from > 2 || words[from - 1].plain !== "the")) return;
    venues.push({ from, to, ...(chain && { chain }) });
  });

  // "AMC Fernwood Mills", "fernwood mills amc".
  for (let at = 0; at < words.length; at++) {
    const name = nameAt(at);
    if (name?.spelling.kind !== "chain" || name.from !== at || overlaps(name.from, name.to)) continue;
    // "the AMC app".
    if (NOT_THE_CINEMA.has(words[name.to]?.plain) && !words[name.to].breaks) continue;
    const to = Math.max(name.to, endOfName(name.to - 1));
    let from = name.from;
    // The rest of the name may come first, when nothing comes after.
    if (to === name.to) while (from > 0 && !words[from].breaks && inName(from - 1) && !JOINING.has(words[from - 1].plain)) from--;
    venues.push({ from, to, chain: name.spelling.name });
  }

  // "Prism Cinema", "Kino Lumen", "the Harbour IMAX".
  words.forEach((word, at) => {
    if (overlaps(at, at + 1) || !isFree(at)) return;
    const isImax = word.plain === "imax";
    if (!isImax && !CINEMA_WORDS.has(word.plain)) return;
    let from = at;
    while (from > 0 && !words[from].breaks && inName(from - 1) && !DESCRIBES_CINEMA.has(words[from - 1].plain)) from--;
    if (isImax && !(from < at && words[from - 1]?.plain === "the" && words[from].capital)) return;
    if (!isImax && from === at && word.plain !== "kino") return;
    // After the cinema's word a name goes on only in capitals: "Prism Cinema Millbrook", and not "prism cinema maya".
    const to = isImax || !words[at + 1]?.capital ? at + 1 : endOfName(at);
    if (to - from < 2 || overlaps(from, to) || range(from, to).some((index) => OWNER.test(words[index].plain))) return;
    // In lower case it must start its phrase: "prism cinema", and not "this was good cinema".
    const starts = from === 0 || words[from].breaks || !isFree(from - 1) || nameAt(from - 1) || words[from - 1].plain === "the";
    if (!words[from].capital && !starts) return;
    venues.push({ from, to });
  });
  return venues;
}

function chainIn(from: number, to: number, nameAt: NameAt): string | undefined {
  return range(from, to)
    .map(nameAt)
    .find((name) => name?.spelling.kind === "chain")?.spelling.name;
}

/** The words nothing was read from, a part for each stretch of them. Words that only join are left out at its ends. */
function leftOver(line: string, words: Word[], taken: boolean[], part: (value: string, from: number, to: number) => Part): Part[] {
  const text = line.trim();
  if (!text) return [];
  if (!taken.includes(true)) {
    const start = line.indexOf(text);
    return [{ value: text, text, start, end: start + text.length }];
  }
  const rest: Part[] = [];
  let from = 0;
  while (from < words.length) {
    if (taken[from]) {
      from++;
      continue;
    }
    let to = from + 1;
    while (to < words.length && !taken[to] && !words[to].breaks) to++;
    let [first, last] = [from, to];
    while (first < last && JOINING.has(words[first].plain)) first++;
    while (last > first && JOINING.has(words[last - 1].plain)) last--;
    if (first < last) rest.push(part(line.slice(words[first].start, words[last - 1].end), first, last));
    from = to;
  }
  return rest;
}
