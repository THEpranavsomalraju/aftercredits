import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOG_BATCH_IMPORTS_MAX, LOG_BATCH_MAX, LOG_BATCH_MAX_CHARS, LOG_STORED_TEXT_MAX_CHARS, LOG_TAGS_MAX, REVIEW_MAX_CHARS, TMDB_ID_MAX } from "@/lib/config";
import { logSchema } from "./log";
import { batchAddSchema, batchChangeSchema, isRealDay, latestWatchDay, logBatchSchema, logChangeSchema, newLogSchema } from "./wire";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const log = { id: ID, tmdbId: 27205, watchedOn: "2026-12-20", rating: 4, text: "  Quiet and exact.  " };

/** The first line a schema refuses with, or null when it accepts. */
function refusal(schema: { safeParse: (sent: unknown) => { success: boolean; error?: { issues: { message: string }[] } } }, sent: unknown) {
  const checked = schema.safeParse(sent);
  return checked.success ? null : checked.error!.issues[0].message;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-22T23:30:00.000Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a watch date", () => {
  it.each(["2026-12-22", "2024-02-29", "1895-12-28"])("%s is a real day", (day) => {
    expect(isRealDay(day)).toBe(true);
  });

  it.each(["2026-02-30", "2025-02-29", "2026-13-01", "2026-00-10", "0000-01-01", "26-12-22", "2026-12-22T10:00:00Z", ""])(
    "%s is not",
    (day) => {
      expect(isRealDay(day)).toBe(false);
    },
  );

  it("may be tomorrow by the server's clock, because it is tomorrow somewhere already, and no later", () => {
    expect(latestWatchDay(new Date())).toBe("2026-12-23");
    expect(refusal(newLogSchema, { ...log, watchedOn: "2026-12-23" })).toBeNull();
    expect(refusal(newLogSchema, { ...log, watchedOn: "2026-12-24" })).toBe("Pick a date that isn’t in the future.");
  });
});

describe("a new log from the log window", () => {
  it("is tidied: the words trimmed, the choices filled in, and nothing kept that is not a field", () => {
    expect(newLogSchema.parse({ ...log, userId: OTHER_ID, user_id: OTHER_ID, importId: OTHER_ID })).toEqual({
      id: ID,
      tmdbId: 27205,
      watchedOn: "2026-12-20",
      rating: 4,
      text: "Quiet and exact.",
      didNotFinish: false,
      onlyMe: false,
      spoilers: false,
      unpublished: false,
    });
  });

  it("carries the details line, sorted here into the details, with what was corrected by hand", () => {
    const parsed = newLogSchema.parse({ ...log, detailsLine: " on 35mm at the Prism with Maya, again ", detailsFix: { howWatched: "70mm" }, where: "Sent" });
    expect(parsed).toMatchObject({
      detailsLine: "on 35mm at the Prism with Maya, again",
      howWatched: "70mm",
      where: "the Prism",
      watchedWith: "Maya",
      rewatch: true,
    });
    expect(newLogSchema.safeParse({ ...log, detailsLine: "at home", detailsFix: { cut: null } }).success).toBe(false);
  });

  it("keeps to the same rules as the log window's own check", () => {
    // One set of fields behind both, so a rule cannot hold in one and not in the other.
    for (const change of [{ rating: 4.25 }, { rating: undefined }, { text: "a".repeat(REVIEW_MAX_CHARS + 1) }, { where: "x".repeat(81) }]) {
      const viaRoute = refusal(newLogSchema, { ...log, ...change });
      expect(viaRoute).not.toBeNull();
      expect(viaRoute).toBe(refusal(logSchema, { filmId: "tmdb-27205", ...log, ...change }));
    }
  });

  it("needs a rating unless they did not finish, and drops a spoiler mark that has no words", () => {
    expect(refusal(newLogSchema, { ...log, rating: undefined })).toBe("Pick a rating.");
    expect(refusal(newLogSchema, { ...log, rating: undefined, didNotFinish: true })).toBeNull();
    expect(newLogSchema.parse({ ...log, text: "   ", spoilers: true }).spoilers).toBe(false);
    expect(newLogSchema.parse({ ...log, spoilers: true }).spoilers).toBe(true);
  });

  it("gives the id in lower case, as the database will", () => {
    expect(newLogSchema.parse({ ...log, id: ID.toUpperCase() }).id).toBe(ID);
  });

  it.each([
    ["an id that is not a uuid", { id: "kept-27205" }],
    ["no id", { id: undefined }],
    ["no film", { tmdbId: undefined }],
    ["a film id that is not a whole number", { tmdbId: 27205.5 }],
    ["a film id below one", { tmdbId: 0 }],
    ["a film id of ten digits", { tmdbId: TMDB_ID_MAX + 1 }],
    ["a film id as text", { tmdbId: "27205" }],
    ["no watch date", { watchedOn: undefined }],
    ["a day that is not on the calendar", { watchedOn: "2026-02-30" }],
    ["a way of watching that is not in the list", { howWatched: "hologram" }],
  ])("refuses %s", (_, change) => {
    expect(newLogSchema.safeParse({ ...log, ...change }).success).toBe(false);
  });
});

