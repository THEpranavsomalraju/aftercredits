import {
  WATCHING_MIN_LOGS,
  WATCHING_MIN_SHARE,
  WATCHING_MOSTLY_MIN_COVERAGE,
  WATCHING_NARROWER_MIN_SHARE,
  WATCHING_PAIR_MIN_LOGS,
  WATCHING_PAIR_MIN_SHARE,
  WATCHING_PROOF_MAX_FILMS,
  WATCHING_PROOF_MIN_FILMS,
  WATCHING_RECENT_DAYS,
  WATCHING_RECENT_MIN_CHANGE,
  WATCHING_TIE_MARGIN,
} from "@/lib/config";
import { FORMATS, type Setting } from "./names";
import type { WatchingParts } from "./read";
import { namePlaces, type NamedVenue } from "./places";

// What is typical of how one person watches films, worked out from what they wrote on their logs.
// It is a plain function of the logs: no clock, no network, no chance, and the order of the logs does not matter.
// It gives numbers and names. The card writes the words.
//
// PRIVACY. There are two results. `own` is for the person alone. `shareable` is worked out again from nothing but
// their public logs, and names no single cinema, because the one a person goes to every week says where they live.
// It can name the chain. Neither result ever holds who they watched with.

/** One log, as this file needs it. Leave out films the person did not finish, as the card does. */
export type ReadLog = {
  filmId: string;
  /** The day it was watched, as year-month-day, or null. */
  watchedOn: string | null;
  /** Only the person can see this log. */
  onlyMe: boolean;
  /** The log came from a file. With no line it is left out of every count, because nobody was asked. */
  imported: boolean;
  /** What readWatching made of its details line, or null when it has none. */
  parts: WatchingParts | null;
};

/**
 * One way of watching. It holds one part, or two that go together: "Netflix" and "home".
 * "Mostly Netflix at home, 212 of 340" is service, setting, count and of.
 */
export type Way = {
  service?: string;
  venue?: string;
  format?: string;
  setting?: Setting;
  /** Which of them the count is of. The other is true of most of those logs. */
  leads: WayKind;
  /** The logs that say the part that leads, of all that say how they were watched. */
  count: number;
  of: number;
  share: number;
  /** Whether "mostly" is true. When it is not, this is only what comes up most often. */
  mostly: boolean;
  /** Films that show it, the newest first. */
  proof: string[];
};

/** A named cinema or a format, and how many logs say it. */
export type Counted = { name: string; count: number; proof: string[] };

export type Habits = {
  /** The logs counted: all but those from a file with no line. */
  logged: number;
  /** How many of them say how they were watched. */
  saysHow: number;
  /** The commonest way, and any so close behind that neither can be called first. Empty when there is none. */
  most: Way[];
  /** The cinemas they name, the most visited first. In `shareable` these are chains. */
  places: Counted[];
  formats: Counted[];
  /** Out of the logs that say either. Null when too few do. A log that says neither is not counted as alone. */
  company: { alone: number; withOthers: number } | null;
};

export type WatchingHabits = Record<"own" | "shareable", Habits & {
  /** The same for the last WATCHING_RECENT_DAYS, when the person has clearly changed. Otherwise null. */
  lately: Habits | null;
}>;

/** What a way of watching can be made of, the most telling first. */
const WAY_KINDS = ["service", "venue", "format", "setting"] as const;
export type WayKind = (typeof WAY_KINDS)[number];

/** What one log says, with each thing once. */
type Entry = {
  filmId: string;
  watchedOn: string | null;
  service: Set<string>;
  venue: Set<string>;
  format: Set<string>;
  setting: Set<Setting>;
  alone: boolean;
  withOthers: boolean;
};

/** One thing that comes up, and the logs that say it. */
type Tally = { kind: WayKind; name: string; entries: Set<Entry> };

export function watchingHabits(logs: ReadLog[]): WatchingHabits {
  const counted = logs.filter((log) => log.parts !== null || !log.imported);

  // The person's own spellings of one cinema become one name.
  const placeOf = namePlaces(counted.flatMap((log) => log.parts?.venue ?? []));
  const own = counted.map((log) => entryOf(log, placeOf));

  // Private logs are gone before anything is counted, and so is every cinema's own name.
  const shareable = counted.filter((log) => !log.onlyMe).map((log) => entryOf(log, ({ chain }) => chain));

  return { own: withLately(own), shareable: withLately(shareable) };
}

