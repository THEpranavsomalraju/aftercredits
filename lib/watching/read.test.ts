import { describe, expect, it } from "vitest";
import {
  FILM_CUTS,
  WATCHING_MIN_FOUND_SHARE,
  WATCHING_MIN_LABELLED_LINES,
  WATCHING_MIN_RIGHT_SHARE,
  WATCHING_SPEED_LINES,
  WATCHING_SPEED_MAX_MS,
} from "@/lib/config";
import { HELD_OUT } from "./held-out.test-data";
import { LINES, TRAPS, type Label, type LabelledLine } from "./lines.test-data";
import { CHAINS, CUTS, SETTINGS, SPELLINGS } from "./names";
import { isJoining, readWatching, type Part, type WatchingParts } from "./read";

const KINDS = ["service", "setting", "format", "cut", "company", "alone", "again"] as const;

/** What the reader got wrong in one line: what it said that is not there, and what is there that it did not say. */
type Miss = { line: string; wrong: string[]; missed: string[] };
type Score = { reported: number; right: number; there: number; misses: Miss[] };

const inLabel = (label: Label) =>
  [...KINDS, "chain" as const].flatMap((kind) => [label[kind] ?? []].flat().map((value) => `${kind}: ${value === true ? kind : value}`));
const inReading = (read: WatchingParts) => [
  ...KINDS.flatMap((kind) => read[kind].map((part) => `${kind}: ${part.value}`)),
  ...read.setting.flatMap(({ chain }) => (chain ? [`chain: ${chain}`] : [])),
];

/** Reads every line and counts part by part. A part is right only when both its kind and its value are. */
function score(lines: LabelledLine[]): Score {
  const total: Score = { reported: 0, right: 0, there: 0, misses: [] };
  for (const [line, label] of lines) {
    const wrong = inReading(readWatching(line));
    const missed: string[] = [];
    total.reported += wrong.length;
    for (const part of inLabel(label)) {
      total.there += 1;
      const at = wrong.indexOf(part);
      if (at === -1) missed.push(part);
      else {
        wrong.splice(at, 1);
        total.right += 1;
      }
    }
    if (wrong.length + missed.length > 0) total.misses.push({ line, wrong, missed });
  }
  return total;
}

/** The score in words, with every line it got wrong. Shown when a test fails, or with WATCHING_SCORES=1. */
function report(name: string, lines: LabelledLine[], { reported, right, there, misses }: Score): string {
  const share = (of: number) => `${((100 * right) / of).toFixed(1)}%`;
  const rows = misses.map(({ line, wrong, missed }) => `  ${JSON.stringify(line)}  wrong: ${wrong.join(", ") || "-"}  missed: ${missed.join(", ") || "-"}`);
  return [`${name}: ${lines.length} lines. Right ${share(reported)} (${right} of ${reported}). Found ${share(there)} (${right} of ${there}).`, ...rows].join("\n");
}

function expectGoodEnough(name: string, lines: LabelledLine[]) {
  const result = score(lines);
  const words = report(name, lines, result);
  if (process.env.WATCHING_SCORES) console.log(words);
  expect(result.right / result.reported, words).toBeGreaterThanOrEqual(WATCHING_MIN_RIGHT_SHARE);
  expect(result.right / result.there, words).toBeGreaterThanOrEqual(WATCHING_MIN_FOUND_SHARE);
}

describe("readWatching, scored on labelled lines", () => {
  const known = [...LINES, ...TRAPS];

  it("has enough lines, and none twice", () => {
    expect(known.length).toBeGreaterThanOrEqual(WATCHING_MIN_LABELLED_LINES);
    const all = [...known, ...HELD_OUT].map(([line]) => line);
    expect(all.filter((line, index) => all.indexOf(line) !== index)).toEqual([]);
  });

  // The reader was written against these, so a high score here is the least to expect and proves little.
  it("is right in what it says, and finds most of what is there", () => expectGoodEnough("Known", known));

  it("sorts nothing wrongly in a line that only looks like a match", () => {
    expect(score(TRAPS).misses.filter(({ wrong }) => wrong.length > 0)).toEqual([]);
  });

  // This is the score that counts. It is held to the same marks.
  it.skipIf(HELD_OUT.length === 0)("is as good on lines it was not written for (#353)", () => expectGoodEnough("Held out", HELD_OUT));
});

