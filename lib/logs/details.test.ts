import { describe, expect, it } from "vitest";
import { LOG_DETAILS_LINE_MAX_CHARS, LOG_VERSION_NOTE_MAX_CHARS, LOG_WATCHED_WITH_MAX_CHARS, LOG_WHERE_MAX_CHARS } from "@/lib/config";
import {
  detailParts,
  detailsLineFrom,
  detailsLineOf,
  fittingFix,
  readDetails,
  sortDetails,
  suggestionsFor,
  withMove,
  withSuggestion,
  type SortedDetails,
} from "./details";

const NOTHING: SortedDetails = { howWatched: null, cut: null, versionNote: "", where: "", watchedWith: "", rewatch: false };

/** A line, and the columns it sorts into. Only the columns that are not empty are written out. */
type Row = [line: string, sorted: Partial<SortedDetails>];

describe("sortDetails", () => {
  const rows: Row[] = [
    // The line the log window's own example is built on.
    ["on 35mm at the Prism with Maya, director’s cut", { howWatched: "35mm", cut: "directors", where: "the Prism", watchedWith: "Maya" }],
    ["On 35mm at the Prism with Maya, director's cut", { howWatched: "35mm", cut: "directors", where: "the Prism", watchedWith: "Maya" }],

    // How it was watched.
    ["in a cinema", { howWatched: "cinema" }],
    ["at the cinema with friends", { howWatched: "cinema", watchedWith: "friends" }],
    ["the theater", { howWatched: "cinema" }],
    ["theatre", { howWatched: "cinema" }],
    ["on the big screen at last", { howWatched: "cinema", versionNote: "at last" }],
    ["at home", { howWatched: "home" }],
    ["AT HOME", { howWatched: "home" }],
    ["home", { howWatched: "home" }],
    ["on 70mm", { howWatched: "70mm" }],
    ["35 mm print", { howWatched: "35mm" }],
    ["on disc", { howWatched: "disc" }],
    // A format's own name is kept as well as sorted.
    ["theatrical cut on dvd", { howWatched: "disc", cut: "theatrical", versionNote: "dvd" }],
    ["on 4K Blu-ray, extended", { howWatched: "disc", cut: "extended", versionNote: "4K Blu-ray" }],
    ["in IMAX with Sam", { howWatched: "cinema", versionNote: "IMAX", watchedWith: "Sam" }],
    // Two ways named: the more exact one.
    ["70mm IMAX", { howWatched: "70mm", versionNote: "IMAX" }],
    ["at the Prism in 70mm", { howWatched: "70mm", where: "the Prism" }],

    // Which cut.
    ["Director's Cut, at home, rewatch", { howWatched: "home", cut: "directors", rewatch: true }],
    ["extended", { cut: "extended" }],
    ["extended edition", { cut: "extended" }],
    ["restoration", { cut: "restoration" }],
    ["4K restoration at the BFI", { cut: "restoration", versionNote: "4K restoration", where: "the BFI" }],

    // Streaming services and anything unknown are kept as written.
    ["Netflix at home", { howWatched: "home", versionNote: "Netflix" }],
    ["watched this on netflix at home", { howWatched: "home", versionNote: "netflix" }],
    ["Mubi", { versionNote: "Mubi" }],
    ["on my laptop in bed", { versionNote: "my laptop in bed" }],
    ["in the garden on a projector", { versionNote: "in the garden on a projector" }],
    ["live score, 16mm", { versionNote: "live score, 16mm" }],

    // Where.
    ["at AMC Concord Mills", { where: "AMC Concord Mills" }],
    ["at the Odeon Leicester Square", { where: "the Odeon Leicester Square" }],
    ["with Ana and Ben at the Rio in Dalston", { where: "the Rio in Dalston", watchedWith: "Ana and Ben" }],
    ["@ the Lantern", { where: "the Lantern" }],
    // A place with a cinema's word in its name is a cinema.
    ["at Prism Cinema", { howWatched: "cinema", where: "Prism Cinema" }],
    // "at" before a time is not a place.
    ["at midnight, cinema", { howWatched: "cinema", versionNote: "at midnight" }],

    // Who with. It never lands in the version note, which other people can read.
    ["with Maya.", { watchedWith: "Maya" }],
    ["with extended family", { watchedWith: "extended family" }],
    ["with the kids on disc", { howWatched: "disc", watchedWith: "the kids" }],
    ["with Sam, with popcorn", { watchedWith: "Sam", versionNote: "with popcorn" }],
    // Not a person.
    ["with subtitles", { versionNote: "with subtitles" }],
    ["with a live score at the Rio", { versionNote: "with a live score", where: "the Rio" }],

    // Rewatch.
    ["rewatch", { rewatch: true }],
    ["rewatched at home", { howWatched: "home", rewatch: true }],
    ["saw it again with Sam", { watchedWith: "Sam", rewatch: true }],
    ["big screen, second time", { howWatched: "cinema", rewatch: true }],

    // The traps. When unsure, the words stay unsorted.
    // "again" is not part of who they were with.
    ["cinema with my dad again", { howWatched: "cinema", watchedWith: "my dad", rewatch: true }],
    // Not the extended cut.
    ["extended family visit", { versionNote: "extended family visit" }],
    // Not "at home".
    ["home alone", { versionNote: "home alone" }],
    ["nursing home with gran", { versionNote: "nursing home", watchedWith: "gran" }],
    // No "at", so it is not taken for a place. The person can move it.
    ["Sam’s place", { versionNote: "Sam’s place" }],
    ["at Sam's place", { where: "Sam's place" }],
    // "final cut" is not one of the cuts, and DCP is not one of the ways of watching.
    ["final cut, DCP", { versionNote: "final cut, DCP" }],
    // "again" in the middle of a name is not a rewatch.
    ["Never Again double bill", { versionNote: "Never Again double bill" }],
    ["restored print", { versionNote: "restored print" }],
    ["", {}],
    ["   ", {}],
  ];

  it("has a table of at least thirty lines", () => {
    expect(rows.length).toBeGreaterThanOrEqual(30);
  });

  it.each(rows)("%j", (line, sorted) => {
    expect(sortDetails(line)).toEqual({ ...NOTHING, ...sorted });
  });

  it("gives the same answer every time it is asked", () => {
    for (const [line] of rows) expect(sortDetails(line)).toEqual(sortDetails(line));
  });

  it("never sorts into a column more than the column holds", () => {
    const long = "x".repeat(LOG_DETAILS_LINE_MAX_CHARS - 10);
    expect(sortDetails(long).versionNote).toBe("");
    expect(sortDetails(`at ${long}`).where).toBe("");
    for (const line of [long, `at ${long}`, `with ${long}`, `${long}, at home`]) {
      const sorted = sortDetails(line);
      expect(sorted.versionNote.length).toBeLessThanOrEqual(LOG_VERSION_NOTE_MAX_CHARS);
      expect(sorted.where.length).toBeLessThanOrEqual(LOG_WHERE_MAX_CHARS);
      expect(sorted.watchedWith.length).toBeLessThanOrEqual(LOG_WATCHED_WITH_MAX_CHARS);
    }
    // What does fit is still sorted.
    expect(sortDetails(`${long}, at home`)).toEqual({ ...NOTHING, howWatched: "home" });
  });

  it("keeps who they were with out of the version note even when it is too long for its own column", () => {
    const names = Array.from({ length: 30 }, (_, index) => `Person${index}`).join(" and ");
    expect(sortDetails(`with ${names}, at home`)).toEqual({ ...NOTHING, howWatched: "home" });
  });
});