describe("a log to add in a batch", () => {
  it("may have no rating and no watch date, as a film from a file may", () => {
    expect(batchAddSchema.parse({ id: ID, tmdbId: 27205, text: "" })).toEqual({
      id: ID,
      tmdbId: 27205,
      text: "",
      didNotFinish: false,
      onlyMe: false,
      spoilers: false,
      unpublished: false,
      rewatch: false,
      tags: [],
    });
  });

  it("keeps words as long as a stored log allows, and no longer", () => {
    const long = "a".repeat(LOG_STORED_TEXT_MAX_CHARS);
    expect(batchAddSchema.parse({ ...log, text: long }).text).toHaveLength(LOG_STORED_TEXT_MAX_CHARS);
    expect(batchAddSchema.safeParse({ ...log, text: `${long}a` }).success).toBe(false);
  });

  it("takes a moment from the first films on", () => {
    expect(batchAddSchema.parse({ ...log, loggedAt: "1888-01-01T00:00:00.000Z" }).loggedAt).toBe("1888-01-01T00:00:00.000Z");
  });

  it("carries what only a file has: the rewatch mark, tidied tags, its import and the moment it was made", () => {
    const extras = { rewatch: true, tags: [" 35mm ", "35MM", "", "festival"], importId: OTHER_ID.toUpperCase(), loggedAt: "2019-04-02T20:15:00.000Z" };
    expect(batchAddSchema.parse({ ...log, ...extras })).toMatchObject({
      rewatch: true,
      tags: ["35mm", "festival"],
      importId: OTHER_ID,
      loggedAt: "2019-04-02T20:15:00.000Z",
    });
  });

  it("drops a spoiler mark that has no words", () => {
    expect(batchAddSchema.parse({ ...log, text: " ", spoilers: true }).spoilers).toBe(false);
  });

  it.each([
    ["more tags than a log may have", { tags: Array.from({ length: LOG_TAGS_MAX + 1 }, (_, i) => `tag ${i}`) }],
    ["an import id that is not a uuid", { importId: "import-1" }],
    ["a moment that is not a full date and time", { loggedAt: "2019-04-02" }],
    ["a watch date after tomorrow", { watchedOn: "2027-01-01" }],
    ["a moment in the year 0, which the database cannot hold", { loggedAt: "0000-01-01T00:00:00.000Z" }],
    ["a moment in the year 1, which does not read back as itself", { loggedAt: "0001-01-01T00:00:00.000Z" }],
    ["a moment before there were films", { loggedAt: "1887-12-31T23:59:59.999Z" }],
    ["a rating that is not a half step", { rating: 3.3 }],
  ])("refuses %s", (_, change) => {
    expect(batchAddSchema.safeParse({ ...log, ...change }).success).toBe(false);
  });
});