function entryOf(log: ReadLog, placeOf: (venue: NamedVenue) => string | undefined): Entry {
  const parts = log.parts;
  const values = <Value extends string>(list: { value: Value }[] | undefined) => new Set((list ?? []).map(({ value }) => value));
  const format = values(parts?.format);
  const setting = values(parts?.setting);
  // A named cinema, a print and an IMAX screen are all "at the cinema", unless the line says somewhere else.
  const inCinema = parts !== null && (parts.venue.length > 0 || [...format].some((name) => CINEMA_FORMATS.has(name)));
  if (inCinema && setting.size === 0) setting.add("cinema");
  const alone = (parts?.alone.length ?? 0) > 0;
  const withOthers = (parts?.company.length ?? 0) > 0;
  return {
    filmId: log.filmId,
    watchedOn: log.watchedOn,
    service: values(parts?.service),
    venue: new Set((parts?.venue ?? []).flatMap((venue) => placeOf(venue) ?? [])),
    format,
    setting,
    // A line that says both cannot be counted as either.
    alone: alone && !withOthers,
    withOthers: withOthers && !alone,
  };
}

const CINEMA_FORMATS = new Set(FORMATS.filter(({ kind }) => kind === "print" || kind === "auditorium").map(({ name }) => name));

function withLately(entries: Entry[]): Habits & { lately: Habits | null } {
  const always = habitsOf(entries);
  return { ...always, lately: latelyOf(entries, always) };
}

function habitsOf(entries: Entry[]): Habits {
  const saying = entries.filter((entry) => WAY_KINDS.some((kind) => entry[kind].size > 0));
  const habits: Habits = { logged: entries.length, saysHow: saying.length, most: [], places: [], formats: [], company: companyOf(entries) };
  if (saying.length < WATCHING_MIN_LOGS) return habits;

  const tallies = tallyOf(saying);
  return {
    ...habits,
    most: waysOf(tallies, saying.length, entries.length),
    places: countedOf(tallies, "venue"),
    formats: countedOf(tallies, "format"),
  };
}

/** Everything that comes up, the commonest first. Equal counts go by kind and then by name, so the order never flips. */
function tallyOf(entries: Entry[]): Tally[] {
  const found = new Map<string, Tally>();
  for (const entry of entries) {
    for (const kind of WAY_KINDS) {
      for (const name of entry[kind]) {
        const key = `${kind}:${name}`;
        const tally = found.get(key) ?? { kind, name, entries: new Set() };
        tally.entries.add(entry);
        found.set(key, tally);
      }
    }
  }
  return [...found.values()].sort(
    (a, b) => b.entries.size - a.entries.size || WAY_KINDS.indexOf(a.kind) - WAY_KINDS.indexOf(b.kind) || byText(a.name, b.name),
  );
}

/** The commonest way of watching, and any tied with it. */
function waysOf(tallies: Tally[], saysHow: number, logged: number): Way[] {
  const share = (tally: Tally) => tally.entries.size / saysHow;
  const common = tallies.filter((tally) => share(tally) >= WATCHING_MIN_SHARE && filmsOf(tally.entries).length >= WATCHING_PROOF_MIN_FILMS);

  // "Netflix" says more than "at home". The wider one gives way when the narrower is true of most of it.
  const candidates = common.filter(
    (wide) =>
      wide.kind !== "setting" ||
      !common.some((narrow) => narrow.kind !== "setting" && both(narrow, wide) / wide.entries.size >= WATCHING_NARROWER_MIN_SHARE),
  );

  const chosen: Tally[] = [];
  for (const tally of candidates) {
    if (chosen.length > 0 && share(chosen[0]) - share(tally) > WATCHING_TIE_MARGIN + ROUNDING) break;
    // Netflix and the laptop it is watched on are one habit seen twice, not two that are tied.
    if (chosen.some((one) => both(one, tally) / tally.entries.size > HALF)) continue;
    chosen.push(tally);
  }

  const covered = saysHow / logged >= WATCHING_MOSTLY_MIN_COVERAGE;
  return chosen.map((tally) => {
    const second = pairOf(tally, tallies);
    const together = second ? [...tally.entries].filter((entry) => second.entries.has(entry)) : [];
    return {
      [tally.kind]: tally.name,
      ...(second && { [second.kind]: second.name }),
      leads: tally.kind,
      count: tally.entries.size,
      of: saysHow,
      share: share(tally),
      mostly: covered && share(tally) > HALF,
      // The logs that show both parts come first.
      proof: [...new Set([...filmsOf(together), ...filmsOf(tally.entries)])].slice(0, WATCHING_PROOF_MAX_FILMS),
    };
  });
}

