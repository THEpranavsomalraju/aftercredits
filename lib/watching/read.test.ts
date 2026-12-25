import { describe, expect, it } from "vitest";
import {
  FILM_CUTS,
  WATCHING_MIN_FOUND_SHARE,
  WATCHING_MIN_LABELLED_LINES,
  WATCHING_MIN_RIGHT_SHARE,
  WATCHING_SPEED_LINES,
  WATCHING_SPEED_MAX_MS,
} from "@/lib/config";
import { LINES, TRAPS, UNSEEN_LINES, type Label, type LabelledLine } from "./lines.test-data";
import { CUTS, SPELLINGS } from "./names";
import { readWatching, type Part } from "./read";
import { JOINING } from "./words";

const KINDS = ["service", "venue", "setting", "format", "cut", "company", "alone", "again"] as const;

/** What the reader got wrong in one line: what it said that is not there, and what is there that it did not say. */
type Miss = { line: string; wrong: string[]; missed: string[] };
type Score = { reported: number; right: number; there: number; misses: Miss[] };

const partsOf = (label: Label) => KINDS.flatMap((kind) => [label[kind] ?? []].flat().map((value) => `${kind}: ${value === true ? kind : value}`));

/** Reads every line and counts part by part. A part is right only when both its kind and its value are. */
function score(lines: LabelledLine[]): Score {
  const total: Score = { reported: 0, right: 0, there: 0, misses: [] };
  for (const [line, label] of lines) {
    const read = readWatching(line);
    const wrong = KINDS.flatMap((kind) => read[kind].map((part) => `${kind}: ${part.value}`));
    const missed: string[] = [];
    total.reported += wrong.length;
    for (const part of partsOf(label)) {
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

describe("readWatching, scored on labelled lines", () => {
  const written = [...LINES, ...TRAPS];

  it("has enough lines, and none twice", () => {
    expect(written.length).toBeGreaterThanOrEqual(WATCHING_MIN_LABELLED_LINES);
    const all = [...written, ...UNSEEN_LINES].map(([line]) => line);
    expect(all.filter((line, index) => all.indexOf(line) !== index)).toEqual([]);
  });

  it("is right in what it says, and finds most of what is there", () => {
    const result = score(written);
    const words = report("Written against", written, result);
    if (process.env.WATCHING_SCORES) console.log(words);
    expect(result.right / result.reported, words).toBeGreaterThanOrEqual(WATCHING_MIN_RIGHT_SHARE);
    expect(result.right / result.there, words).toBeGreaterThanOrEqual(WATCHING_MIN_FOUND_SHARE);
  });

  it("sorts nothing wrongly in a line that only looks like a match", () => {
    expect(score(TRAPS).misses.filter(({ wrong }) => wrong.length > 0)).toEqual([]);
  });

  // Not held to the higher mark. These lines are here to say how it does on what it was not written for.
  it("holds up on lines it was not written against", () => {
    const result = score(UNSEEN_LINES);
    const words = report("Unseen", UNSEEN_LINES, result);
    if (process.env.WATCHING_SCORES) console.log(words);
    expect(result.right / result.reported, words).toBeGreaterThanOrEqual(WATCHING_MIN_FOUND_SHARE);
    expect(result.right / result.there, words).toBeGreaterThanOrEqual(WATCHING_MIN_FOUND_SHARE);
  });
});

describe("readWatching", () => {
  const everyLine = [...LINES, ...TRAPS, ...UNSEEN_LINES].map(([line]) => line);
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
      const lost = (rest.toLowerCase().match(/w\/|[\p{L}\p{N}']+/gu) ?? []).filter((word) => !JOINING.has(word));
      expect(lost, line).toEqual([]);
    }
  });

  it("brings a line that is not about watching back whole", () => {
    expect(readWatching("  loved it, honestly ").leftOver).toEqual([{ value: "loved it, honestly", text: "loved it, honestly", start: 2, end: 20 }]);
    expect(allParts("   ")).toEqual([]);
  });

  it("gives the same answer every time", () => {
    for (const line of everyLine) expect(readWatching(line)).toEqual(readWatching(line));
  });

  it("names the chain of a cinema, and keeps the cinema's name as this person wrote it", () => {
    const venue = (line: string) => readWatching(line).venue.map(({ value, chain }) => [value, chain]);
    expect(venue("AMC Fernwood Mills")).toEqual([["AMC Fernwood Mills", "AMC"]]);
    expect(venue("fernwood mills amc")).toEqual([["fernwood mills amc", "AMC"]]);
    // Whether this is the same cinema cannot be told from one line.
    expect(venue("AMC Fernwood")).toEqual([["AMC Fernwood", "AMC"]]);
    expect(venue("at the Prism")).toEqual([["Prism", undefined]]);
  });

  it("reads IMAX as part of a cinema's name or as the format, by what stands before it", () => {
    expect(readWatching("at the Harbour IMAX").format).toEqual([]);
    expect(readWatching("AMC Fernwood Mills IMAX").format).toMatchObject([{ value: "IMAX" }]);
  });

  it("never keeps a friend's name as a place", () => {
    const lines = ["at Sam's", "at Sam's house", "at Sam and Maya's", "at Sam & Maya's place", "at Priya Nair's", "at Sam's cinema", "at Uncle Ravi's house"];
    for (const line of lines) expect(readWatching(line).venue, line).toEqual([]);
  });

  it("forgives a typo only in a long name", () => {
    const service = (line: string) => readWatching(line).service.map(({ value }) => value);
    expect(service("Netfilx")).toEqual(["Netflix"]);
    expect(service("tubi")).toEqual(["Tubi"]);
    expect(service("mubi")).toEqual(["MUBI"]);
    for (const other of ["rubi", "mubo", "lulu", "canopy", "player"]) expect(service(`on ${other}`), other).toEqual([]);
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
    for (const text of all) expect(text).toMatch(/^[a-z0-9+' ]+$/);
  });

  it("knows every cut a log can hold", () => {
    expect(CUTS.map(({ name }) => name).sort()).toEqual(FILM_CUTS.map(({ id }) => id).sort());
  });
});
