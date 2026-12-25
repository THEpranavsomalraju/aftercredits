import { WATCHING_NAME_MAX_WORDS, WATCHING_TYPO_MAX_EDITS, WATCHING_TYPO_MIN_LETTERS, type FilmCut } from "@/lib/config";
import { withinEdits } from "@/lib/films/match";
import { FORMATS, NTH, OTHER_PHRASES, SPELLINGS, type Setting, type Spelling } from "./names";
import {
  AND,
  CINEMA_WORDS,
  DESCRIBES_PEOPLE,
  DESCRIBES_THINGS,
  FIRST_NAMES,
  FUNCTION_WORDS,
  GOES_ON,
  HARMLESS,
  HARMLESS_PHRASES,
  HOMES,
  HONORIFICS,
  KINDS_OF_CINEMA,
  MADE,
  MINE,
  NEW_THOUGHT,
  NOT_NAMES,
  NOT_SO,
  NOT_THE_CINEMA,
  PLACE_WORDS,
  RELATIONS,
  THE,
  THE_FILM,
  TITLES,
  WATCHED,
} from "./words";

// Reads how a person says they watched a film, in their own words, into settled parts.
// "35mm at the Prism with Sam" is the format 35mm, a cinema, and the company "Sam".
//
// It is plain code: no model, no network, no clock. The names it knows are in names.ts and the ordinary words it
// leans on are in words.ts.
//
// HOW IT DECIDES. A word it knows is never enough: "35mm" is in "shot on 35mm", and "phone" in "my phone died". So:
//
//   1. It finds everything the line might say: names from the table, people after "with", cinemas, someone's home.
//   2. Each of those has to fit where it stands. The words just before it and just after it must be ones a line
//      about watching is made of: the start or end of a thought, "watched it on", "with", another thing that fits.
//   3. One that does not fit is dropped, and then anything that leaned on it is asked again.
//
// So a word nobody thought of makes the reader say less, and never more. What is not read stays in `leftOver`.
//
// It says only what the line says. "IMAX" is not read as "in a cinema", nor "Netflix" as "at home".

/**
 * One thing the line says, and the piece of the line it came from: line.slice(start, end) is `text`.
 *
 * `text` is the person's own words, and can hold a name ("Sam's house") or say where they live ("AMC Fernwood
 * Mills"). Only `value` and `chain` may ever be shown to anyone else, and never the `value` of company or leftOver.
 */
export type Part<Value extends string = string> = { value: Value; text: string; start: number; end: number };

/** Where it was watched. A named cinema is only "cinema", with its chain when it has one. Its name is in `text` alone. */
export type SettingPart = Part<Setting> & { chain?: string };

/** What a line says. Each list is empty when the line does not say, and never holds the same thing twice. */
export type WatchingParts = {
  service: Part[];
  setting: SettingPart[];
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
  /** What stands between this word and the one before it. */
  gap: string;
  /** A comma, a slash, an emoji or the like comes before it. */
  breaks: boolean;
  /** It has a capital, and the line uses capitals to tell names apart. "WITH SAM" and "With Sam" do not. */
  capital: boolean;
  /** It is written with a capital, whatever the rest of the line does. */
  upper: boolean;
};

/** Something the line might say, from word `from` up to, and not including, word `to`. */
type Maybe = {
  kind: Exclude<keyof WatchingParts, "leftOver">;
  value: string;
  chain?: string;
  from: number;
  to: number;
  /** The joining words it may follow. */
  after: string[];
  /** It is an ordinary word too, so more is asked of what stands beside it. */
  weak: boolean;
  /** It starts with its own joining word, as "at home" does. */
  joined: boolean;
  /** A place named only by a capital. It counts only where the line has another sign of a cinema. */
  needsSign?: true;
  /** "Prism Cinema" and "Absolute Cinema" look the same. It counts only where the line says something else about watching. */
  needsCompany?: true;
  /** For a person later in a list, the one before. "with Sam and Jo" is nobody when "with Sam" is not. */
  previous?: Maybe;
};