describe("a change", () => {
  it("holds only what was sent, so everything else is left as it is", () => {
    expect(logChangeSchema.parse({ onlyMe: true })).toEqual({ onlyMe: true });
    expect(logChangeSchema.parse({})).toEqual({});
  });

  it("sorts a details line into everything a line says, whatever else was sent for those", () => {
    expect(logChangeSchema.parse({ detailsLine: " Netflix at home ", where: "Sent", rating: 3 })).toEqual({
      rating: 3,
      detailsLine: "Netflix at home",
      howWatched: "home",
      cut: null,
      versionNote: "Netflix",
      where: null,
      watchedWith: null,
      rewatch: false,
    });
    expect(logChangeSchema.parse({ detailsLine: "home", detailsFix: { howWatched: null } })).toMatchObject({ howWatched: null, versionNote: "home" });
  });

  it("takes the details line away with null or nothing but spaces, and leaves the details as they are", () => {
    expect(logChangeSchema.parse({ detailsLine: null })).toEqual({ detailsLine: null });
    expect(logChangeSchema.parse({ detailsLine: "  " })).toEqual({ detailsLine: null });
  });

  it("refuses corrections with no line, or that do not fit their line", () => {
    expect(logChangeSchema.safeParse({ detailsFix: { rewatch: false } }).success).toBe(false);
    expect(logChangeSchema.safeParse({ detailsLine: null, detailsFix: { rewatch: false } }).success).toBe(false);
    expect(logChangeSchema.safeParse({ detailsLine: "at home", detailsFix: { rewatch: false } }).success).toBe(false);
    expect(logChangeSchema.safeParse({ detailsLine: "at home, again", detailsFix: { rewatch: false } }).success).toBe(true);
  });

  it("carries no details line in a batch: dropped from a log to add, and refused in a change", () => {
    expect(batchAddSchema.parse({ id: ID, tmdbId: 27205, text: "", detailsLine: "at home", detailsFix: {} })).not.toHaveProperty("detailsLine");
    expect(batchChangeSchema.safeParse({ id: ID, detailsLine: "at home" }).success).toBe(false);
  });

  it("takes a field away with null, and a written detail with nothing but spaces too", () => {
    const cleared = { rating: null, watchedOn: null, howWatched: null, cut: null, versionNote: null, where: "   ", watchedWith: "" };
    expect(logChangeSchema.parse(cleared)).toEqual({ ...cleared, where: null, watchedWith: null });
  });

  it("tidies what it sets, by the log window's rules", () => {
    expect(logChangeSchema.parse({ text: "  Better on a second look. ", where: " Prism Cinema " })).toEqual({
      text: "Better on a second look.",
      where: "Prism Cinema",
    });
    expect(refusal(logChangeSchema, { text: "a".repeat(REVIEW_MAX_CHARS + 1) })).toBe(`A review can be at most ${REVIEW_MAX_CHARS} characters.`);
    expect(refusal(logChangeSchema, { watchedWith: "x".repeat(81) })).toBe("Who you saw it with can be at most 80 characters.");
    expect(refusal(logChangeSchema, { rating: 7 })).toBe("Pick a rating.");
    expect(refusal(logChangeSchema, { watchedOn: "2027-06-01" })).toBe("Pick a date that isn’t in the future.");
  });

  it.each(["userId", "user_id", "id", "filmId", "tmdbId", "importId", "loggedAt", "tags", "rewatch", "reviewRemovedAt"])(
    "refuses the key %s, which the log window may not change",
    (key) => {
      expect(logChangeSchema.safeParse({ onlyMe: true, [key]: OTHER_ID }).success).toBe(false);
    },
  );

  it("in a batch names its log, and may also carry a file's long words, rewatch mark and tags", () => {
    const long = "a".repeat(LOG_STORED_TEXT_MAX_CHARS);
    expect(batchChangeSchema.parse({ id: ID, text: long, rewatch: true, tags: ["35mm", "35mm"] })).toEqual({
      id: ID,
      text: long,
      rewatch: true,
      tags: ["35mm"],
    });
    expect(batchChangeSchema.safeParse({ onlyMe: true }).success).toBe(false);
    expect(batchChangeSchema.safeParse({ id: ID, userId: OTHER_ID }).success).toBe(false);
  });
});