describe("readDetails, corrections made by hand", () => {
  const line = "on 35mm at the Prism with Maya, director’s cut";

  it("moves a written part to another column", () => {
    const reading = readDetails("Sam’s place, DCP", { moved: [{ text: "Sam’s place", to: "where" }] });
    expect(reading.sorted).toEqual({ ...NOTHING, where: "Sam’s place", versionNote: "DCP" });
    expect(reading.stale).toBe(false);
  });

  it("joins a moved part to what its new column already holds", () => {
    expect(sortDetails(line, { moved: [{ text: "Maya", to: "where" }] })).toMatchObject({ where: "the Prism, Maya", watchedWith: "" });
  });

  it("changes how it was watched, and the cut, to another choice", () => {
    expect(sortDetails(line, { howWatched: "70mm", cut: "extended" })).toMatchObject({ howWatched: "70mm", cut: "extended" });
  });

  it("puts the words back among the written parts when a guess is taken away", () => {
    expect(sortDetails("extended, at home", { cut: null })).toEqual({ ...NOTHING, howWatched: "home", versionNote: "extended" });
    expect(sortDetails("home", { howWatched: null })).toEqual({ ...NOTHING, versionNote: "home" });
    expect(sortDetails("at Prism Cinema", { howWatched: null })).toEqual({ ...NOTHING, where: "Prism Cinema" });
    expect(sortDetails("once again", { rewatch: false })).toEqual({ ...NOTHING, versionNote: "once again" });
  });

  it("says a correction is stale when the line has no such part or no such guess", () => {
    expect(readDetails("at home", { moved: [{ text: "the Prism", to: "where" }] }).stale).toBe(true);
    expect(readDetails("at the Prism", { moved: [{ text: "the Prism", to: "where" }] }).stale).toBe(true);
    expect(readDetails("Mubi", { howWatched: "cinema" }).stale).toBe(true);
    expect(readDetails("Mubi", { cut: null }).stale).toBe(true);
    expect(readDetails("Mubi", { rewatch: false }).stale).toBe(true);
    // A stale correction changes nothing.
    expect(readDetails("Mubi", { howWatched: "cinema", moved: [{ text: "Hulu", to: "where" }] }).sorted).toEqual(sortDetails("Mubi"));
  });

  it("keeps only the corrections that still fit once the line has changed", () => {
    const fix = { howWatched: "70mm" as const, cut: null, moved: [{ text: "Maya", to: "where" as const }] };
    expect(fittingFix(line, fix)).toEqual(fix);
    expect(fittingFix("on 35mm with Idris", fix)).toEqual({ howWatched: "70mm" });
    expect(fittingFix("", fix)).toEqual({});
  });

  it("adds a move, and takes it away when the part goes back where it was sorted", () => {
    const moved = withMove(line, {}, "Maya", "versionNote");
    expect(moved).toEqual({ moved: [{ text: "Maya", to: "versionNote" }] });
    expect(withMove(line, moved, "Maya", "where")).toEqual({ moved: [{ text: "Maya", to: "where" }] });
    expect(withMove(line, moved, "Maya", "watchedWith")).toEqual({});
  });
});