const WORD = /w\/|[\p{L}\p{N}]+(?:['’.&][\p{L}\p{N}]+)*['’]?\+?|[&+@]|\p{Extended_Pictographic}/giu;
const EMOJI = /^\p{Extended_Pictographic}$/u;
/** What may stand between two words without parting them. */
const NO_BREAK = /^[\s-]*$/;
/** "2am", "9:30pm". */
const TIME = /^\d{1,2}(?::?\d\d)?(?:am|pm)$/;
/** "Sam's", "parents'": something of someone's. */
const OWNER = /('s|s')$/;

function wordsOf(line: string): Word[] {
  const words: Word[] = [];
  let last = 0;
  for (const match of line.matchAll(WORD)) {
    const text = match[0];
    const gap = line.slice(last, match.index);
    const emoji = EMOJI.test(text) || (words.length > 0 && EMOJI.test(words[words.length - 1].text));
    words.push({
      plain: text.toLowerCase().replace(/’/g, "'").normalize("NFD").replace(/\p{Mn}/gu, ""),
      text,
      start: match.index,
      end: match.index + text.length,
      gap,
      breaks: words.length > 0 && (emoji || !NO_BREAK.test(gap)),
      capital: /^\p{Lu}/u.test(text),
      upper: /^\p{Lu}/u.test(text),
    });
    last = match.index + text.length;
  }
  // Capitals tell something only in a line that also has words without them.
  const mixed = words.some(({ text }) => /^\p{Ll}/u.test(text));
  return mixed ? words : words.map((word) => ({ ...word, capital: false }));
}

/** Reads one line. The same line always gives the same answer. */
export function readWatching(line: string): WatchingParts {
  const words = wordsOf(line);
  const reader = new LineReader(line, words);
  return reader.read();
}

class LineReader {
  private readonly out: boolean[];
  private maybes: Maybe[] = [];
  private inTable?: { spelling: Spelling; from: number; to: number }[];

  constructor(
    private readonly line: string,
    private readonly words: Word[],
  ) {
    this.out = ruledOut(line, words);
  }

  read(): WatchingParts {
    // Where two overlap, the first found is kept. A set phrase, someone's home and a cinema's whole name come before
    // the single words in them, and people come last, because a service after "with" is a service.
    this.add(this.someonesHomes());
    const { sure, unsure } = this.cinemas();
    this.add(sure);
    this.add(this.names());
    this.add(unsure);
    this.add(this.people());
    this.dropWhatDoesNotFit();

    // "alone with my dog": it cannot be both, and which is meant is not for us to say.
    const says = (kind: Maybe["kind"]) => this.maybes.some((one) => one.kind === kind);
    if (says("alone") && says("company")) this.maybes = this.maybes.filter(({ kind }) => kind !== "alone" && kind !== "company");

    const parts: WatchingParts = { service: [], setting: [], format: [], cut: [], company: [], alone: [], again: [], leftOver: [] };
    const read = this.words.map(() => false);
    for (const { kind, value, chain, from, to } of this.maybes) {
      const list = parts[kind] as SettingPart[];
      // Said twice, it is still one thing. The second time is left over.
      if (list.some((part) => part.value === value && part.chain === chain)) continue;
      list.push({ ...this.part(value as Setting, from, to), ...(chain && { chain }) });
      read.fill(true, from, to);
    }
    parts.leftOver = this.leftOver(read);
    return parts;
  }

  // ---- What the line might say

  private add(found: Maybe[]) {
    for (const one of found) {
      // "with extended family" is about the family.
      if (one.kind === "company") this.maybes = this.maybes.filter((other) => other.kind !== "cut" || other.to <= one.from || other.from >= one.to);
      const isFree = !this.maybes.some((other) => one.from < other.to && other.from < one.to);
      if (isFree && !this.out.slice(one.from, one.to).includes(true)) this.maybes.push(one);
    }
    this.maybes.sort((a, b) => a.from - b.from);
  }

  /** The names of the table, other than chains. */
  private names(): Maybe[] {
    const found: Maybe[] = [];
    for (const { spelling, from, to } of this.spelled()) {
      const { kind, name, weak, after } = spelling;
      if (kind === "chain") continue;
      const joined = ["at", "in", "on", "to"].includes(spelling.words[0]);
      // "my house, my rules": without "at" or "in" before it, the line has to say something else about watching.
      const isBareHome = name === "home" && spelling.words.length > 1 && weak && !this.isAfter(from, after);
      found.push({ kind, value: name, from, to, after, weak, joined, ...(isBareHome && { needsCompany: true }) });
    }
    // "netflix on apple tv": the second is the box it played on.
    const services = found.filter(({ kind }) => kind === "service");
    return found.filter((one) => !(one.value === "Apple TV" && one.weak && services.some((other) => other !== one)));
  }

  private spelled(): { spelling: Spelling; from: number; to: number }[] {
    if (this.inTable) return this.inTable;
    const found: { spelling: Spelling; from: number; to: number }[] = [];
    const isFree = (from: number, to: number) => !found.some((one) => from < one.to && one.from < to);
    const look = (spellings: Spelling[], typos: boolean) => {
      for (const spelling of spellings) {
        for (let from = 0; from + spelling.words.length <= this.words.length; from++) {
          const to = from + spelling.words.length;
          if (!isFree(from, to) || !isSpelledAt(this.words, from, spelling.words, typos)) continue;
          if (spelling.onlyOn && !this.isAfter(from, ["on", "via"], spelling.kind === "setting")) continue;
          found.push({ spelling, from, to });
        }
      }
    };
    // Only the spellings that start with a word of the line can be in it as they stand. They keep the table's order.
    look([...new Set(this.words.flatMap(({ plain }) => startingWith(plain)))].sort((a, b) => ORDER.get(a)! - ORDER.get(b)!), false);
    look(MAY_HAVE_TYPO, true);
    this.inTable = found;
    return found;
  }

  /** "Sam's house", "Sam and Maya's place", and after "at", "my mom's". */
  private someonesHomes(): Maybe[] {
    const found: Maybe[] = [];
    this.words.forEach((word, at) => {
      if (!OWNER.test(word.plain)) return;
      const owner = word.plain.replace(/'s$|'$/, "");
      let from = at;
      // "Sam and Maya's", "Priya Nair's", "my best friend's".
      const isOwner = (index: number) => this.words[index]?.capital || RELATIONS.has(this.plain(index)) || FIRST_NAMES.has(this.plain(index));
      if (AND.has(this.plain(at - 1)) && isOwner(at - 2) && !word.breaks) from = at - 2;
      else if (isOwner(at - 1) && !word.breaks) from = at - 1;
      while (DESCRIBES_PEOPLE.has(this.plain(from - 1)) && !this.words[from].breaks) from--;

      const isKnown = word.capital || RELATIONS.has(owner) || FIRST_NAMES.has(owner);
      if (isKnown && HOMES.has(this.plain(at + 1)) && !this.words[at + 1].breaks) {
        // "Joe's Apartment" may be the film, unless it stands after "at" or beside something else.
        const isBare = !["at", "@", "in", "from", "to"].includes(this.plain(from - 1));
        found.push({ kind: "setting", value: "someone's home", from, to: at + 2, after: ["at", "@", "in", "from", "to"], weak: true, joined: false, ...(isBare && { needsCompany: true }) });
      } else if (RELATIONS.has(owner) && ["at", "@"].includes(this.plain(from - 1))) {
        found.push({ kind: "setting", value: "someone's home", from, to: at + 1, after: ["at", "@"], weak: true, joined: false });
      }
    });
    return found;
  }

  /**
   * What says that a place is a cinema. Nothing else does, whatever stands after "at":
   * - a chain's name, with the rest of that cinema's name around it: "AMC Fernwood Mills"
   * - a word for a cinema in its name: "the Prism Cinema"
   * - a capital after "at", where the line also has a print or an IMAX screen: "35mm at the Prism"
   */
  private cinemas(): { sure: Maybe[]; unsure: Maybe[] } {
    const found: Maybe[] = [];
    /** Places with nothing but a capital. A name from the table is kept before one: "at Cannes". */
    const unsure: Maybe[] = [];
    const cinema = (from: number, to: number, more: Partial<Maybe> = {}) =>
      (more.needsSign ? unsure : found).push({ kind: "setting", value: "cinema", from, to, after: ["at", "@", "to", "from"], weak: false, joined: false, ...more });

    for (const { spelling, from, to } of this.spelled()) {
      if (spelling.kind === "chain") {
        const whole = this.chainsCinema(spelling, from, to);
        const { from: first, to: end } = whole ?? { from, to };
        const isSure = !spelling.weak || this.isAfter(first, ["at", "@"]) || end - to > 1 || this.words.length === 1;
        if (whole) cinema(first, end, { chain: spelling.name, ...(!isSure && { needsCompany: true }) });
      }
      // "Curzon Home Cinema", "outdoor cinema", "home theater" are names of their own.
      else if (spelling.name === "cinema" && CINEMA_WORDS.has(this.plain(to - 1)) && spelling.words.length === 1) {
        const whole = this.namedByItsWord(from);
        if (whole) cinema(whole.from, whole.to, whole);
      }
    }
    this.words.forEach((word, at) => {
      if (["kino", "picturehouse", "cinematheque", "multiplex", "cinemas", "theatres", "theaters"].includes(word.plain)) {
        const whole = this.namedByItsWord(at);
        if (whole) cinema(whole.from, whole.to, whole);
      }
      if (!["at", "@"].includes(word.plain)) return;
      const from = THE.has(this.plain(at + 1)) ? at + 2 : at + 1;
      let to = from;
      while (to - from < WATCHING_NAME_MAX_WORDS && this.isNameWord(to) && (to === from || !this.words[to].breaks) && this.words[to].capital && !this.isInTable(to)) to++;
      if (to === from || this.words[from].breaks) return;
      // "at the Harbour IMAX": the format is part of the name.
      if (this.plain(to) === "imax" && !this.words[to].breaks && from === at + 2) cinema(from, to + 1);
      // "the Hendersons" are people.
      else if (!(from === at + 2 && to === from + 1 && this.plain(from).endsWith("s"))) cinema(from, to, { needsSign: true });
    });
    return { sure: found, unsure };
  }

  /** A chain and the rest of that cinema's name: "AMC Fernwood Mills", "fernwood mills amc". Null when it is not one. */
  private chainsCinema(spelling: Spelling, from: number, to: number): { from: number; to: number } | null {
    if (NOT_THE_CINEMA.has(this.plain(to)) && !this.words[to].breaks) return null;
    const written = this.words[from].upper;
    const isPlace = (first: number, end: number) => range(first, end).some((at) => PLACE_WORDS.has(this.plain(at)) || /^\d+$/.test(this.plain(at)));

    let end = to;
    while (end - to < WATCHING_NAME_MAX_WORDS && this.isNameWord(end) && !this.words[end].breaks && !this.isInTable(end)) {
      // "AMC was", "AMC Fernwood tickets": in a name written in capitals, every word has one.
      if (written && !this.words[end].upper && !/^\d+$/.test(this.plain(end)) && this.plain(end) !== "in") break;
      end++;
    }
    const hasMore = end > to;
    if (!spelling.weak) {
      // "odeon closed": in lower case, what follows is only a name when it says it is a place, or stands after "at".
      if (hasMore) return written || isPlace(to, end) || this.isAfter(from, ["at", "@"]) ? { from, to: end } : { from, to };
      let first = from;
      while (from - first < WATCHING_NAME_MAX_WORDS && this.isNameWord(first - 1) && !this.words[first].breaks && !this.isInTable(first - 1)) first--;
      return isPlace(first, from) ? { from: first, to } : { from, to };
    }
    // The name of a chain that is also a word or a surname needs a sign that it is a place.
    const isAt = this.isAfter(from, ["at", "@"]);
    if (hasMore) return written || isPlace(to, end) ? { from, to: end } : null;
    // "Regal IMAX".
    if (written && ["imax", "dolby"].includes(this.plain(to)) && !this.words[to].breaks) return { from, to };
    // "Vue with my son". What it needs besides is asked in cinemas().
    if (written && from === 0 && (["with", "w/", "w"].includes(this.plain(to)) || this.words[to]?.breaks)) return { from, to };
    return isAt || (written && from > 0) || (this.words.length === 1 && written) ? { from, to } : null;
  }

  /** "the Prism Cinema", "at prism cinema", "at Cinema Paloma", around the word for a cinema at `at`. */
  private namedByItsWord(at: number): Pick<Maybe, "from" | "to" | "needsCompany"> | null {
    let from = at;
    const isPart = (index: number) =>
      this.isNameWord(index) && !this.words[index + 1].breaks && !this.isInTable(index) && !DESCRIBES_THINGS.has(this.plain(index)) && !OWNER.test(this.plain(index));
    while (at - from < WATCHING_NAME_MAX_WORDS && isPart(from - 1)) from--;
    let to = at + 1;
    while (to - at <= WATCHING_NAME_MAX_WORDS && this.words[to]?.upper && !this.words[to].breaks && this.isNameWord(to) && !this.isInTable(to)) to++;
    if (this.plain(to) === "in" && this.words[to + 1]?.capital && !this.isInTable(to + 1)) to += 2;

    const named = range(from, at);
    // "the community theatre", "an operating theatre": a theatre with a small letter may be any other kind.
    if (/^theat/.test(this.plain(at)) && named.some((index) => !this.words[index].upper)) return null;
    if (named.some((index) => KINDS_OF_CINEMA.has(this.plain(index)) || NOT_NAMES.has(this.plain(index)))) return null;
    if (this.isAfter(from, ["at", "@", "to"])) return to - from > 1 || !this.isInTable(at) ? { from, to } : null;
    // Without "at", every word of the name needs its capital.
    if (named.length === 0 || to > at + 1 || !named.every((index) => this.words[index].upper)) return null;
    return THE.has(this.plain(from - 1)) ? { from, to } : { from, to, needsCompany: true };
  }

  /** The people after "with", and after "me and". */
  private people(): Maybe[] {
    const found: Maybe[] = [];
    this.words.forEach((word, at) => {
      const isWith = ["with", "w/", "w"].includes(word.plain);
      const isMeAnd = word.plain === "me" && AND.has(this.plain(at + 1)) && (at === 0 || word.breaks || this.plain(at - 1) === "just");
      if (!isWith && !isMeAnd) return;
      let next = isWith ? at + 1 : at + 2;
      let previous: Maybe | undefined;
      while (next < this.words.length) {
        const name = this.maybes.find(({ from, kind }) => from === next && kind !== "cut");
        const to = name ? name.to : this.endOfPerson(next);
        if (to === null) return;
        const item: Maybe = name ?? { kind: "company", value: this.textOf(next, to), from: next, to, after: ["with", "w/", "w"], weak: true, joined: false, previous };
        if (!name) found.push(item);
        previous = item;
        next = this.nextInList(to);
        if (next === -1) return;
      }
    });
    return found;
  }

  /** Where the next person of a list starts, after "and", a comma or a slash. -1 when the list ends here. */
  private nextInList(to: number): number {
    const word = this.words[to];
    if (!word) return -1;
    if (AND.has(word.plain)) return !word.breaks || /^\s*,\s*$/.test(word.gap) ? to + 1 : -1;
    if (word.breaks && /^\s*[,/]\s*$/.test(word.gap) && this.endOfPerson(to) !== null) return to;
    return -1;
  }

  /** Where the person or group that starts at this word ends, or null when it is not one. */
  private endOfPerson(from: number): number | null {
    const isJoinedTo = (at: number) => this.words[at] && !this.words[at].breaks;
    // "my dad", "the whole family", "film club", "Sam's mom", "my friend Sam".
    let at = from;
    // "her" is a person, and in "her cat" it is not.
    while (DESCRIBES_PEOPLE.has(this.plain(at)) && isJoinedTo(at + 1) && (!RELATIONS.has(this.plain(at)) || RELATIONS.has(this.plain(at + 1)))) at++;
    const owner = this.plain(at).replace(/'s$|'$/, "");
    // "my friend Dr. Patel".
    if (RELATIONS.has(this.plain(at)) && TITLES.has(this.plain(at + 1)) && isJoinedTo(at + 1) && this.words[at + 1].capital) {
      const end = this.endOfPerson(at + 1);
      if (end !== null) return end;
    }
    if (OWNER.test(this.plain(at)) && (this.words[at].capital || RELATIONS.has(owner) || FIRST_NAMES.has(owner)) && isJoinedTo(at + 1)) at++;
    if (RELATIONS.has(this.plain(at)) || (at === from && TITLES.has(this.plain(at)))) {
      const title = TITLES.has(this.plain(at));
      const follows = isJoinedTo(at + 1) || (title && this.words[at + 1]?.gap === ". ");
      const named = follows && (this.isPersonsName(at + 1) || (title && this.words[at + 1].capital));
      if (named) return this.isPersonsName(at + 2) && isJoinedTo(at + 2) && this.words[at + 2].capital ? at + 3 : at + 2;
      // "my ex" is a person, and "with ex" or "with date" is not one yet.
      if (at === from && ["ex", "date"].includes(this.plain(at))) return null;
      return RELATIONS.has(this.plain(at)) ? at + 1 : null;
    }
    if (at > from || !this.isPersonsName(from)) return null;
    // "Ravi garu".
    if (isJoinedTo(from + 1) && HONORIFICS.has(this.plain(from + 1))) return from + 2;
    // A first and a last name are how people write an actor ("with Meryl Streep"), and hardly ever a friend. So a
    // name with another after it does not fit, and is left alone.
    return from + 1;
  }

  /** A capital that is nothing else, or, in a line without capitals, a common first name. */
  private isPersonsName(at: number): boolean {
    const word = this.words[at];
    if (!word || !/^\p{L}+(['’-]\p{L}{2,})?$/u.test(word.text) || word.text.length < 2) return false;
    if (FIRST_NAMES.has(word.plain)) return true;
    const isShouted = word.text.length > 1 && word.text === word.text.toUpperCase();
    return word.capital && !isShouted && !NOT_NAMES.has(word.plain) && !FUNCTION_WORDS.has(word.plain) && !HARMLESS.has(word.plain) && !TABLE_WORDS.has(word.plain) && !WATCHED.has(word.plain);
  }

  // ---- Does it fit where it stands?

  private dropWhatDoesNotFit() {
    for (;;) {
      const hasSign = this.maybes.some(({ kind, value }) => kind === "format" && SHOWN_IN_CINEMAS.has(value));
      const hasOther = this.maybes.some(({ needsCompany }) => !needsCompany);
      const kept = this.maybes.filter((one) => (!one.needsSign || hasSign) && (!one.needsCompany || hasOther) && this.fitsBefore(one) && this.fitsAfter(one));
      if (kept.length === this.maybes.length) return;
      this.maybes = kept;
    }
  }

  private at(index: number): Maybe | undefined {
    return this.maybes.find(({ from, to }) => index >= from && index < to);
  }

  /** Is the thing before this one the start of a thought, a joining word that suits it, or something else that fits? */
  private fitsBefore(one: Maybe): boolean {
    const { kind, value, from, to, weak, joined, after, previous } = one;
    if (previous) return this.maybes.includes(previous);
    // "First Flight", "loved Solo", "Play It Again": an ordinary word with a capital, after another or after "loved", is a title.
    const isTitled = weak && kind !== "company" && kind !== "service" && this.words[to - 1].capital && from > 0 && !this.words[from].breaks;
    if (isTitled && (this.words[from - 1].capital || WATCHED.has(this.plain(from - 1))) && !this.at(from - 1)) return false;
    // "Daddy's home" is not "at home".
    if (value === "home" && weak && OWNER.test(this.plain(from - 1))) return false;
    if (joined) return this.leadsUpTo(from - 1, from, one);
    let at = from - 1;
    let the = false;
    let mine = false;
    while (at >= 0 && !this.words[at + 1].breaks && !this.at(at) && (THE.has(this.plain(at)) || MINE.has(this.plain(at)) || DESCRIBES_THINGS.has(this.plain(at)) || OWNER.test(this.plain(at)))) {
      the ||= THE.has(this.plain(at));
      mine ||= !THE.has(this.plain(at)) && !DESCRIBES_THINGS.has(this.plain(at));
      at--;
    }
    // "a peacock", "on the amazon", "on the phone the whole time".
    if (the && !mine && ((kind === "service" && one.value !== "Criterion Channel") || one.value === "phone")) return false;

    if (at < 0 || this.words[at + 1].breaks) return true;
    const before = this.at(at);
    // "phone home", "hotel cinema": two ordinary words side by side say nothing.
    if (before) return !(weak && before.weak && kind !== "again" && kind !== "alone" && before.kind !== "company" && kind !== "company");
    const word = this.plain(at);
    // "me and Sam".
    if (kind === "company" && AND.has(word)) return this.plain(at - 1) === "me";
    // "so theatrical", "lonely and alone": an ordinary word needs what it is joined to to fit as well.
    if (AND.has(word)) return !weak || this.at(at - 1) !== undefined;
    if (NEW_THOUGHT.has(word)) return !(weak && word === "so");
    // "that film with Meryl Streep" is about who is in it.
    if (kind === "company" && ["film", "movie", "one", "that"].includes(this.plain(at - 1)) && !this.words[at].breaks) return false;
    if (after.includes(word)) return this.leadsUpTo(at - 1, at, one);
    // "saw a plane" is about a plane, and "watched Netflix" is not.
    if (WATCHED.has(word) && (kind === "again" || kind === "alone")) {
      // "went alone", "I watched again", and not "best watched alone".
      return ["i", "we"].includes(this.plain(at - 1)) || this.leadsUpTo(at - 1, at, one);
    }
    if (WATCHED.has(word)) return !weak;
    if (THE_FILM.has(word) || HARMLESS.has(word)) return this.leadsUpTo(at, from, one);
    return false;
  }

  /** Can what ends at word `at` lead up to a joining word at `next`? "watched it" can, and "shot" cannot. */
  private leadsUpTo(at: number, next: number, one: Maybe): boolean {
    if (at < 0 || this.words[next].breaks) return true;
    const word = this.plain(at);
    if (MADE.has(word)) return false;
    if (this.at(at) || AND.has(word) || NEW_THOUGHT.has(word) || WATCHED.has(word)) return true;
    if (this.harmlessPhraseEndsAt(at) || TIME.test(word)) return true;
    // "on opening night at".
    if (["on", "at", "in"].includes(word) && HARMLESS.has(this.plain(THE.has(this.plain(at + 1)) ? at + 2 : at + 1))) return this.leadsUpTo(at - 1, at, one);
    if (HARMLESS.has(word) || MINE.has(word) || THE.has(word)) return this.leadsUpTo(at - 1, at, one);
    // "saw it", "loved this film", "it", and not "bought it" or "they shot it".
    if (THE_FILM.has(word)) return this.leadsUpTo(at - 1, at, one);
    // "at the Prism with Sam", "to Delhi with mum": a place, whichever it is.
    if (["with", "w/", "w"].includes(this.plain(next)) && this.isPlaceBefore(at)) {
      // "To Rome with Love": a capital alone is too little here.
      return RELATIONS.has(this.plain(one.to - 1)) || FIRST_NAMES.has(this.plain(one.from));
    }
    // "saw Tenet in IMAX", "watched The Long Goodbye at home".
    // In "loved Snakes on a Plane" and "loved Life with Father" the title goes on.
    if (one.kind === "company" || this.words[one.to - 1].capital && (one.weak || one.joined)) return false;
    let title = at;
    while (title >= 0 && this.words[title].capital && !this.words[title].breaks && !this.at(title)) title--;
    return title < at && title >= 0 && WATCHED.has(this.plain(title));
  }

  /** Does "at the Prism" or "to Delhi" end at this word? "at war with" does not. */
  private isPlaceBefore(end: number): boolean {
    let from = end;
    while (from > 0 && end - from < WATCHING_NAME_MAX_WORDS && !this.words[from].breaks && this.isNameWord(from - 1) && !this.at(from - 1)) from--;
    const joining = THE.has(this.plain(from - 1)) ? this.plain(from - 2) : this.plain(from - 1);
    if (!this.isNameWord(end) || !["at", "@", "in", "to"].includes(joining)) return false;
    return this.words[from].capital || (["at", "@"].includes(joining) && THE.has(this.plain(from - 1)));
  }

  /** Is the thing after this one the end of a thought, a word anything may follow, or something else that fits? */
  private fitsAfter(one: Maybe): boolean {
    const { kind, value, to, weak } = one;
    const word = this.words[to];
    if (!word) return true;
    if (word.breaks) return true;
    if (kind === "setting" && value === "home" && weak && ["at", "from"].includes(word.plain)) return false;
    // "tv movie".
    if (kind === "format" && weak && THE_FILM.has(word.plain)) return false;
    const next = this.at(to);
    if (next) return !(weak && next.weak && next.kind !== "again" && next.kind !== "alone" && kind !== "company" && kind !== "again" && kind !== "alone");
    if (this.harmlessPhraseAt(to)) return true;
    // "with date night vibes": a harmless word is only as good as what comes after it.
    if (HARMLESS.has(word.plain)) {
      let end = to;
      while (HARMLESS.has(this.plain(end)) && (end === to || !this.words[end].breaks)) end++;
      const beyond = this.plain(end);
      return !beyond || this.words[end].breaks || this.at(end) !== undefined || AND.has(beyond) || NEW_THOUGHT.has(beyond) || GOES_ON.has(beyond) || this.harmlessPhraseAt(end);
    }
    const { plain } = word;
    // "with Ben and Jerry's".
    if (kind === "company" && AND.has(plain) && OWNER.test(this.plain(to + 1)) && !this.at(to + 1)) return false;
    // "just me and Sam" is not alone.
    if (kind === "alone" && AND.has(plain)) return this.at(to + 1) !== undefined && this.at(to + 1)!.kind !== "company";
    if (AND.has(plain) || NEW_THOUGHT.has(plain)) return true;
    if (["after", "before", "during", "since", "until"].includes(plain) || (!weak && ["without", "instead"].includes(plain))) return this.words[to + 1] !== undefined;
    // "in theaters when I was ten", and not "blu-ray when it comes out".
    if (plain === "when") return !weak && ["i", "we"].includes(this.plain(to + 1));
    const goesTo = (THE.has(this.plain(to + 1)) || MINE.has(this.plain(to + 1)) ? to + 2 : to + 1);
    // "home for the holidays", "with Sam in spirit": only what fits, or a name, may follow these.
    if (plain === "in" || plain === "for" || plain === "to") {
      if (this.at(goesTo) || this.at(to)) return true;
      if (plain === "to" && ["plane", "train", "bus"].includes(value)) return true;
      return plain === "in" && (Boolean(this.words[goesTo]?.capital) || /^\d{4}$/.test(this.plain(goesTo))) && kind !== "company";
    }
    if (kind === "company" && plain === "from") return Boolean(this.words[to + 1]?.capital) || HARMLESS.has(this.plain(to + 1)) || this.plain(to + 1) === "work";
    if (!GOES_ON.has(plain)) return false;
    // "again with the voiceover".
    if (kind === "again" && value === "again" && weak && ["with", "w/", "w"].includes(plain)) return this.at(goesTo) !== undefined || this.at(to + 1) !== undefined;
    // "TV on mute", "cinema at its best", "with Vaseline on the lens": an ordinary word needs what follows to fit too.
    if (!weak || ["with", "w/", "w"].includes(plain)) return true;
    return this.at(goesTo) !== undefined || HARMLESS.has(this.plain(goesTo)) || TIME.test(this.plain(goesTo)) || Boolean(this.words[goesTo]?.capital);
  }

  private harmlessPhraseAt(at: number): boolean {
    return HARMLESS_PHRASES.some((phrase) => phrase.split(" ").every((word, index) => this.plain(at + index) === word));
  }

  private harmlessPhraseEndsAt(at: number): boolean {
    return HARMLESS_PHRASES.some((phrase) => {
      const words = phrase.split(" ");
      return words.every((word, index) => this.plain(at - words.length + 1 + index) === word);
    });
  }

  // ---- Small things

  private plain(at: number): string {
    return this.words[at]?.plain ?? "";
  }

  /** Is this a word a cinema's name could be made of? */
  private isNameWord(at: number): boolean {
    const word = this.plain(at);
    if (!word || this.out[at]) return false;
    if (word === "in") return Boolean(this.words[at + 1]?.capital) && !this.isInTable(at + 1);
    return !FUNCTION_WORDS.has(word) && !WATCHED.has(word) && !HARMLESS.has(word) && !AND.has(word) && word !== "@" && word !== "w/" && word !== "w" && !EMOJI.test(word);
  }

  /** Is this word one of the table's own, so not part of a cinema's name? */
  private isInTable(at: number): boolean {
    return startingWith(this.plain(at)).some(({ kind, words, weak }) => kind !== "chain" && (!weak || words.length === 1) && isSpelledAt(this.words, at, words, false));
  }

  /** Does this follow one of these joining words, with or without "the"? */
  private isAfter(from: number, joining: string[], overThe = true): boolean {
    const at = overThe && (THE.has(this.plain(from - 1)) || MINE.has(this.plain(from - 1))) ? from - 2 : from - 1;
    return joining.includes(this.plain(at));
  }

  private textOf(from: number, to: number): string {
    return this.line.slice(this.words[from].start, this.words[to - 1].end);
  }

  private part<Value extends string>(value: Value, from: number, to: number): Part<Value> {
    return { value, text: this.textOf(from, to), start: this.words[from].start, end: this.words[to - 1].end };
  }

  /** The words nothing was read from, a part for each stretch of them. Words that only join are left out at its ends. */
  private leftOver(read: boolean[]): Part[] {
    const text = this.line.trim();
    if (!text) return [];
    if (!read.includes(true)) {
      const start = this.line.indexOf(text);
      return [{ value: text, text, start, end: start + text.length }];
    }
    const rest: Part[] = [];
    let from = 0;
    while (from < this.words.length) {
      if (read[from]) {
        from++;
        continue;
      }
      let to = from + 1;
      while (to < this.words.length && !read[to] && !this.words[to].breaks) to++;
      let [first, last] = [from, to];
      while (first < last && isJoining(this.plain(first))) first++;
      while (last > first && isJoining(this.plain(last - 1))) last--;
      if (first < last) rest.push(this.part(this.textOf(first, last), first, last));
      from = to;
    }
    return rest;
  }
}

/** Words that only join a line together. On their own they say nothing, so they are not kept as left over. */
export function isJoining(plain: string): boolean {
  return AND.has(plain) || GOES_ON.has(plain) || THE.has(plain) || MINE.has(plain) || THE_FILM.has(plain) || WATCHED.has(plain) || JOINS.has(plain);
}
const JOINS = new Set(["in", "to", "for", "i", "we", "then", "so", "just", "also", "finally", "me", "took", "."]);

/** The formats that are only seen in a cinema, so a place named beside one is a cinema. */
const SHOWN_IN_CINEMAS = new Set(FORMATS.filter(({ kind, name }) => kind === "print" || name === "IMAX" || name === "Dolby Cinema").map(({ name }) => name));

/** The table by the first word of each spelling, so a line is only compared with what could be in it. */
const BY_FIRST_WORD = Map.groupBy(SPELLINGS, ({ words }) => words[0]);
const ORDER = new Map(SPELLINGS.map((spelling, index) => [spelling, index]));
function startingWith(word: string): Spelling[] {
  return BY_FIRST_WORD.get(isLaterThanFirst(word) ? NTH : word) ?? [];
}

/** The spellings a typo may be forgiven in, each with a word long enough. */
const MAY_HAVE_TYPO = SPELLINGS.filter(({ typos, words }) => typos && words.some((word) => word.length >= WATCHING_TYPO_MIN_LETTERS) && !words.some((word) => word.endsWith("+")));

/** Every word of a service, a format or a chain, so that "with Disney" is not a person. */
const TABLE_WORDS = new Set(SPELLINGS.filter(({ kind }) => ["service", "format", "chain"].includes(kind)).flatMap(({ words }) => words));

/** Are these words written here? With `typos`, one of the long ones may be a letter off. */
function isSpelledAt(line: Word[], from: number, spelling: string[], typos: boolean): boolean {
  let slips = 0;
  for (const [index, expected] of spelling.entries()) {
    const word = line[from + index];
    if (!word || (index > 0 && word.breaks)) return false;
    if (word.plain === expected || (expected === NTH && isLaterThanFirst(word.plain))) continue;
    if (!typos || expected.length < WATCHING_TYPO_MIN_LETTERS || word.plain.length < WATCHING_TYPO_MIN_LETTERS) return false;
    if (!withinEdits(word.plain, expected, WATCHING_TYPO_MAX_EDITS)) return false;
    slips += 1;
  }
  return typos ? slips === 1 : true;
}

/** "2nd", "11th", "103rd", and not "1st". */
function isLaterThanFirst(word: string): boolean {
  const number = /^(\d+)(?:st|nd|rd|th)$/.exec(word);
  return number !== null && Number(number[1]) > 1;
}

/** Which words the line takes back, or uses for something else: "not at home", "will rewatch", "home alone". */
function ruledOut(line: string, words: Word[]): boolean[] {
  const out = words.map(() => false);
  const thought = (from: number) => {
    let to = from + 1;
    while (to < words.length && !words[to].breaks && !NEW_THOUGHT.has(words[to].plain)) to++;
    return to;
  };
  words.forEach((word, at) => {
    if (NOT_SO.has(word.plain) && !(word.plain === "no" && words[at + 1]?.plain === "ads")) out.fill(true, at, thought(at));
    for (const phrase of OTHER_PHRASES) {
      const spelling = phrase.split(" ");
      // "at home alone" is not the film.
      if (phrase === "home alone" && words[at - 1]?.plain === "at") continue;
      if (isSpelledAt(words, at, spelling, false)) out.fill(true, at, at + spelling.length);
    }
    // "35mm > digital" compares, and says nothing about this time.
    if (/[<>=]/.test(word.gap)) {
      let first = at - 1;
      while (first > 0 && !words[first].breaks) first--;
      out.fill(true, Math.max(first, 0), thought(at));
    }
    // "rewatch?" is a question, not something that happened.
    const end = thought(at);
    if ((words[end]?.gap ?? line.slice(words[words.length - 1].end)).trimStart().startsWith("?")) out[at] = true;
  });
  // Words in quotation marks are someone else's, or a title.
  for (const quoted of line.matchAll(/["“][^"“”]+["”]/g)) {
    if (quoted[0].length === line.trim().length) continue;
    words.forEach(({ start }, at) => {
      if (start > quoted.index && start < quoted.index + quoted[0].length) out[at] = true;
    });
  }
  return out;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index);
}