describe("the character a database cannot keep", () => {
  it("is taken out by the same rule as in the log window, in every body a route reads", () => {
    const nul = "\u0000";
    expect(newLogSchema.parse({ ...log, text: `Quiet${nul} and exact.`, where: `${nul}Prism Cinema` })).toMatchObject({
      text: "Quiet and exact.",
      where: "Prism Cinema",
    });
    expect(batchAddSchema.parse({ ...log, text: `From a file.${nul}`, tags: [`35${nul}mm`, nul] })).toMatchObject({
      text: "From a file.",
      tags: ["35mm"],
    });
    expect(logChangeSchema.parse({ text: nul, versionNote: nul, watchedWith: `Ma${nul}ya` })).toEqual({ text: "", versionNote: null, watchedWith: "Maya" });
    expect(batchChangeSchema.parse({ id: ID, text: `${nul}Changed.`, tags: [`fes${nul}tival`] })).toEqual({ id: ID, text: "Changed.", tags: ["festival"] });
  });
});

describe("a batch", () => {
  /** A uuid for each number, so a batch can name many logs. */
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const adds = (count: number, from = 0) => Array.from({ length: count }, (_, i) => ({ id: id(from + i), tmdbId: 1, text: "" }));

  it("may leave any of its three parts out", () => {
    expect(logBatchSchema.parse({})).toEqual({ add: [], change: [], remove: [] });
  });

  it("holds at most the set number of logs, counted over all three parts", () => {
    expect(logBatchSchema.safeParse({ add: adds(LOG_BATCH_MAX) }).success).toBe(true);
    expect(logBatchSchema.safeParse({ add: adds(LOG_BATCH_MAX + 1) }).success).toBe(false);
    const spread = { add: adds(LOG_BATCH_MAX - 1), change: [{ id: id(900), onlyMe: true }], remove: [id(901)] };
    expect(logBatchSchema.safeParse(spread).success).toBe(false);
    expect(logBatchSchema.safeParse({ ...spread, remove: [] }).success).toBe(true);
  });

  it("holds at most the set number of characters of words, counted over what it adds and changes", () => {
    const each = LOG_STORED_TEXT_MAX_CHARS;
    const fits = LOG_BATCH_MAX_CHARS / each;
    const full = adds(fits).map((one) => ({ ...one, text: "a".repeat(each) }));
    expect(logBatchSchema.safeParse({ add: full }).success).toBe(true);
    expect(logBatchSchema.safeParse({ add: full, change: [{ id: id(900), text: "a" }] }).success).toBe(false);
  });

  it("refuses a log named twice, in one part or across two", () => {
    expect(logBatchSchema.safeParse({ add: [...adds(1), ...adds(1)] }).success).toBe(false);
    expect(logBatchSchema.safeParse({ add: adds(1), remove: [id(0)] }).success).toBe(false);
    expect(logBatchSchema.safeParse({ change: [{ id: id(0), onlyMe: true }], remove: [id(0).toUpperCase()] }).success).toBe(false);
  });

  it("lets its logs name a few imports, and no more", () => {
    const from = (imports: number) => ({ add: adds(imports + 2).map((one, i) => ({ ...one, importId: id(800 + Math.min(i, imports - 1)) })) });
    expect(logBatchSchema.safeParse(from(LOG_BATCH_IMPORTS_MAX)).success).toBe(true);
    expect(logBatchSchema.safeParse(from(LOG_BATCH_IMPORTS_MAX + 1)).success).toBe(false);
  });

  it("refuses the whole batch when one log in it breaks a rule", () => {
    expect(logBatchSchema.safeParse({ add: [...adds(3), { id: id(9), tmdbId: 1, text: "", rating: 9 }] }).success).toBe(false);
  });
});