describe("detailParts", () => {
  it("lists what was understood in the order a saved log does", () => {
    const parts = detailParts(readDetails("Netflix at home with Maya, director’s cut, again"));
    expect(parts.map((part) => part.words)).toEqual(["at home", "director’s cut", "Netflix", "with Maya", "rewatch"]);
    expect(parts.map((part) => part.kind)).toEqual(["howWatched", "cut", "piece", "piece", "rewatch"]);
    expect(parts[3]).toMatchObject({ slot: "watchedWith", text: "Maya" });
  });

  it("is empty for a line that says nothing", () => {
    expect(detailParts(readDetails("saw it"))).toEqual([]);
  });
});

describe("detailsLineFrom", () => {
  it("builds a line from a log's columns", () => {
    expect(
      detailsLineFrom({ howWatched: "35mm", cut: "directors", versionNote: "4K restoration", where: "the Prism", watchedWith: "Maya", rewatch: true }),
    ).toBe("on 35mm, director’s cut, 4K restoration, at the Prism, with Maya, rewatch");
    expect(detailsLineFrom({})).toBe("");
    expect(detailsLineFrom({ howWatched: null, cut: null, versionNote: " ", where: null })).toBe("");
  });

  it("sorts back into the columns it was built from", () => {
    const logs = [
      { howWatched: "35mm", cut: "directors", versionNote: "live score", where: "the Prism", watchedWith: "Maya", rewatch: true },
      { howWatched: "cinema", cut: "theatrical", versionNote: "", where: "Lantern Cinema", watchedWith: "", rewatch: false },
      { howWatched: "home", cut: "extended", versionNote: "Netflix", where: "", watchedWith: "my dad", rewatch: false },
      { howWatched: "disc", cut: "restoration", versionNote: "", where: "", watchedWith: "", rewatch: true },
      { howWatched: "70mm", cut: null, versionNote: "", where: "the Odeon", watchedWith: "Ana and Ben", rewatch: false },
      { howWatched: null, cut: null, versionNote: "DCP", where: "", watchedWith: "", rewatch: false },
    ] as const;
    for (const log of logs) expect(sortDetails(detailsLineFrom(log))).toEqual(log);
  });

  it("never builds a line longer than a line may be", () => {
    const line = detailsLineFrom({
      howWatched: "cinema",
      versionNote: "n".repeat(LOG_VERSION_NOTE_MAX_CHARS),
      where: "w".repeat(LOG_WHERE_MAX_CHARS),
      watchedWith: "p".repeat(LOG_WATCHED_WITH_MAX_CHARS),
      rewatch: true,
    });
    expect(line.length).toBeLessThanOrEqual(LOG_DETAILS_LINE_MAX_CHARS);
    expect(line.startsWith("in a cinema, nnn")).toBe(true);
  });
});