/** "Mostly" and "the same logs" mean more than half. That is what the words mean, so it is not a setting. */
const HALF = 1 / 2;

/** Shares are divisions, so two that should be exactly the margin apart can differ by a hair. */
const ROUNDING = 1e-9;

/**
 * The part that goes with this one, when most of its logs have it.
 *
 * A service, a disc or a laptop goes with a setting, judged on the logs that name one: "netflix" and "netflix at
 * home" are one habit, and the first only leaves something out. A cinema and a format go together judged on all the
 * logs, because a visit with no format is an ordinary screening and not one where "35mm" was left out.
 */
function pairOf(first: Tally, tallies: Tally[]): Tally | undefined {
  const inCinema = first.kind === "venue" || (first.kind === "format" && CINEMA_FORMATS.has(first.name));
  if (first.kind === "setting") return undefined;
  const kind: WayKind = first.kind === "venue" ? "format" : inCinema ? "venue" : "setting";
  const judgedOn = kind === "setting" ? [...first.entries].filter((entry) => entry.setting.size > 0).length : first.entries.size;
  return tallies
    .filter((tally) => tally.kind === kind)
    .map((tally) => ({ tally, count: both(first, tally) }))
    .filter(({ count }) => count >= WATCHING_PAIR_MIN_LOGS && count / judgedOn >= WATCHING_PAIR_MIN_SHARE)
    .sort((a, b) => b.count - a.count || byText(a.tally.name, b.tally.name))[0]?.tally;
}

/** How many logs say both. */
function both(a: Tally, b: Tally): number {
  let count = 0;
  for (const entry of a.entries) if (b.entries.has(entry)) count++;
  return count;
}

function countedOf(tallies: Tally[], kind: "venue" | "format"): Counted[] {
  return tallies
    .filter((tally) => tally.kind === kind)
    .map(({ name, entries }) => ({ name, count: entries.size, films: filmsOf(entries) }))
    .filter(({ films }) => films.length >= WATCHING_PROOF_MIN_FILMS)
    .map(({ name, count, films }) => ({ name, count, proof: films.slice(0, WATCHING_PROOF_MAX_FILMS) }));
}

function companyOf(entries: Entry[]): Habits["company"] {
  const alone = entries.filter((entry) => entry.alone).length;
  const withOthers = entries.filter((entry) => entry.withOthers).length;
  return alone + withOthers < WATCHING_MIN_LOGS ? null : { alone, withOthers };
}

/** The last WATCHING_RECENT_DAYS up to the newest watch date, when they show a way of watching that has clearly grown. */
function latelyOf(entries: Entry[], always: Habits): Habits | null {
  const newest = entries.reduce<string | null>((last, { watchedOn }) => (watchedOn && (!last || watchedOn > last) ? watchedOn : last), null);
  if (!newest) return null;
  const from = new Date(Date.parse(newest) - WATCHING_RECENT_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const lately = habitsOf(entries.filter(({ watchedOn }) => watchedOn !== null && watchedOn > from));

  const [way] = lately.most;
  if (!way) return null;
  const name = way[way.leads]!;
  const before = entries.filter((entry) => (entry[way.leads] as Set<string>).has(name)).length / always.saysHow;
  return way.share - before >= WATCHING_RECENT_MIN_CHANGE - ROUNDING ? lately : null;
}

/** The different films of these logs, the newest watch first. Films with no date come last. */
function filmsOf(entries: Iterable<Entry>): string[] {
  const sorted = [...entries].sort((a, b) => byText(b.watchedOn ?? "", a.watchedOn ?? "") || byText(a.filmId, b.filmId));
  return [...new Set(sorted.map(({ filmId }) => filmId))];
}

/** Plain order of the letters, the same on every computer. */
function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