describe("readWatching", () => {
  const everyLine = [...LINES, ...TRAPS].map(([line]) => line);
  const allParts = (line: string) => (Object.values(readWatching(line)) as Part[][]).flat().sort((a, b) => a.start - b.start);

  it("gives each part the exact piece of the line it came from, and no two the same piece", () => {
    for (const line of everyLine) {
      let last = 0;
      for (const part of allParts(line)) {
        expect(line.slice(part.start, part.end)).toBe(part.text);
        expect(part.start).toBeGreaterThanOrEqual(last);
        last = part.end;
      }
    }
  });

  it("loses no word: each is in a part, left over, or only joins the line together", () => {
    for (const line of everyLine) {
      let rest = line;
      for (const part of allParts(line).reverse()) rest = `${rest.slice(0, part.start)} ${rest.slice(part.end)}`;
      const lost = (rest.toLowerCase().match(/w\/|[\p{L}\p{N}'’]+/gu) ?? []).filter((word) => !isJoining(word.replace(/’/g, "'")));
      expect(lost, line).toEqual([]);
    }
  });

  it("says the same thing once, however often the line does", () => {
    for (const line of everyLine) {
      const said = inReading(readWatching(line)).filter((part) => !part.startsWith("chain"));
      const chains = readWatching(line).setting.map(({ value, chain }) => `${value} ${chain}`);
      expect(new Set(chains).size, line).toBe(chains.length);
      expect(new Set(said.filter((part) => !part.startsWith("setting"))).size, line).toBe(said.filter((part) => !part.startsWith("setting")).length);
    }
  });

  // #267: no result names a particular cinema or home, so what can be shown is only ever one of our own words.
  it("never gives a place's name, or whose home it is, outside the person's own text", () => {
    const settings = new Set<string>([...SETTINGS.map(({ name }) => name), "someone's home"]);
    const chains = new Set(CHAINS.map(({ name }) => name));
    for (const line of [...everyLine, "at Sam's house", "at AMC Fernwood Mills", "35mm at the Prism"]) {
      for (const { value, chain } of readWatching(line).setting) {
        expect(settings.has(value), line).toBe(true);
        if (chain) expect(chains.has(chain), line).toBe(true);
      }
    }
    expect(readWatching("at AMC Fernwood Mills").setting).toEqual([{ value: "cinema", chain: "AMC", text: "AMC Fernwood Mills", start: 3, end: 21 }]);
  });

  it("brings a line that is not about watching back whole", () => {
    expect(readWatching("  loved it, honestly ").leftOver).toEqual([{ value: "loved it, honestly", text: "loved it, honestly", start: 2, end: 20 }]);
    expect(allParts("   ")).toEqual([]);
  });

  it("gives the same answer every time", () => {
    for (const line of everyLine) expect(readWatching(line)).toEqual(readWatching(line));
  });

  it("copes with anything typed", () => {
    const odd = ["w/", "with", "at the", "and and and", "'s", "Sam's", "@ @ @", "🎬🎬", "\"", "“Netflix", "((((", "a".repeat(200), "with ".repeat(40), "at the ".repeat(28), "with Sam, ".repeat(20), "\u0000", "नेटफ्लिक्स", "నెట్‌ఫ్లిక్స్"];
    for (const line of odd) expect(() => readWatching(line), line).not.toThrow();
  });

  it("forgives a typo only in a name nothing else is a letter away from", () => {
    const service = (line: string) => readWatching(line).service.map(({ value }) => value);
    expect(service("Netfilx")).toEqual(["Netflix"]);
    for (const other of ["rubi", "mubo", "lulu", "canopy", "player", "youtuber", "peacocks"]) expect(service(`on ${other}`), other).toEqual([]);
    expect(readWatching("at Hawkins").setting).toEqual([]);
  });

  it(`reads ${WATCHING_SPEED_LINES} lines within ${WATCHING_SPEED_MAX_MS} ms`, () => {
    const many = Array.from({ length: WATCHING_SPEED_LINES }, (_, index) => everyLine[index % everyLine.length]);
    const started = performance.now();
    for (const line of many) readWatching(line);
    expect(performance.now() - started).toBeLessThan(WATCHING_SPEED_MAX_MS);
  });
});

describe("the table of names", () => {
  it("has no spelling twice, and each as the reader looks for it", () => {
    const all = SPELLINGS.map(({ words }) => words.join(" "));
    expect(all.filter((text, index) => all.indexOf(text) !== index)).toEqual([]);
    for (const text of all) expect(text).toMatch(/^(#nth )?[a-z0-9+' ]+$/);
  });

  it("knows every cut a log can hold", () => {
    expect(CUTS.map(({ name }) => name).sort()).toEqual(FILM_CUTS.map(({ id }) => id).sort());
  });
});