describe("detailsLineOf", () => {
  it("is the log's own words when it has them, and a line built from its columns when it has none", () => {
    expect(detailsLineOf({ detailsLine: "Netflix at home", howWatched: "home", versionNote: "Netflix" })).toBe("Netflix at home");
    expect(detailsLineOf({ howWatched: "home", versionNote: "Netflix" })).toBe("at home, Netflix");
    expect(detailsLineOf({ detailsLine: null, where: "the Prism" })).toBe("at the Prism");
  });
});

describe("suggestionsFor and withSuggestion", () => {
  const labels = (line: string) => suggestionsFor(line, sortDetails(line)).map((one) => one.label);

  it("offers the common phrases the line does not say yet", () => {
    expect(labels("")).toEqual(["in a cinema", "at home", "on 35mm", "director’s cut", "at …", "with …"]);
    expect(labels("on 35mm at the Prism ")).toEqual(["director’s cut", "with …"]);
    expect(labels("at home, director’s cut, with Maya ")).toEqual([]);
  });

  it("offers the phrases that finish what is being typed", () => {
    expect(labels("at the Prism on 3")).toEqual(["on 35mm"]);
    expect(labels("di")).toEqual(["director’s cut"]);
  });

  it("writes a phrase at the end of the line, in place of the letters it finishes", () => {
    const [finish] = suggestionsFor("at the Prism on 3", sortDetails("at the Prism on 3"));
    expect(withSuggestion("at the Prism on 3", finish)).toBe("at the Prism on 35mm");
    expect(withSuggestion("", { label: "at home", write: "at home" })).toBe("at home");
    expect(withSuggestion("Netflix", { label: "at home", write: "at home" })).toBe("Netflix at home");
    expect(withSuggestion("at home, ", { label: "director’s cut", write: "director’s cut", comma: true })).toBe("at home, director’s cut");
    expect(withSuggestion("on 35mm", { label: "with …", write: "with " })).toBe("on 35mm with ");
  });

  it("offers nothing from a person's own earlier logs: every phrase is one of a fixed few", () => {
    const fixed = ["in a cinema", "at home", "on 35mm", "on 70mm", "on disc", "director’s cut", "extended cut", "theatrical cut", "restoration", "rewatch", "at …", "with …"];
    for (const line of ["", "a", "at", "on", "ex", "th", "re", "with Maya at the Prism", "di", "in"]) {
      for (const label of labels(line)) expect(fixed).toContain(label);
    }
  });
});
