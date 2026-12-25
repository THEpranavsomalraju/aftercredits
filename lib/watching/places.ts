import { WATCHING_TYPO_MAX_EDITS, WATCHING_TYPO_MIN_LETTERS } from "@/lib/config";
import { withinEdits } from "@/lib/films/match";
import { CHAINS } from "./names";
import { CINEMA_WORDS } from "./words";

// One person's spellings of one cinema, brought together: "AMC Fernwood Mills", "amc fernwood" and "fernwood mills amc".
// Only ever within one person's own logs.
//
// Two names are one cinema when they are of the same chain, or both of none, and
// - they are the same words, whatever the capitals, and with or without "the" and "Cinema", or
// - one is the start of the other, and there is only one cinema it can be the start of. A person who goes to
//   "AMC Fernwood Mills" and "AMC Fernwood Park" may mean either by "AMC Fernwood", so that one stays apart.
// A chain on its own ("AMC") says too little, and stays apart as well.

export type NamedVenue = { value: string; chain?: string };

/** What a name comes down to: its chain, and its other words in order. */
type Core = { chain: string; words: string[]; key: string };

/** The function that gives each of these venues its one settled name. */
export function namePlaces(venues: NamedVenue[]): (venue: NamedVenue) => string {
  // People write the same few names again and again, so each is only worked out once.
  const known = new Map<string, Core>();
  const coreFor = (venue: NamedVenue) => {
    const written = `${venue.chain ?? ""}|${venue.value}`;
    const core = known.get(written) ?? coreOf(venue);
    known.set(written, core);
    return core;
  };

  const cores = new Map<string, Core>();
  const spellings = new Map<string, Map<string, number>>();
  for (const venue of venues) {
    const core = coreFor(venue);
    cores.set(core.key, core);
    const written = spellings.get(core.key) ?? new Map<string, number>();
    written.set(venue.value, (written.get(venue.value) ?? 0) + 1);
    spellings.set(core.key, written);
  }

  const all = [...cores.values()];
  const names = new Map<string, string>();
  for (const core of all) {
    // The longest names this one could be the start of, itself among them.
    const longer = all.filter((other) => startsWith(other, core));
    const longest = longer.filter((one) => !longer.some((other) => other !== one && startsWith(other, one)));
    const place = core.words.length > 0 && longest.length === 1 ? longest[0] : core;
    names.set(core.key, bestSpelling(spellings.get(place.key)!));
  }
  return (venue) => names.get(coreFor(venue).key) ?? venue.value;
}

function startsWith(name: Core, start: Core): boolean {
  return name.chain === start.chain && start.words.every((word, index) => name.words[index] === word);
}

const CHAIN_WORDS = new Map(
  CHAINS.map(({ name, anywhere = [], alone = [] }) => [name, [...anywhere, ...alone].flatMap((spelling) => spelling.split(" "))]),
);

/** Is this word the chain's own, typos forgiven as the reader forgives them? */
function isChainWord(word: string, chain: string): boolean {
  return (CHAIN_WORDS.get(chain) ?? []).some(
    (one) => one === word || (one.length >= WATCHING_TYPO_MIN_LETTERS && withinEdits(word, one, WATCHING_TYPO_MAX_EDITS)),
  );
}

function coreOf({ value, chain = "" }: NamedVenue): Core {
  const plain = value.toLowerCase().replace(/[’']/g, "").normalize("NFD").replace(/\p{Mn}/gu, "");
  const written = plain.match(/[\p{L}\p{N}]+/gu) ?? [];
  const own = written.filter((word) => word !== "the" && word !== "in" && !isChainWord(word, chain) && !CINEMA_WORDS.has(word));
  // A name that is nothing but such words keeps them.
  const words = own.length > 0 || chain ? own : written;
  return { chain, words, key: `${chain}|${words.join(" ")}` };
}

/** The spelling used most. Between equals, one with capitals, and then the first by its letters. */
function bestSpelling(written: Map<string, number>): string {
  const capitals = (text: string) => (/\p{Lu}/u.test(text) ? 1 : 0);
  return [...written].sort(([a, countA], [b, countB]) => countB - countA || capitals(b) - capitals(a) || (a < b ? -1 : 1))[0][0];
}
